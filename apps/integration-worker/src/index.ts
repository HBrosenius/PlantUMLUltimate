import { decryptJson, encryptJson, isLegacyCiphertext, randomToken, tokenHash } from "./crypto";

const OAUTH_STATE_SECONDS = 10 * 60;
const OAUTH_STATE_SWEEP_LIMIT = 100;
const SESSION_SECONDS = 90 * 24 * 60 * 60;
/** A session unused for this long is dropped even though its 90-day absolute cap has not passed. */
const SESSION_IDLE_SECONDS = 30 * 24 * 60 * 60;
/** `updated_at` doubles as last activity; it is touched at most this often so reads stay cheap. */
const SESSION_TOUCH_SECONDS = 24 * 60 * 60;
/**
 * When idle expiry was introduced (2026-12-16 UTC). Before then `updated_at` only moved on a token refresh, so an
 * API-token session (which never refreshes) still carries its creation time. Such a session is touched on its first
 * read instead of being dropped as idle, so active users aren't signed out by the deploy.
 */
const IDLE_EXPIRY_SINCE = 1_797_379_200;
const MAX_JSON_BYTES = 2_000_000;
const TEMP_COOKIE = "jira_oauth_session";
const SESSION_COOKIE = "jira_session";

interface AtlassianResource {
  id: string;
  url: string;
  name: string;
  avatarUrl?: string;
  scopes: string[];
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

interface SessionPayload {
  authMethod?: "api-token";
  email?: string;
  tokenGateway?: boolean;
  accessToken: string;
  refreshToken?: string;
  accessExpiresAt: number;
  resources: AtlassianResource[];
}

interface StoredSession {
  encrypted_payload: string;
  expires_at: number;
  created_at: number;
  updated_at: number;
}

class InvalidSessionError extends Error {}

/** The refresh could not complete now but the stored refresh token may still be valid. */
class TransientRefreshError extends Error {
  constructor(
    message: string,
    readonly retryAfter?: string,
  ) {
    super(message);
  }
}

/** OAuth error codes that mean the refresh token itself can never succeed again. */
const REVOKED_REFRESH_ERRORS = new Set(["invalid_grant", "unauthorized_client"]);

async function oauthErrorCode(response: Response): Promise<string | undefined> {
  try {
    const body = await limitedJson<{ error?: unknown }>(response);
    return typeof body?.error === "string" ? body.error : undefined;
  } catch {
    return undefined;
  }
}

function retryAfterHeader(response: Response): string | undefined {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value || value.length > 64) return undefined;
  return /^\d+$/.test(value) || !Number.isNaN(Date.parse(value)) ? value : undefined;
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function allowedOrigins(env: Env): string[] {
  return env.ALLOWED_ORIGINS.split(",").map((value) => value.trim());
}

function requestOriginAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get("Origin");
  return Boolean(origin && allowedOrigins(env).includes(origin));
}

function allowedReturnUrl(value: string | null, env: Env): URL | undefined {
  if (!value || value.length > 2_048) return undefined;
  try {
    const url = new URL(value);
    if (!allowedOrigins(env).includes(url.origin) || url.username || url.password) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function cookies(request: Request): Map<string, string> {
  const result = new Map<string, string>();
  for (const part of request.headers.get("Cookie")?.split(";") ?? []) {
    const separator = part.indexOf("=");
    if (separator > 0) result.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
  }
  return result;
}

// Over HTTPS the `__Host-` prefix makes browsers refuse a cookie set by a sibling subdomain or with a
// Domain/Path attribute, so another *.brosenius.se host cannot plant or shadow a Jira session.
function cookieName(name: string, requestUrl: URL): string {
  return requestUrl.protocol === "https:" ? `__Host-${name}` : name;
}

function readCookie(request: Request, name: string): string | undefined {
  return cookies(request).get(cookieName(name, new URL(request.url)));
}

function cookie(name: string, value: string, requestUrl: URL, maxAge: number): string {
  return `${cookieName(name, requestUrl)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${requestUrl.protocol === "https:" ? "; Secure" : ""}`;
}

function withCors(response: Response, request: Request, env: Env): Response {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins(env).includes(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Vary", "Origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function limitedJson<T>(response: Request | Response): Promise<T> {
  const statedLength = Number(response.headers.get("Content-Length") ?? 0);
  if (statedLength > MAX_JSON_BYTES) throw new Error("Upstream response is too large");
  if (!response.body) throw new Error("Upstream response is empty");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_JSON_BYTES) {
      await reader.cancel();
      throw new Error("Upstream response is too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function oauthStart(request: Request, env: Env): Promise<Response> {
  const requestUrl = new URL(request.url);
  const returnUrl = allowedReturnUrl(requestUrl.searchParams.get("return_url"), env);
  if (!returnUrl) return Response.json({ error: "Invalid return URL" }, { status: 400 });
  // Each start writes a D1 row. This is a top-level navigation, so Origin may be absent and is not required;
  // the per-IP limit bounds the writes instead.
  const client = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await env.OAUTH_START_LIMITER.limit({ key: client })).success)
    return redirectResult(returnUrl.toString(), "rate-limited");
  const state = randomToken();
  const browserSession = randomToken();
  const now = nowSeconds();
  const expiresAt = now + OAUTH_STATE_SECONDS;
  // Sweep expired rows in the request that adds a new one (bounded), rather than only opportunistically afterwards.
  await env.JIRA_DB.prepare(
    "DELETE FROM oauth_states WHERE state_hash IN (SELECT state_hash FROM oauth_states WHERE expires_at < ? LIMIT ?)",
  )
    .bind(now, OAUTH_STATE_SWEEP_LIMIT)
    .run();
  await env.JIRA_DB.prepare(
    "INSERT INTO oauth_states (state_hash, session_hash, return_url, expires_at) VALUES (?, ?, ?, ?)",
  )
    .bind(await tokenHash(state), await tokenHash(browserSession), returnUrl.toString(), expiresAt)
    .run();
  const callbackUrl = `${requestUrl.origin}/oauth/callback`;
  const authorize = new URL("https://auth.atlassian.com/authorize");
  authorize.search = new URLSearchParams({
    audience: "api.atlassian.com",
    client_id: env.ATLASSIAN_CLIENT_ID,
    scope: "read:jira-work write:jira-work offline_access",
    redirect_uri: callbackUrl,
    state,
    response_type: "code",
    prompt: "consent",
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      "Set-Cookie": cookie(TEMP_COOKIE, browserSession, requestUrl, OAUTH_STATE_SECONDS),
      "Cache-Control": "no-store",
    },
  });
}

async function exchangeCode(code: string, callbackUrl: string, env: Env): Promise<SessionPayload> {
  const tokenResponse = await fetch("https://auth.atlassian.com/oauth/token", {
    signal: AbortSignal.timeout(15_000),
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: env.ATLASSIAN_CLIENT_ID,
      client_secret: env.ATLASSIAN_CLIENT_SECRET,
      code,
      redirect_uri: callbackUrl,
    }),
  });
  if (!tokenResponse.ok) throw new Error(`OAuth token exchange failed (${tokenResponse.status})`);
  const token = await limitedJson<TokenResponse>(tokenResponse);
  if (!token.access_token || !Number.isFinite(token.expires_in)) throw new Error("OAuth token response is invalid");
  const resourcesResponse = await fetch("https://api.atlassian.com/oauth/token/accessible-resources", {
    signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
  });
  if (!resourcesResponse.ok) throw new Error(`Could not load Jira sites (${resourcesResponse.status})`);
  const resources = (await limitedJson<AtlassianResource[]>(resourcesResponse)).filter(
    (resource) => typeof resource.id === "string" && /^https:\/\//.test(resource.url),
  );
  return {
    accessToken: token.access_token,
    ...(token.refresh_token ? { refreshToken: token.refresh_token } : {}),
    accessExpiresAt: nowSeconds() + token.expires_in,
    resources,
  };
}

function redirectResult(returnUrl: string, result: "connected" | "error" | "rate-limited"): Response {
  const target = new URL(returnUrl);
  target.searchParams.set("jira", result);
  return new Response(null, { status: 302, headers: { Location: target.toString(), "Cache-Control": "no-store" } });
}

async function oauthCallback(request: Request, env: Env): Promise<Response> {
  const requestUrl = new URL(request.url);
  const state = requestUrl.searchParams.get("state");
  const code = requestUrl.searchParams.get("code");
  const browserSession = readCookie(request, TEMP_COOKIE);
  if (!state || !browserSession) return Response.json({ error: "Invalid OAuth callback" }, { status: 400 });
  const consumed = await env.JIRA_DB.prepare(
    "DELETE FROM oauth_states WHERE state_hash = ? AND session_hash = ? AND expires_at >= ? RETURNING return_url",
  )
    .bind(await tokenHash(state), await tokenHash(browserSession), nowSeconds())
    .first<{ return_url: string }>();
  if (!consumed) return Response.json({ error: "OAuth state is invalid or expired" }, { status: 400 });
  if (!code || requestUrl.searchParams.has("error")) {
    const response = redirectResult(consumed.return_url, "error");
    response.headers.append("Set-Cookie", cookie(TEMP_COOKIE, "", requestUrl, 0));
    return response;
  }
  try {
    const payload = await exchangeCode(code, `${requestUrl.origin}/oauth/callback`, env);
    const timestamp = nowSeconds();
    const sessionHash = await tokenHash(browserSession);
    await env.JIRA_DB.prepare(
      `INSERT INTO jira_sessions (session_hash, encrypted_payload, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(session_hash) DO UPDATE SET encrypted_payload = excluded.encrypted_payload,
         expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
    )
      .bind(
        sessionHash,
        await encryptJson(payload, env.TOKEN_ENCRYPTION_KEY, sessionHash),
        timestamp + SESSION_SECONDS,
        timestamp,
        timestamp,
      )
      .run();
    await deletePreviousSession(request, await tokenHash(browserSession), env);
    const response = redirectResult(consumed.return_url, "connected");
    response.headers.append("Set-Cookie", cookie(SESSION_COOKIE, browserSession, requestUrl, SESSION_SECONDS));
    response.headers.append("Set-Cookie", cookie(TEMP_COOKIE, "", requestUrl, 0));
    return response;
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "Jira OAuth callback failed",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return redirectResult(consumed.return_url, "error");
  }
}

async function refreshTokens(payload: SessionPayload, env: Env): Promise<SessionPayload> {
  if (payload.authMethod === "api-token" || payload.accessExpiresAt > nowSeconds() + 60) return payload;
  if (!payload.refreshToken) throw new InvalidSessionError("Jira connection needs authorization again");
  let response: Response;
  try {
    response = await fetch("https://auth.atlassian.com/oauth/token", {
      signal: AbortSignal.timeout(15_000),
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        grant_type: "refresh_token",
        client_id: env.ATLASSIAN_CLIENT_ID,
        client_secret: env.ATLASSIAN_CLIENT_SECRET,
        refresh_token: payload.refreshToken,
      }),
    });
  } catch (error) {
    throw new TransientRefreshError(
      `Jira token refresh request failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    // Only an explicit OAuth rejection of the refresh token ends the session. Rate limits, server
    // errors and unrecognized failures are retryable and must not force the user to reconnect.
    const code = [400, 401, 403].includes(response.status) ? await oauthErrorCode(response) : undefined;
    if (code && REVOKED_REFRESH_ERRORS.has(code))
      throw new InvalidSessionError(`Jira token refresh was rejected (${response.status} ${code})`);
    throw new TransientRefreshError(`Jira token refresh failed (${response.status})`, retryAfterHeader(response));
  }
  const token = await limitedJson<TokenResponse>(response);
  if (!token.access_token || !Number.isFinite(token.expires_in))
    throw new Error("Jira token refresh response is invalid");
  return {
    ...payload,
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? payload.refreshToken,
    accessExpiresAt: nowSeconds() + token.expires_in,
  };
}

/**
 * Deletes the session the browser presented before reconnecting, so its refresh token does not linger
 * in D1. Only the row identified by the request's own session cookie is touched, and only after the
 * replacement session is stored. A failure is logged and never blocks the new connection.
 */
async function deletePreviousSession(request: Request, newHash: string, env: Env): Promise<void> {
  const previous = readCookie(request, SESSION_COOKIE);
  if (!previous) return;
  try {
    const previousHash = await tokenHash(previous);
    if (previousHash === newHash) return;
    await env.JIRA_DB.prepare("DELETE FROM jira_sessions WHERE session_hash = ?").bind(previousHash).run();
  } catch (error) {
    console.warn(
      JSON.stringify({
        message: "Could not delete the previous Jira session",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}

async function readStoredSession(hash: string, env: Env): Promise<StoredSession | null> {
  return env.JIRA_DB.prepare(
    "SELECT encrypted_payload, expires_at, created_at, updated_at FROM jira_sessions WHERE session_hash = ? AND expires_at >= ?",
  )
    .bind(hash, nowSeconds())
    .first<StoredSession>();
}

async function decryptStored(stored: StoredSession, hash: string, env: Env): Promise<SessionPayload> {
  try {
    return await decryptJson<SessionPayload>(stored.encrypted_payload, env.TOKEN_ENCRYPTION_KEY, hash);
  } catch {
    throw new InvalidSessionError("Jira session can no longer be decrypted");
  }
}

/**
 * D1 has no row locks, so concurrent requests may all refresh with the same refresh token. Atlassian
 * rotates refresh tokens, so the losers can be told `invalid_grant` even though the winner already
 * stored working tokens. The winner is therefore found by re-reading the row, never by deleting it.
 */
async function sessionFor(request: Request, env: Env): Promise<{ hash: string; payload: SessionPayload } | undefined> {
  const raw = readCookie(request, SESSION_COOKIE);
  if (!raw) return undefined;
  const hash = await tokenHash(raw);
  const stored = await readStoredSession(hash, env);
  if (!stored) return undefined;
  const untouchedSinceBeforeIdleExpiry =
    stored.updated_at === stored.created_at && stored.created_at < IDLE_EXPIRY_SINCE;
  if (stored.updated_at < nowSeconds() - SESSION_IDLE_SECONDS && !untouchedSinceBeforeIdleExpiry) {
    await env.JIRA_DB.prepare("DELETE FROM jira_sessions WHERE session_hash = ? AND updated_at = ?")
      .bind(hash, stored.updated_at)
      .run();
    return undefined;
  }
  const payload = await decryptStored(stored, hash, env);
  let refreshed: SessionPayload;
  try {
    refreshed = await refreshTokens(payload, env);
  } catch (error) {
    if (!(error instanceof InvalidSessionError)) throw error;
    const winner = await concurrentWinner(hash, stored, env);
    if (winner) return { hash, payload: winner };
    throw error;
  }
  if (refreshed === payload && !isLegacyCiphertext(stored.encrypted_payload)) {
    if (stored.updated_at < nowSeconds() - SESSION_TOUCH_SECONDS)
      await env.JIRA_DB.prepare("UPDATE jira_sessions SET updated_at = ? WHERE session_hash = ?")
        .bind(nowSeconds(), hash)
        .run();
    return { hash, payload };
  }
  // Compare-and-swap on the ciphertext (fresh IV on every write): only the request that still sees the
  // row it read may store its tokens. Legacy-format rows take this path too, to upgrade their encryption.
  const swapped = await env.JIRA_DB.prepare(
    "UPDATE jira_sessions SET encrypted_payload = ?, updated_at = ? WHERE session_hash = ? AND encrypted_payload = ?",
  )
    .bind(await encryptJson(refreshed, env.TOKEN_ENCRYPTION_KEY, hash), nowSeconds(), hash, stored.encrypted_payload)
    .run();
  if (swapped.meta.changes === 0) {
    const winner = await concurrentWinner(hash, stored, env);
    if (winner) return { hash, payload: winner };
    return undefined; // disconnected meanwhile
  }
  return { hash, payload: refreshed };
}

/** The tokens another request stored since `stale` was read, if they are usable now. */
async function concurrentWinner(hash: string, stale: StoredSession, env: Env): Promise<SessionPayload | undefined> {
  const current = await readStoredSession(hash, env);
  if (!current || current.encrypted_payload === stale.encrypted_payload) return undefined;
  const payload = await decryptStored(current, hash, env);
  return payload.accessExpiresAt > nowSeconds() ? payload : undefined;
}

function resourceFor(payload: SessionPayload, cloudId: string): AtlassianResource | undefined {
  return payload.resources.find((resource) => resource.id === cloudId);
}

async function jiraFetch(
  payload: SessionPayload,
  cloudId: string,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const resource = resourceFor(payload, cloudId);
  if (!resource) return Response.json({ error: "Jira site is not authorized" }, { status: 403 });
  const base =
    payload.authMethod === "api-token" && !payload.tokenGateway
      ? resource.url
      : `https://api.atlassian.com/ex/jira/${encodeURIComponent(cloudId)}`;
  const authorization =
    payload.authMethod === "api-token"
      ? `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${payload.email}:${payload.accessToken}`)))}`
      : `Bearer ${payload.accessToken}`;
  return fetch(`${base}${path}`, {
    signal: AbortSignal.timeout(15_000),
    ...init,
    redirect: "manual",
    headers: { Authorization: authorization, Accept: "application/json", ...init?.headers },
  });
}

async function connectApiToken(request: Request, env: Env): Promise<Response> {
  const client = request.headers.get("CF-Connecting-IP") ?? "unknown";
  if (!(await env.CONNECT_TOKEN_LIMITER.limit({ key: client })).success)
    return Response.json({ error: "Too many connection attempts. Wait a minute and try again." }, { status: 429 });
  const body = await limitedJson<{ siteUrl?: unknown; email?: unknown; apiToken?: unknown } | null>(request);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return Response.json({ error: "Expected a JSON object" }, { status: 400 });
  let site: URL;
  try {
    site = new URL(typeof body.siteUrl === "string" ? body.siteUrl.trim() : "");
  } catch {
    return Response.json({ error: "Enter a Jira Cloud site URL" }, { status: 400 });
  }
  if (
    site.protocol !== "https:" ||
    !/^[a-z0-9-]+\.atlassian\.net$/.test(site.hostname) ||
    site.port ||
    site.username ||
    site.password ||
    site.search ||
    site.hash ||
    (site.pathname !== "/" && site.pathname !== "")
  )
    return Response.json(
      { error: "Use your Jira Cloud site URL, such as https://team.atlassian.net" },
      { status: 400 },
    );
  if (
    typeof body.email !== "string" ||
    !/^[^\s@:]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
    typeof body.apiToken !== "string" ||
    !body.apiToken.trim() ||
    body.apiToken.length > 4096
  )
    return Response.json({ error: "Enter your Atlassian email address and API token" }, { status: 400 });
  const payload: SessionPayload = {
    authMethod: "api-token",
    email: body.email.trim(),
    accessToken: body.apiToken.trim(),
    accessExpiresAt: 0,
    resources: [{ id: site.hostname, url: site.origin, name: site.hostname, scopes: [] }],
  };
  const tenantResponse = await fetch(`${site.origin}/_edge/tenant_info`, {
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!tenantResponse.ok) return Response.json({ error: "Could not identify the Jira Cloud site" }, { status: 503 });
  const tenant = await limitedJson<{ cloudId?: unknown }>(tenantResponse);
  if (typeof tenant.cloudId !== "string" || !tenant.cloudId)
    return Response.json({ error: "Could not identify the Jira Cloud site" }, { status: 503 });
  payload.resources[0]!.id = tenant.cloudId;
  let verified = await jiraFetch(payload, tenant.cloudId, "/rest/api/3/myself", { redirect: "manual" });
  if (verified.status === 401 || verified.status === 403) {
    // Scoped API tokens must use Atlassian's gateway rather than the site URL.
    payload.tokenGateway = true;
    verified = await jiraFetch(payload, tenant.cloudId, "/rest/api/3/myself", { redirect: "manual" });
  }
  if (!verified.ok)
    return Response.json(
      {
        error:
          verified.status === 401 || verified.status === 403
            ? "Jira rejected the connection. Check your Atlassian email, token expiry, Jira site access, and token scopes (including read:user:jira)."
            : "Jira is temporarily unavailable; try again shortly",
      },
      { status: verified.status === 401 || verified.status === 403 ? verified.status : 503 },
    );
  const session = randomToken();
  const timestamp = nowSeconds();
  const sessionHash = await tokenHash(session);
  await env.JIRA_DB.prepare(
    "INSERT INTO jira_sessions (session_hash, encrypted_payload, expires_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(
      sessionHash,
      await encryptJson(payload, env.TOKEN_ENCRYPTION_KEY, sessionHash),
      timestamp + SESSION_SECONDS,
      timestamp,
      timestamp,
    )
    .run();
  const previous = readCookie(request, SESSION_COOKIE);
  if (previous)
    await env.JIRA_DB.prepare("DELETE FROM jira_sessions WHERE session_hash = ?")
      .bind(await tokenHash(previous))
      .run();
  return Response.json(
    { connected: true, sites: payload.resources.map(({ id, url, name }) => ({ id, url, name })) },
    {
      headers: {
        "Set-Cookie": cookie(SESSION_COOKIE, session, new URL(request.url), SESSION_SECONDS),
        "Cache-Control": "no-store",
      },
    },
  );
}

async function apiRequest(request: Request, env: Env): Promise<Response> {
  if (!requestOriginAllowed(request, env)) return Response.json({ error: "Origin not allowed" }, { status: 403 });
  const url = new URL(request.url);
  if (url.pathname === "/api/connect-token" && request.method === "POST") return connectApiToken(request, env);
  const rawSession = readCookie(request, SESSION_COOKIE);
  if (url.pathname === "/api/disconnect" && request.method === "POST") {
    // Atlassian documents no API to revoke an OAuth 2.0 (3LO) refresh token (users revoke apps in their
    // Atlassian account settings; see https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/),
    // so disconnecting only deletes the stored session. Do not invent a revocation call here.
    if (rawSession)
      await env.JIRA_DB.prepare("DELETE FROM jira_sessions WHERE session_hash = ?")
        .bind(await tokenHash(rawSession))
        .run();
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": cookie(SESSION_COOKIE, "", url, 0) },
    });
  }
  let session: Awaited<ReturnType<typeof sessionFor>>;
  try {
    session = await sessionFor(request, env);
  } catch (error) {
    if (error instanceof TransientRefreshError) {
      console.warn(JSON.stringify({ message: "Jira token refresh is temporarily unavailable", error: error.message }));
      return Response.json(
        { error: "Jira is temporarily unavailable; try again shortly", retryable: true },
        { status: 503, headers: error.retryAfter ? { "Retry-After": error.retryAfter } : {} },
      );
    }
    if (!(error instanceof InvalidSessionError)) throw error;
    if (rawSession)
      await env.JIRA_DB.prepare("DELETE FROM jira_sessions WHERE session_hash = ?")
        .bind(await tokenHash(rawSession))
        .run();
    return Response.json(
      { connected: false },
      { status: 401, headers: { "Set-Cookie": cookie(SESSION_COOKIE, "", url, 0) } },
    );
  }
  if (!session) return Response.json({ connected: false }, { status: 401 });
  if (url.pathname === "/api/connection" && request.method === "GET") {
    return Response.json({
      connected: true,
      sites: session.payload.resources.map(({ id, url: siteUrl, name, avatarUrl }) => ({
        id,
        url: siteUrl,
        name,
        ...(avatarUrl ? { avatarUrl } : {}),
      })),
    });
  }
  if (url.pathname === "/api/fields" && request.method === "GET") {
    const cloudId = url.searchParams.get("cloudId") ?? "";
    const upstream = await jiraFetch(session.payload, cloudId, "/rest/api/3/field");
    if (!upstream.ok) return Response.json({ error: "Could not load Jira fields" }, { status: upstream.status });
    const fields =
      await limitedJson<Array<{ id?: string; name?: string; custom?: boolean; schema?: { type?: string } }>>(upstream);
    return Response.json({
      fields: fields
        .filter((field) => field.id && field.name)
        .map((field) => ({ id: field.id, name: field.name, custom: field.custom === true, type: field.schema?.type })),
    });
  }
  if (url.pathname === "/api/issues/search" && request.method === "POST") {
    let body: { cloudId?: string; jql?: string; fields?: string[]; nextPageToken?: string };
    try {
      body = await limitedJson(request);
    } catch {
      return Response.json({ error: "Request body must be valid JSON" }, { status: 400 });
    }
    const cloudId = body.cloudId ?? "";
    if (
      !body.jql?.trim() ||
      body.jql.length > 4_000 ||
      (body.fields !== undefined &&
        (!Array.isArray(body.fields) || body.fields.some((field) => typeof field !== "string"))) ||
      (body.nextPageToken !== undefined && typeof body.nextPageToken !== "string")
    )
      return Response.json({ error: "A valid JQL query is required" }, { status: 400 });
    const requestedFields = [
      ...new Set(["summary", "updated", "duedate", "status", "assignee", ...(body.fields ?? [])]),
    ]
      .filter((field) => /^[a-zA-Z0-9_:-]+$/.test(field))
      .slice(0, 25);
    const upstream = await jiraFetch(session.payload, cloudId, "/rest/api/3/search/jql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jql: body.jql,
        fields: requestedFields,
        maxResults: 100,
        ...(body.nextPageToken ? { nextPageToken: body.nextPageToken } : {}),
      }),
    });
    if (!upstream.ok) return Response.json({ error: "Could not search Jira issues" }, { status: upstream.status });
    const result = await limitedJson<{
      issues?: Array<{ id: string; key: string; fields?: Record<string, unknown> }>;
      nextPageToken?: string;
    }>(upstream);
    return Response.json({
      issues: result.issues ?? [],
      ...(result.nextPageToken ? { nextPageToken: result.nextPageToken } : {}),
    });
  }
  if (url.pathname === "/api/issues/update" && request.method === "POST") {
    let body: {
      cloudId?: string;
      startFieldId?: string;
      updates?: Array<{ issueId?: string; issueKey?: string; fields?: Record<string, unknown> }>;
    };
    try {
      body = await limitedJson(request);
    } catch {
      return Response.json({ error: "Request body must be valid JSON" }, { status: 400 });
    }
    const cloudId = body.cloudId ?? "";
    if (!Array.isArray(body.updates) || body.updates.length === 0 || body.updates.length > 25)
      return Response.json({ error: "Between 1 and 25 issue updates are required" }, { status: 400 });
    // The only custom field a publish may touch is the binding's start-date field, which the
    // request must name explicitly. Every other custom field is rejected.
    const startFieldId = body.startFieldId;
    if (startFieldId !== undefined && (typeof startFieldId !== "string" || !/^customfield_\d+$/.test(startFieldId)))
      return Response.json({ error: "Start date field is invalid" }, { status: 400 });
    const updates = body.updates.flatMap((update) => {
      if (!/^\d+$/.test(update.issueId ?? "") || !/^[A-Z][A-Z0-9_]*-\d+$/i.test(update.issueKey ?? "")) return [];
      const fields = update.fields;
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) return [];
      const entries = Object.entries(fields);
      if (
        entries.length === 0 ||
        entries.some(([field, value]) => {
          if (field === "summary") return typeof value !== "string" || !value.trim() || value.length > 255;
          if (field === "duedate" || (startFieldId !== undefined && field === startFieldId))
            return value !== null && (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value));
          return true;
        })
      )
        return [];
      return [{ issueId: update.issueId!, issueKey: update.issueKey!, fields: Object.fromEntries(entries) }];
    });
    if (updates.length !== body.updates.length)
      return Response.json({ error: "One or more Jira updates are invalid" }, { status: 400 });
    if (startFieldId !== undefined && updates.some((update) => startFieldId in update.fields)) {
      // Confirm with Jira that the named field really is a custom date field before writing it.
      const fieldsResponse = await jiraFetch(session.payload, cloudId, "/rest/api/3/field");
      if (!fieldsResponse.ok)
        return Response.json(
          { error: "Could not verify the Jira start date field" },
          { status: fieldsResponse.status },
        );
      const fields =
        await limitedJson<Array<{ id?: string; custom?: boolean; schema?: { type?: string } }>>(fieldsResponse);
      const startField = Array.isArray(fields) ? fields.find((field) => field.id === startFieldId) : undefined;
      if (!startField || startField.custom !== true || startField.schema?.type !== "date")
        return Response.json({ error: "Start date field must be a Jira custom date field" }, { status: 400 });
    }
    const results = [];
    for (const [index, update] of updates.entries()) {
      try {
        const upstream = await jiraFetch(
          session.payload,
          cloudId,
          `/rest/api/3/issue/${encodeURIComponent(update.issueId)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fields: update.fields }),
          },
        );
        results.push({
          issueId: update.issueId,
          issueKey: update.issueKey,
          ok: upstream.ok,
          ...(upstream.ok ? {} : { status: upstream.status }),
          ...(upstream.status >= 500 || upstream.status === 408 ? { outcome: "uncertain" } : {}),
        });
      } catch {
        results.push({ issueId: update.issueId, issueKey: update.issueKey, ok: false, outcome: "uncertain" });
        results.push(
          ...updates
            .slice(index + 1)
            .map(({ issueId, issueKey }) => ({ issueId, issueKey, ok: false, outcome: "not-attempted" })),
        );
        break;
      }
    }
    return Response.json({ results });
  }
  return Response.json({ error: "Not found" }, { status: 404 });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ status: "ok" });
    if (request.method === "OPTIONS") {
      if (!requestOriginAllowed(request, env)) return Response.json({ error: "Origin not allowed" }, { status: 403 });
      return withCors(
        new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
          },
        }),
        request,
        env,
      );
    }
    try {
      let response: Response;
      if (url.pathname === "/oauth/start" && request.method === "GET") response = await oauthStart(request, env);
      else if (url.pathname === "/oauth/callback" && request.method === "GET")
        response = await oauthCallback(request, env);
      else if (url.pathname.startsWith("/api/")) response = await apiRequest(request, env);
      else response = Response.json({ error: "Not found" }, { status: 404 });
      ctx.waitUntil(
        env.JIRA_DB.batch([
          env.JIRA_DB.prepare("DELETE FROM oauth_states WHERE expires_at < ?").bind(nowSeconds()),
          env.JIRA_DB.prepare("DELETE FROM jira_sessions WHERE expires_at < ?").bind(nowSeconds()),
        ]).then(() => undefined),
      );
      return url.pathname.startsWith("/api/") ? withCors(response, request, env) : response;
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "Jira integration request failed",
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      const response = Response.json({ error: "Jira integration service unavailable" }, { status: 503 });
      return url.pathname.startsWith("/api/") ? withCors(response, request, env) : response;
    }
  },
} satisfies ExportedHandler<Env>;
