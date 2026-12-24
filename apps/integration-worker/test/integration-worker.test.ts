import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

const APP_ORIGIN = "http://localhost:5173";
const WORKER_ORIGIN = "https://integrations.example";

function cookieValue(response: Response, name: string): string {
  const match = new RegExp(`(?:^|[,;]\\s*)${name}=([^;,]+)`).exec(response.headers.get("Set-Cookie") ?? "");
  if (!match?.[1]) throw new Error(`Missing ${name} cookie`);
  return match[1];
}

let testIp = 0;

async function startOAuth(): Promise<{ state: string; temporaryCookie: string }> {
  const response = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/oauth/start?return_url=${encodeURIComponent(`${APP_ORIGIN}/editor?document=1`)}`, {
      redirect: "manual",
      headers: { "CF-Connecting-IP": `192.0.2.${++testIp}` },
    }),
  );
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("Location")!);
  expect(location.origin).toBe("https://auth.atlassian.com");
  expect(location.searchParams.get("scope")).toBe("read:jira-work write:jira-work offline_access");
  expect(location.searchParams.get("redirect_uri")).toBe(`${WORKER_ORIGIN}/oauth/callback`);
  return {
    state: location.searchParams.get("state")!,
    temporaryCookie: cookieValue(response, "__Host-jira_oauth_session"),
  };
}

async function connect(expiresIn = 3600): Promise<{ sessionCookie: string; state: string; temporaryCookie: string }> {
  const started = await startOAuth();
  const outbound = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://auth.atlassian.com/oauth/token")
      return Response.json({ access_token: "access-token", refresh_token: "refresh-token", expires_in: expiresIn });
    if (url === "https://api.atlassian.com/oauth/token/accessible-resources")
      return Response.json([
        {
          id: "cloud-1",
          url: "https://acme.atlassian.net",
          name: "Acme Jira",
          avatarUrl: "https://acme.atlassian.net/avatar.png",
          scopes: ["read:jira-work"],
        },
      ]);
    throw new Error(`Unexpected outbound request: ${url}`);
  });
  vi.stubGlobal("fetch", outbound);
  const callback = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/oauth/callback?code=authorization-code&state=${started.state}`, {
      headers: { Cookie: `__Host-jira_oauth_session=${started.temporaryCookie}` },
      redirect: "manual",
    }),
  );
  expect(callback.status).toBe(302);
  expect(callback.headers.get("Location")).toBe(`${APP_ORIGIN}/editor?document=1&jira=connected`);
  return { ...started, sessionCookie: cookieValue(callback, "__Host-jira_session") };
}

afterEach(() => vi.unstubAllGlobals());

describe("Jira integration Worker", () => {
  it("rate-limits /oauth/start per client IP and sends the user back with a rate-limited result", async () => {
    const start = (ip: string) =>
      exports.default.fetch(
        new Request(
          `${WORKER_ORIGIN}/oauth/start?return_url=${encodeURIComponent(`${APP_ORIGIN}/editor?document=1`)}`,
          {
            redirect: "manual",
            headers: { "CF-Connecting-IP": ip },
          },
        ),
      );
    const count = async () =>
      (await env.JIRA_DB.prepare("SELECT COUNT(*) AS n FROM oauth_states").first<{ n: number }>())!.n;
    for (let attempt = 0; attempt < 10; attempt++)
      expect((await start("198.51.100.9")).headers.get("Set-Cookie")).toBeTruthy();
    const before = await count();
    const limited = await start("198.51.100.9");
    expect(limited.status).toBe(302);
    const target = new URL(limited.headers.get("Location")!);
    expect(target.origin).toBe(APP_ORIGIN);
    expect(target.searchParams.get("jira")).toBe("rate-limited");
    expect(limited.headers.get("Set-Cookie")).toBeNull();
    expect(await count()).toBe(before);
    // Another client is unaffected.
    expect((await start("198.51.100.10")).headers.get("Location")).toContain("auth.atlassian.com");
  });

  it("deletes expired oauth_states rows when a new start is recorded", async () => {
    const stale = Math.floor(Date.now() / 1000) - 60;
    for (let index = 0; index < 3; index++)
      await env.JIRA_DB.prepare(
        "INSERT INTO oauth_states (state_hash, session_hash, return_url, expires_at) VALUES (?, 's', ?, ?)",
      )
        .bind(`stale-${index}`, `${APP_ORIGIN}/`, stale)
        .run();
    await startOAuth();
    const stalePresent = await env.JIRA_DB.prepare("SELECT COUNT(*) AS n FROM oauth_states WHERE expires_at < ?")
      .bind(Math.floor(Date.now() / 1000))
      .first<{ n: number }>();
    expect(stalePresent!.n).toBe(0);
  });

  it("reports health and rejects untrusted return URLs", async () => {
    const health = await exports.default.fetch(new Request(`${WORKER_ORIGIN}/health`));
    await expect(health.json()).resolves.toEqual({ status: "ok" });
    const rejected = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/oauth/start?return_url=${encodeURIComponent("https://evil.example/")}`),
    );
    expect(rejected.status).toBe(400);
  });

  it("completes OAuth, exposes only site metadata, and prevents state replay", async () => {
    const connected = await connect();
    const connection = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/connection`, {
        headers: { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${connected.sessionCookie}` },
      }),
    );
    expect(connection.status).toBe(200);
    expect(connection.headers.get("Access-Control-Allow-Origin")).toBe(APP_ORIGIN);
    await expect(connection.json()).resolves.toEqual({
      connected: true,
      sites: [
        {
          id: "cloud-1",
          url: "https://acme.atlassian.net",
          name: "Acme Jira",
          avatarUrl: "https://acme.atlassian.net/avatar.png",
        },
      ],
    });

    const replay = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/oauth/callback?code=authorization-code&state=${connected.state}`, {
        headers: { Cookie: `__Host-jira_oauth_session=${connected.temporaryCookie}` },
        redirect: "manual",
      }),
    );
    expect(replay.status).toBe(400);
  });

  it("returns an OAuth denial to the app and consumes its state", async () => {
    const started = await startOAuth();
    const callbackUrl = `${WORKER_ORIGIN}/oauth/callback?error=access_denied&state=${started.state}`;
    const denied = await exports.default.fetch(
      new Request(callbackUrl, {
        headers: { Cookie: `__Host-jira_oauth_session=${started.temporaryCookie}` },
        redirect: "manual",
      }),
    );
    expect(denied.status).toBe(302);
    expect(denied.headers.get("Location")).toBe(`${APP_ORIGIN}/editor?document=1&jira=error`);
    expect(denied.headers.get("Set-Cookie")).toContain("__Host-jira_oauth_session=;");

    const replay = await exports.default.fetch(
      new Request(callbackUrl, {
        headers: { Cookie: `__Host-jira_oauth_session=${started.temporaryCookie}` },
        redirect: "manual",
      }),
    );
    expect(replay.status).toBe(400);
  });

  it("proxies field discovery and paginated enhanced JQL search", async () => {
    const connected = await connect();
    const outbound = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/rest/api/3/field"))
        return Response.json([
          { id: "summary", name: "Summary", custom: false, schema: { type: "string" } },
          { id: "customfield_10042", name: "Start date", custom: true, schema: { type: "date" } },
        ]);
      if (url.endsWith("/rest/api/3/search/jql")) {
        expect(init?.method).toBe("POST");
        expect(JSON.parse(String(init?.body))).toMatchObject({
          jql: "project = APP ORDER BY Rank",
          fields: expect.arrayContaining(["summary", "duedate", "customfield_10042"]),
          maxResults: 100,
        });
        return Response.json({
          issues: [{ id: "10042", key: "APP-123", fields: { summary: "Implement SSO" } }],
          nextPageToken: "next-page",
        });
      }
      throw new Error(`Unexpected outbound request: ${url}`);
    });
    vi.stubGlobal("fetch", outbound);
    const headers = { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${connected.sessionCookie}` };
    const fields = await exports.default.fetch(new Request(`${WORKER_ORIGIN}/api/fields?cloudId=cloud-1`, { headers }));
    await expect(fields.json()).resolves.toEqual({
      fields: [
        { id: "summary", name: "Summary", custom: false, type: "string" },
        { id: "customfield_10042", name: "Start date", custom: true, type: "date" },
      ],
    });

    const search = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/issues/search`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          cloudId: "cloud-1",
          jql: "project = APP ORDER BY Rank",
          fields: ["customfield_10042"],
        }),
      }),
    );
    expect(search.status).toBe(200);
    await expect(search.json()).resolves.toEqual({
      issues: [{ id: "10042", key: "APP-123", fields: { summary: "Implement SSO" } }],
      nextPageToken: "next-page",
    });
  });

  it("validates and publishes reviewed Jira issue fields", async () => {
    const connected = await connect();
    const outbound = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/rest/api/3/field"))
        return Response.json([{ id: "customfield_10042", name: "Start date", custom: true, schema: { type: "date" } }]);
      expect(String(input).endsWith("/rest/api/3/issue/10042")).toBe(true);
      expect(init?.method).toBe("PUT");
      expect(JSON.parse(String(init?.body))).toEqual({
        fields: { summary: "Build locally", duedate: "2026-09-12", customfield_10042: null },
      });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", outbound);
    const response = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/issues/update`, {
        method: "POST",
        headers: {
          Origin: APP_ORIGIN,
          Cookie: `__Host-jira_session=${connected.sessionCookie}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          cloudId: "cloud-1",
          startFieldId: "customfield_10042",
          updates: [
            {
              issueId: "10042",
              issueKey: "APP-123",
              fields: { summary: "Build locally", duedate: "2026-09-12", customfield_10042: null },
            },
          ],
        }),
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      results: [{ issueId: "10042", issueKey: "APP-123", ok: true }],
    });
  });

  async function publish(sessionCookie: string, body: unknown): Promise<Response> {
    return exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/issues/update`, {
        method: "POST",
        headers: {
          Origin: APP_ORIGIN,
          Cookie: `__Host-jira_session=${sessionCookie}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
  }

  it("rejects custom fields other than the named start date field", async () => {
    const connected = await connect();
    const outbound = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/rest/api/3/field"))
        return Response.json([
          { id: "customfield_10042", name: "Start date", custom: true, schema: { type: "date" } },
          { id: "customfield_20000", name: "Story points", custom: true, schema: { type: "number" } },
        ]);
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal("fetch", outbound);
    const update = (fields: Record<string, unknown>) => [{ issueId: "10042", issueKey: "APP-123", fields }];

    const unnamed = await publish(connected.sessionCookie, {
      cloudId: "cloud-1",
      updates: update({ customfield_10042: null }),
    });
    expect(unnamed.status).toBe(400);
    const other = await publish(connected.sessionCookie, {
      cloudId: "cloud-1",
      startFieldId: "customfield_10042",
      updates: update({ customfield_20000: null }),
    });
    expect(other.status).toBe(400);
    const notDate = await publish(connected.sessionCookie, {
      cloudId: "cloud-1",
      startFieldId: "customfield_20000",
      updates: update({ customfield_20000: null }),
    });
    expect(notDate.status).toBe(400);
    const badId = await publish(connected.sessionCookie, {
      cloudId: "cloud-1",
      startFieldId: "assignee",
      updates: update({ assignee: null }),
    });
    expect(badId.status).toBe(400);
    expect(outbound.mock.calls.some(([input]) => String(input).includes("/rest/api/3/issue/"))).toBe(false);
  });

  async function connectionWithRefresh(sessionCookie: string, refresh: () => Response | Promise<Response>) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "https://auth.atlassian.com/oauth/token") return refresh();
        throw new Error(`Unexpected outbound request: ${String(input)}`);
      }),
    );
    return exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/connection`, {
        headers: { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${sessionCookie}` },
      }),
    );
  }

  it("keeps the session when token refresh is rate limited or temporarily failing", async () => {
    const connected = await connect(30);
    const limited = await connectionWithRefresh(connected.sessionCookie, () =>
      Response.json({ error: "rate_limited" }, { status: 429, headers: { "Retry-After": "17" } }),
    );
    expect(limited.status).toBe(503);
    expect(limited.headers.get("Retry-After")).toBe("17");
    expect(limited.headers.get("Set-Cookie")).toBeNull();

    const unavailable = await connectionWithRefresh(
      connected.sessionCookie,
      () => new Response("upstream down", { status: 502 }),
    );
    expect(unavailable.status).toBe(503);
    const offline = await connectionWithRefresh(connected.sessionCookie, () => {
      throw new TypeError("network connection lost");
    });
    expect(offline.status).toBe(503);
    const opaqueBadRequest = await connectionWithRefresh(
      connected.sessionCookie,
      () => new Response("bad gateway page", { status: 400 }),
    );
    expect(opaqueBadRequest.status).toBe(503);

    const recovered = await connectionWithRefresh(connected.sessionCookie, () =>
      Response.json({ access_token: "access-token-2", refresh_token: "refresh-token-2", expires_in: 3600 }),
    );
    expect(recovered.status).toBe(200);
    await expect(recovered.json()).resolves.toMatchObject({ connected: true });
  });

  it("ends the session only when the refresh token is rejected", async () => {
    const connected = await connect(30);
    const rejected = await connectionWithRefresh(connected.sessionCookie, () =>
      Response.json(
        { error: "invalid_grant", error_description: "Unknown or invalid refresh token." },
        { status: 403 },
      ),
    );
    expect(rejected.status).toBe(401);
    expect(rejected.headers.get("Set-Cookie")).toContain("__Host-jira_session=;");
    const after = await connectionWithRefresh(connected.sessionCookie, () =>
      Response.json({ access_token: "access-token-2", expires_in: 3600 }),
    );
    expect(after.status).toBe(401);
  });

  it("requires an allowed origin and can disconnect the opaque session", async () => {
    const connected = await connect();
    const cookie = `__Host-jira_session=${connected.sessionCookie}`;
    const rejected = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/connection`, { headers: { Origin: "https://evil.example", Cookie: cookie } }),
    );
    expect(rejected.status).toBe(403);

    const disconnected = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/disconnect`, {
        method: "POST",
        headers: { Origin: APP_ORIGIN, Cookie: cookie },
      }),
    );
    expect(disconnected.status).toBe(204);
    const after = await exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/connection`, { headers: { Origin: APP_ORIGIN, Cookie: cookie } }),
    );
    expect(after.status).toBe(401);
  });
});

describe("Jira API token connection", () => {
  const credentials = { siteUrl: "https://acme.atlassian.net", email: "user@example.com", apiToken: "secret-token" };
  function request(body: unknown, origin = APP_ORIGIN) {
    return exports.default.fetch(
      new Request(`${WORKER_ORIGIN}/api/connect-token`, {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  }
  it("rejects a JSON body that is not an object", async () => {
    for (const body of [null, ["https://acme.atlassian.net"]]) {
      const response = await request(body);
      expect(response.status).toBe(400);
    }
  });

  it("limits connection attempts per client address", { timeout: 30_000 }, async () => {
    // The limiter counts in fixed wall-clock minutes (the count restarts at every minute boundary),
    // so start the 11 attempts early in a minute; otherwise the count can restart halfway through.
    const msIntoMinute = Date.now() % 60_000;
    if (msIntoMinute > 45_000) await new Promise((resolve) => setTimeout(resolve, 60_000 - msIntoMinute + 100));
    const attempt = () =>
      exports.default.fetch(
        new Request(`${WORKER_ORIGIN}/api/connect-token`, {
          method: "POST",
          headers: { Origin: APP_ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
          body: "null",
        }),
      );
    const statuses: number[] = [];
    for (let index = 0; index < 11; index += 1) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it("verifies credentials, keeps them private, reuses the cloud ID, and disconnects", async () => {
    const outbound = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      // Workerd rejects redirect: "error"; never follow redirects carrying credentials.
      expect(init?.redirect).toBe("manual");
      if (String(input).endsWith("/_edge/tenant_info")) return Response.json({ cloudId: "cloud-1" });
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Basic ${btoa("user@example.com:secret-token")}`);
      return Response.json(String(input).endsWith("/field") ? [] : { accountId: "user-1" });
    });
    vi.stubGlobal("fetch", outbound);
    const connected = await request(credentials);
    expect(connected.status).toBe(200);
    const body = await connected.text();
    expect(body).toContain("cloud-1");
    expect(body).not.toContain("secret-token");
    expect(body).not.toContain("user@example.com");
    const session = cookieValue(connected, "__Host-jira_session");
    const headers = { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${session}` };
    const fields = await exports.default.fetch(new Request(`${WORKER_ORIGIN}/api/fields?cloudId=cloud-1`, { headers }));
    expect(fields.status).toBe(200);
    expect(outbound).toHaveBeenCalledWith("https://acme.atlassian.net/rest/api/3/field", expect.anything());
    await exports.default.fetch(new Request(`${WORKER_ORIGIN}/api/disconnect`, { method: "POST", headers }));
    expect((await exports.default.fetch(new Request(`${WORKER_ORIGIN}/api/connection`, { headers }))).status).toBe(401);
  });
  it("rejects untrusted origins, sites and missing credentials before contacting Jira", async () => {
    const outbound = vi.fn();
    vi.stubGlobal("fetch", outbound);
    expect((await request(credentials, "https://evil.example")).status).toBe(403);
    for (const siteUrl of [
      "http://acme.atlassian.net",
      "https://evil.example",
      "https://acme.atlassian.net/path",
      "https://acme.atlassian.net.evil.example",
    ])
      expect((await request({ ...credentials, siteUrl })).status).toBe(400);
    expect((await request({ ...credentials, apiToken: "" })).status).toBe(400);
    expect(outbound).not.toHaveBeenCalled();
  });
  it("does not create a session when Jira rejects credentials", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith("/_edge/tenant_info")
          ? Response.json({ cloudId: "cloud-1" })
          : new Response(null, { status: 401 }),
      ),
    );
    const response = await request(credentials);
    expect(response.status).toBe(401);
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });
});

it("uses the gateway for scoped tokens and remembers it for later requests", async () => {
  const outbound = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/_edge/tenant_info")) return Response.json({ cloudId: "cloud-1" });
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Basic ${btoa("user@example.com:scoped-token")}`);
    if (url.startsWith("https://acme.atlassian.net/")) return new Response(null, { status: 401 });
    return Response.json(url.endsWith("/field") ? [] : { accountId: "user-1" });
  });
  vi.stubGlobal("fetch", outbound);
  const response = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/api/connect-token`, {
      method: "POST",
      headers: { Origin: APP_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({
        siteUrl: "https://acme.atlassian.net",
        email: "user@example.com",
        apiToken: "scoped-token",
      }),
    }),
  );
  expect(response.status).toBe(200);
  const session = cookieValue(response, "__Host-jira_session");
  const fields = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/api/fields?cloudId=cloud-1`, {
      headers: { Origin: APP_ORIGIN, Cookie: `__Host-jira_session=${session}` },
    }),
  );
  expect(fields.status).toBe(200);
  expect(outbound).toHaveBeenCalledWith(
    "https://api.atlassian.com/ex/jira/cloud-1/rest/api/3/field",
    expect.anything(),
  );
});

it("returns confirmed successes and uncertain outcomes after an upstream transport failure", async () => {
  const connected = await connect();
  const outbound = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockRejectedValueOnce(new Error("timeout"));
  vi.stubGlobal("fetch", outbound);
  const response = await exports.default.fetch(
    new Request(`${WORKER_ORIGIN}/api/issues/update`, {
      method: "POST",
      headers: {
        Origin: APP_ORIGIN,
        Cookie: `__Host-jira_session=${connected.sessionCookie}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cloudId: "cloud-1",
        updates: [1, 2, 3].map((id) => ({
          issueId: String(id),
          issueKey: `APP-${id}`,
          fields: { summary: "Updated" },
        })),
      }),
    }),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    results: [
      { issueId: "1", issueKey: "APP-1", ok: true },
      { issueId: "2", issueKey: "APP-2", ok: false, outcome: "uncertain" },
      { issueId: "3", issueKey: "APP-3", ok: false, outcome: "not-attempted" },
    ],
  });
  expect(outbound).toHaveBeenCalledTimes(2);
});
