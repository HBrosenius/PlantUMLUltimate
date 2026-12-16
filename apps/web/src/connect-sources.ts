/**
 * The hosts the built page may connect to (the page CSP's `connect-src`), and the pre-check the UI uses to
 * explain a blocked host instead of showing a generic network error.
 *
 * Stored AI keys and Git tokens are readable by any script that runs in the page, so the page may only talk to
 * hosts it is known to need. A deployer adds more at build time with PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC.
 */

declare const __CONNECT_SRC__: readonly string[] | undefined;

export const EXTRA_CONNECT_SRC_ENV = "PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC";

/** Hosts every build allows: the AI providers, GitHub, gitlab.com, the Jira Worker and the collaboration Worker. */
export const DEFAULT_CONNECT_SOURCES: readonly string[] = [
  "https://api.anthropic.com",
  "https://api.openai.com",
  "https://api.x.ai",
  "https://api.github.com",
  "https://gitlab.com",
  "https://jira.plantuml.brosenius.se",
  "https://collaboration.plantuml.brosenius.se",
  "wss://collaboration.plantuml.brosenius.se",
];

const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
// https://host[:port] or wss://host[:port]; a leading `*.` wildcard needs at least two labels after it.
const SOURCE = new RegExp(
  `^(https|wss)://(\\*\\.(?=${LABEL}\\.${LABEL})|)(${LABEL}(?:\\.${LABEL})*)(?::([0-9]{1,5}))?$`,
);

export interface ConnectSource {
  scheme: "https" | "wss";
  /** The host, lower case, without a wildcard prefix. */
  host: string;
  wildcard: boolean;
  port?: string;
}

/** One source in its strict form, or undefined for anything else (paths, keywords, quotes, other schemes). */
export function parseConnectSource(value: string): ConnectSource | undefined {
  const match = SOURCE.exec(value.trim().toLowerCase());
  if (!match) return undefined;
  const port = match[4];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) return undefined;
  return {
    scheme: match[1] as "https" | "wss",
    host: match[3]!,
    wildcard: match[2] === "*.",
    ...(port !== undefined ? { port } : {}),
  };
}

const format = (source: ConnectSource) =>
  `${source.scheme}://${source.wildcard ? "*." : ""}${source.host}${source.port ? `:${source.port}` : ""}`;

/**
 * Space-separated extra sources from the build setting. Throws on the first entry that is not exactly
 * `https://host[:port]` or `wss://host[:port]` (optionally `*.host`), so the setting cannot add other directives
 * or keywords. An https source also allows wss on the same host (and the other way round), because one
 * collaboration server speaks both.
 */
export function parseExtraConnectSources(raw: string | undefined): string[] {
  const result: string[] = [];
  for (const item of (raw ?? "").split(/\s+/).filter(Boolean)) {
    const source = parseConnectSource(item);
    if (!source)
      throw new Error(
        `${EXTRA_CONNECT_SRC_ENV}: "${item}" is not allowed. Use space-separated https://host[:port] or wss://host[:port] sources; a leading *. wildcard (for example https://*.example.com) is allowed.`,
      );
    for (const scheme of ["https", "wss"] as const) result.push(format({ ...source, scheme }));
  }
  return result;
}

/** A source for the origin of an endpoint a deployer configured (for example VITE_COLLABORATION_URL). */
export function connectSourcesForEndpoint(endpoint: string | undefined): string[] {
  if (!endpoint) return [];
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`"${endpoint}" is not a valid endpoint URL.`);
  }
  if (url.protocol !== "https:" && url.protocol !== "wss:")
    throw new Error(`"${endpoint}" must be an https:// or wss:// URL to be allowed in the page policy.`);
  return parseExtraConnectSources(`https://${url.host}`);
}

/** The deduplicated allowed list: defaults, deployer endpoints, then the extra setting. */
export function buildConnectSources(options: {
  extra?: string | undefined;
  endpoints?: Array<string | undefined>;
}): string[] {
  const all = [
    ...DEFAULT_CONNECT_SOURCES,
    ...(options.endpoints ?? []).flatMap(connectSourcesForEndpoint),
    ...parseExtraConnectSources(options.extra),
  ];
  return [...new Set(all)];
}

/** The `connect-src` directive value for a list of allowed sources. */
export function connectSrcDirective(sources: readonly string[]): string {
  return ["'self'", ...sources].join(" ");
}

function matchesSource(url: URL, source: string): boolean {
  const parsed = parseConnectSource(source);
  if (!parsed) return false;
  const scheme = url.protocol.replace(/:$/, "");
  if (scheme !== parsed.scheme) return false;
  const host = url.hostname.toLowerCase();
  const hostMatches = parsed.wildcard ? host.endsWith(`.${parsed.host}`) : host === parsed.host;
  if (!hostMatches) return false;
  return (url.port || "443") === (parsed.port ?? "443");
}

/** The allowed list this build was made with, or undefined in the dev server and tests (no restriction). */
export function builtConnectSources(): readonly string[] | undefined {
  return typeof __CONNECT_SRC__ === "undefined" ? undefined : __CONNECT_SRC__;
}

/**
 * Whether the page policy lets this build connect to `url` (https or wss). Same-origin and unrestricted
 * builds (dev server, tests) always pass.
 */
export function isConnectAllowed(
  url: string,
  sources: readonly string[] | undefined = builtConnectSources(),
  pageOrigin: string | undefined = typeof location === "undefined" ? undefined : location.origin,
): boolean {
  if (!sources) return true;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (pageOrigin && parsed.origin === pageOrigin) return true;
  if (parsed.protocol === "http:" || parsed.protocol === "ws:") return false;
  return sources.some((source) => matchesSource(parsed, source));
}

/** The message shown when the build does not allow a host. */
export function blockedHostMessage(url: string): string {
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    // Show whatever was typed.
  }
  return `This build of PlantUML Ultimate can't connect to ${host}. Ask whoever deploys it to add the host to ${EXTRA_CONNECT_SRC_ENV}.`;
}

/** The blocked-host message when the build does not allow `url`, otherwise undefined. */
export function connectBlockedMessage(url: string): string | undefined {
  return isConnectAllowed(url) ? undefined : blockedHostMessage(url);
}
