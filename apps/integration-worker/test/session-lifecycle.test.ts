import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptJson, tokenHash } from "../src/crypto";
import { legacyEncrypt } from "./legacy-encrypt";

const APP_ORIGIN = "http://localhost:5173";
const WORKER_ORIGIN = "https://integrations.example";
const TOKEN_URL = "https://auth.atlassian.com/oauth/token";
const DAY = 24 * 60 * 60;

function cookieValue(response: Response, name: string): string {
  const match = new RegExp(`(?:^|[,;]\\s*)${name}=([^;,]+)`).exec(response.headers.get("Set-Cookie") ?? "");
  if (!match?.[1]) throw new Error(`Missing ${name} cookie`);
  return match[1];
}

function stubAtlassian(tokenBody: () => Response | Promise<Response>) {
  const outbound = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === TOKEN_URL) return tokenBody();
    if (url === "https://api.atlassian.com/oauth/token/accessible-resources")
      return Response.json([{ id: "cloud-1", url: "https://acme.atlassian.net", name: "Acme", scopes: [] }]);
    throw new Error(`Unexpected outbound request: ${url}`);
  });
  vi.stubGlobal("fetch", outbound);
  return outbound;
}

/** Each OAuth start comes from its own address so the per-IP /oauth/start limit never trips across tests. */
let testIp = 0;

/** Runs the OAuth flow; `existing` is a session cookie the browser already holds. */
async function connect(options: { expiresIn?: number; existing?: string; refreshToken?: string } = {}) {
  const start = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/oauth/start?return_url=${encodeURIComponent(`${APP_ORIGIN}/editor`)}`, {
      redirect: "manual",
      headers: { "CF-Connecting-IP": `198.51.100.${++testIp}` },
    }),
  );
  const state = new URL(start.headers.get("Location")!).searchParams.get("state")!;
  const temporary = cookieValue(start, "__Host-jira_oauth_session");
  stubAtlassian(() =>
    Response.json({
      access_token: "access-token",
      refresh_token: options.refreshToken ?? "refresh-token",
      expires_in: options.expiresIn ?? 3600,
    }),
  );
  const cookieHeader = [
    `__Host-jira_oauth_session=${temporary}`,
    ...(options.existing ? [`__Host-jira_session=${options.existing}`] : []),
  ].join("; ");
  const callback = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/oauth/callback?code=code&state=${state}`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    }),
  );
  expect(callback.headers.get("Location")).toBe(`${APP_ORIGIN}/editor?jira=connected`);
  return cookieValue(callback, "__Host-jira_session");
}

async function rowFor(sessionCookie: string) {
  return env.JIRA_DB.prepare("SELECT encrypted_payload, updated_at FROM jira_sessions WHERE session_hash = ?")
    .bind(await tokenHash(sessionCookie))
    .first<{ encrypted_payload: string; updated_at: number }>();
}

function connection(sessionCookie: string) {
  return exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/api/connection`, {
      headers: { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${sessionCookie}` },
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("OAuth reconnect", () => {
  it("deletes the session the browser already had and keeps the new one", async () => {
    const first = await connect();
    expect(await rowFor(first)).not.toBeNull();
    const second = await connect({ existing: first });
    expect(second).not.toBe(first);
    expect(await rowFor(first)).toBeNull();
    expect(await rowFor(second)).not.toBeNull();
  });

  it("works without an existing session cookie and leaves other sessions alone", async () => {
    const other = await connect();
    const fresh = await connect();
    expect(await rowFor(fresh)).not.toBeNull();
    expect(await rowFor(other)).not.toBeNull();
  });

  it("ignores a session cookie that matches no row", async () => {
    const fresh = await connect({ existing: "unknown-session" });
    expect(await rowFor(fresh)).not.toBeNull();
  });
});

describe("disconnect", () => {
  it("deletes the row without calling Atlassian (no documented revocation endpoint)", async () => {
    const session = await connect();
    const outbound = stubAtlassian(() => Response.json({}));
    const response = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/disconnect`, {
        method: "POST",
        headers: { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${session}` },
      }),
    );
    expect(response.status).toBe(204);
    expect(outbound).not.toHaveBeenCalled();
    expect(await rowFor(session)).toBeNull();
  });
});

describe("concurrent token refresh", () => {
  it("keeps the session when the losing refresh gets invalid_grant", async () => {
    const session = await connect({ expiresIn: 30 });
    let calls = 0;
    let secondStarted!: () => void;
    const secondCalled = new Promise<void>((resolve) => (secondStarted = resolve));
    stubAtlassian(async () => {
      calls += 1;
      if (calls === 1) {
        await secondCalled; // both requests have read the stale row by now
        return Response.json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 });
      }
      secondStarted();
      await new Promise((resolve) => setTimeout(resolve, 100)); // let the winner store first
      return Response.json({ error: "invalid_grant" }, { status: 403 });
    });
    const [a, b] = await Promise.all([connection(session), connection(session)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(calls).toBe(2);
    expect(await rowFor(session)).not.toBeNull();
    const later = await connection(session); // winner's tokens are fresh: no further refresh
    expect(later.status).toBe(200);
    expect(calls).toBe(2);
  });

  it("loses the compare-and-swap gracefully when the other request stores first", async () => {
    const session = await connect({ expiresIn: 30 });
    let calls = 0;
    let secondStarted!: () => void;
    const secondCalled = new Promise<void>((resolve) => (secondStarted = resolve));
    stubAtlassian(async () => {
      calls += 1;
      if (calls === 1) {
        await secondCalled;
        return Response.json({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 3600 });
      }
      secondStarted();
      await new Promise((resolve) => setTimeout(resolve, 100));
      return Response.json({ access_token: "access-3", refresh_token: "refresh-3", expires_in: 3600 });
    });
    const [a, b] = await Promise.all([connection(session), connection(session)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await rowFor(session)).not.toBeNull();
  });

  it("still deletes the session on a genuine invalid_grant", async () => {
    const session = await connect({ expiresIn: 30 });
    stubAtlassian(() => Response.json({ error: "invalid_grant" }, { status: 403 }));
    const response = await connection(session);
    expect(response.status).toBe(401);
    expect(await rowFor(session)).toBeNull();
  });
});

describe("idle expiry", () => {
  async function setUpdatedAt(sessionCookie: string, ageSeconds: number) {
    await env.JIRA_DB.prepare("UPDATE jira_sessions SET updated_at = ? WHERE session_hash = ?")
      .bind(Math.floor(Date.now() / 1000) - ageSeconds, await tokenHash(sessionCookie))
      .run();
  }

  it("drops a session idle for more than 30 days", async () => {
    const session = await connect();
    await setUpdatedAt(session, 31 * DAY);
    expect((await connection(session)).status).toBe(401);
    expect(await rowFor(session)).toBeNull();
  });

  it("keeps a session from before idle expiry whose last activity was never recorded, and records it", async () => {
    const session = await connect();
    const created = Math.floor(Date.UTC(2026, 9, 1) / 1000);
    await env.JIRA_DB.prepare("UPDATE jira_sessions SET created_at = ?, updated_at = ? WHERE session_hash = ?")
      .bind(created, created, await tokenHash(session))
      .run();
    expect((await connection(session)).status).toBe(200);
    expect((await rowFor(session))!.updated_at).toBeGreaterThan(Math.floor(Date.now() / 1000) - 60);
  });

  it("refreshes the last-activity time of an older active session, at most daily", async () => {
    const session = await connect();
    await setUpdatedAt(session, 2 * DAY);
    expect((await connection(session)).status).toBe(200);
    const touched = (await rowFor(session))!.updated_at;
    expect(touched).toBeGreaterThan(Math.floor(Date.now() / 1000) - 60);
    expect((await connection(session)).status).toBe(200);
    expect((await rowFor(session))!.updated_at).toBe(touched);
  });
});

describe("encryption format upgrade", () => {
  const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

  async function makeLegacy(session: string) {
    const hash = await tokenHash(session);
    const payload = await decryptJson<Record<string, unknown>>((await rowFor(session))!.encrypted_payload, KEY, hash);
    const legacy = await legacyEncrypt(payload);
    await env.JIRA_DB.prepare("UPDATE jira_sessions SET encrypted_payload = ? WHERE session_hash = ?")
      .bind(legacy, hash)
      .run();
    return legacy;
  }

  it("new sessions are stored in the versioned format", async () => {
    const session = await connect();
    expect((await rowFor(session))!.encrypted_payload.startsWith("v1.")).toBe(true);
  });

  it("keeps a legacy session working and re-encrypts it in the new format on the next write", async () => {
    const session = await connect();
    const legacy = await makeLegacy(session);
    expect((await connection(session)).status).toBe(200);
    const upgraded = (await rowFor(session))!.encrypted_payload;
    expect(upgraded).not.toBe(legacy);
    expect(upgraded.startsWith("v1.")).toBe(true);
    expect((await connection(session)).status).toBe(200);
  });
});
