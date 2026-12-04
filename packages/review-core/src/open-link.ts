/**
 * The "Open in PlantUML Ultimate" link (B6 R7): built by the review CLI, read and validated by the web app.
 *
 * The link is the app's address plus a URL fragment, `#open=github&repo=owner/repo&ref=feature/x&path=docs/a.puml`
 * (GitLab: `open=gitlab`, and `host=https://gitlab.example.com` for a self-managed server). It names a file on a
 * branch and nothing else. Never a token: the app uses the token the person saved in its own Settings. A fragment
 * is not sent to any server, so the link reveals nothing to the host that serves the app.
 *
 * Everything here treats its input as hostile (a link can be written by anyone): it is checked character by
 * character, with no regular expressions, and anything unexpected is refused with a message the app shows.
 */

// This package is compiled without a DOM or Node library (see tsconfig.json). `URL` and `URLSearchParams` exist in
// every runtime that uses it (browsers and Node), so only the parts used here are declared, and nothing is emitted.
interface UrlLike {
  protocol: string;
  username: string;
  password: string;
  hostname: string;
  pathname: string;
  search: string;
  hash: string;
  href: string;
  origin: string;
  toString(): string;
}
declare const URL: new (input: string) => UrlLike;
declare class URLSearchParams {
  constructor(init?: string);
  get(name: string): string | null;
  getAll(name: string): string[];
  has(name: string): boolean;
  set(name: string, value: string): void;
  delete(name: string): void;
  keys(): Iterable<string>;
  toString(): string;
}

export type OpenLinkProvider = "github" | "gitlab";

export interface OpenLinkTarget {
  provider: OpenLinkProvider;
  /** `owner/repo` (GitHub) or the project's full path `group/subgroup/project` (GitLab). */
  repo: string;
  /** The branch, tag or commit the file is read from. */
  ref: string;
  /** Path of the file inside the repository, without a leading slash. */
  path: string;
  /** GitLab only: the https origin of a self-managed server. Absent means gitlab.com. */
  host?: string;
}

export type OpenLinkResult = { ok: true; target: OpenLinkTarget } | { ok: false; message: string };

/** The fragment key that marks an open link. */
export const OPEN_LINK_KEY = "open";

const MAX_SEGMENT = 100;
const MAX_REPO_SEGMENTS_GITLAB = 20;
const MAX_REF = 255;
const MAX_PATH = 1024;
const FILE_EXTENSIONS = [".puml", ".plantuml", ".pu", ".iuml", ".wsd"];

const isAsciiLetterOrDigit = (code: number) =>
  (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

function validName(segment: string): boolean {
  if (segment.length === 0 || segment.length > MAX_SEGMENT || segment === "." || segment === "..") return false;
  for (let index = 0; index < segment.length; index += 1) {
    const code = segment.charCodeAt(index);
    // Letters, digits, `.`, `_` and `-`: what GitHub and GitLab allow in account, group and project names.
    if (!isAsciiLetterOrDigit(code) && code !== 46 && code !== 95 && code !== 45) return false;
  }
  return true;
}

function hasControl(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

const REF_FORBIDDEN = " ~^:?*[\\";

/** Git's own rules for a ref name, in the strict direction (a few rare but legal names are refused). */
function validRef(ref: string): boolean {
  if (ref.length === 0 || ref.length > MAX_REF) return false;
  if (ref.startsWith("-") || ref.startsWith("/") || ref.startsWith(".")) return false;
  if (ref.endsWith("/") || ref.endsWith(".") || ref.endsWith(".lock")) return false;
  if (ref.includes("..") || ref.includes("//") || ref.includes("@{") || ref === "@") return false;
  if (hasControl(ref)) return false;
  for (const character of ref) if (REF_FORBIDDEN.includes(character)) return false;
  return true;
}

function validPath(path: string): boolean {
  if (path.length === 0 || path.length > MAX_PATH) return false;
  if (hasControl(path) || path.includes("\\")) return false;
  if (path.startsWith("/") || path.endsWith("/")) return false;
  for (const segment of path.split("/")) if (segment === "" || segment === "." || segment === "..") return false;
  const lower = path.toLowerCase();
  return FILE_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

/** The https origin of a GitLab server, or undefined when `host` is anything else (a path, credentials, http). */
function gitLabOrigin(host: string): string | undefined {
  let url: UrlLike;
  try {
    url = new URL(host);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return undefined;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return undefined;
  return url.origin;
}

export interface OpenLinkFields {
  provider: string;
  repo: string;
  ref: string;
  path: string;
  host?: string | undefined;
}

/** Checks the four fields (and the optional GitLab host) and returns the clean target, or what is wrong with them. */
export function validateOpenLinkTarget(fields: OpenLinkFields): OpenLinkResult {
  const fail = (message: string): OpenLinkResult => ({ ok: false, message });
  if (fields.provider !== "github" && fields.provider !== "gitlab")
    return fail('The link names a Git host this app does not know. It must be "github" or "gitlab".');
  const provider: OpenLinkProvider = fields.provider;
  const segments = fields.repo.split("/");
  const limit = provider === "github" ? 2 : MAX_REPO_SEGMENTS_GITLAB;
  const tooFew = segments.length < 2;
  const tooMany = provider === "github" ? segments.length !== 2 : segments.length > limit;
  if (tooFew || tooMany || !segments.every(validName))
    return fail(
      provider === "github"
        ? "The repository in the link is not valid. Expected owner/repo, using letters, digits, dots, dashes and underscores."
        : "The project in the link is not valid. Expected group/project (with optional subgroups), using letters, digits, dots, dashes and underscores.",
    );
  if (!validRef(fields.ref)) return fail("The branch or ref in the link is not a valid Git ref name.");
  if (!validPath(fields.path))
    return fail("The file path in the link is not valid. It must be a relative path to a PlantUML file.");
  let host: string | undefined;
  if (fields.host !== undefined && fields.host !== "") {
    if (provider !== "gitlab") return fail("Only GitLab links can name a server.");
    host = gitLabOrigin(fields.host);
    if (host === undefined)
      return fail("The GitLab server in the link must be a plain https address, like https://gitlab.example.com.");
  }
  return {
    ok: true,
    target: { provider, repo: fields.repo, ref: fields.ref, path: fields.path, ...(host ? { host } : {}) },
  };
}

const KEYS = [OPEN_LINK_KEY, "repo", "ref", "path", "host"] as const;

/**
 * Reads an open link from a URL fragment (with or without the leading `#`). Returns undefined when the fragment
 * is not an open link at all (no `open` key), so other fragments, such as collaboration links, are left alone.
 */
export function parseOpenLinkFragment(fragment: string): OpenLinkResult | undefined {
  const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
  if (!params.has(OPEN_LINK_KEY)) return undefined;
  for (const key of KEYS) {
    if (params.getAll(key).length > 1)
      return { ok: false, message: `The link is malformed: "${key}" appears more than once.` };
  }
  for (const key of ["repo", "ref", "path"] as const) {
    if (!params.get(key))
      return {
        ok: false,
        message: `The link is incomplete: it has no "${key}". Open the link from the review comment again.`,
      };
  }
  return validateOpenLinkTarget({
    provider: params.get(OPEN_LINK_KEY) ?? "",
    repo: params.get("repo") ?? "",
    ref: params.get("ref") ?? "",
    path: params.get("path") ?? "",
    host: params.get("host") ?? undefined,
  });
}

/** The fragment without the open-link keys, so the rest of the address (a collaboration link) is kept. */
export function withoutOpenLink(pageUrl: string): string {
  const url = new URL(pageUrl);
  const params = new URLSearchParams(url.hash.slice(1));
  for (const key of KEYS) params.delete(key);
  url.hash = params.toString();
  return url.toString();
}

/**
 * Whether `appUrl` can carry an open link: https (http only for localhost, for local runs), no credentials, and none
 * of the characters that would end a Markdown link or an HTML attribute. Returns the reason when it cannot.
 */
export function checkAppUrl(appUrl: string): { ok: true; url: string } | { ok: false; message: string } {
  let url: UrlLike;
  try {
    url = new URL(appUrl);
  } catch {
    return { ok: false, message: "the app address is not a valid URL" };
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
    return { ok: false, message: "the app address must start with https://" };
  if (url.username !== "" || url.password !== "")
    return { ok: false, message: "the app address must not contain a user name or password" };
  url.hash = "";
  const href = url.href;
  for (const character of href) {
    if (character.charCodeAt(0) <= 32 || "()<>\"'`\\".includes(character))
      return { ok: false, message: "the app address contains a character that is not allowed in it" };
  }
  return { ok: true, url: href };
}

/** The link for one file, or undefined when the app address or a field is not valid (no half-built link). */
export function buildOpenLink(appUrl: string, fields: OpenLinkFields): string | undefined {
  const app = checkAppUrl(appUrl);
  if (!app.ok) return undefined;
  const checked = validateOpenLinkTarget(fields);
  if (!checked.ok) return undefined;
  const { target } = checked;
  const params = new URLSearchParams();
  params.set(OPEN_LINK_KEY, target.provider);
  params.set("repo", target.repo);
  params.set("ref", target.ref);
  params.set("path", target.path);
  if (target.host) params.set("host", target.host);
  const url = new URL(app.url);
  url.hash = params.toString();
  return url.href;
}
