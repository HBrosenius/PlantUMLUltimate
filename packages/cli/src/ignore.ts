import type { Finding } from "./model";
import type { TreeSource } from "./source";

/** The repo-level ignore file, read from the repository root. */
export const IGNORE_FILE_NAME = ".plantuml-ultimate-ignore";
/** Label of the built-in defaults in the output. */
export const DEFAULT_IGNORE_LABEL = "stdlib";

/**
 * Built-in defaults, generic and not specific to any repository: vendored PlantUML libraries. A directory named
 * `stdlib` at any depth holds library fragments (include files without a matching `@end`, includes in `!else`
 * branches), so nothing below it is a document to check.
 */
const DEFAULT_PATTERNS: readonly string[] = ["stdlib/"];

const MAX_PATTERNS = 1000;
const MAX_PATTERN_LENGTH = 512;
export const MAX_IGNORE_FILE_BYTES = 64 * 1024;

/** One parsed pattern: path segments (a segment may be `**`) and whether it only matches directories. */
interface Rule {
  segments: string[];
  directoryOnly: boolean;
}

/** `*` matches any run of characters and `?` one character, inside one path segment. No RegExp is built. */
function globSegment(pattern: string, text: string): boolean {
  let p = 0;
  let t = 0;
  let starP = -1;
  let starT = 0;
  while (t < text.length) {
    const c = pattern[p];
    if (c === "*") {
      starP = p;
      starT = t;
      p += 1;
    } else if (c !== undefined && (c === "?" || c === text[t])) {
      p += 1;
      t += 1;
    } else if (starP !== -1) {
      starT += 1;
      t = starT;
      p = starP + 1;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p += 1;
  return p === pattern.length;
}

/** Match all of `path` against all of `pattern`; `**` is zero or more segments (one or more when it ends the pattern). */
function matchSegments(pattern: readonly string[], path: readonly string[]): boolean {
  const memo = new Map<number, boolean>();
  const width = path.length + 1;
  const from = (p: number, s: number): boolean => {
    const key = p * width + s;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let result: boolean;
    if (p === pattern.length) result = s === path.length;
    else if (pattern[p] === "**") {
      if (p === pattern.length - 1) result = s < path.length;
      else {
        result = false;
        for (let next = s; next <= path.length && !result; next += 1) result = from(p + 1, next);
      }
    } else {
      result = s < path.length && globSegment(pattern[p]!, path[s]!) && from(p + 1, s + 1);
    }
    memo.set(key, result);
    return result;
  };
  return from(0, 0);
}

function compile(pattern: string): Rule | undefined {
  const anchoredByLeadingSlash = pattern.startsWith("/");
  const directoryOnly = pattern.endsWith("/");
  const segments: string[] = [];
  for (const part of pattern.split("/")) {
    if (part === "" || part === ".") continue;
    // Consecutive `**` segments mean the same as one.
    if (part === "**" && segments[segments.length - 1] === "**") continue;
    segments.push(part);
  }
  if (segments.length === 0) return undefined;
  // Like .gitignore: a pattern with no slash except a trailing one matches at any depth.
  if (!anchoredByLeadingSlash && segments.length === 1) segments.unshift("**");
  return { segments, directoryOnly };
}

function compileAll(patterns: readonly string[]): Rule[] {
  return patterns.flatMap((pattern) => compile(pattern) ?? []);
}

/** A path is ignored when it, or any directory above it, matches a rule (a directory rule never matches a file). */
function matches(rules: readonly Rule[], path: string): boolean {
  const parts = path.split("/");
  for (let end = 1; end <= parts.length; end += 1) {
    const isDirectory = end < parts.length;
    const prefix = parts.slice(0, end);
    for (const rule of rules) {
      if (rule.directoryOnly && !isDirectory) continue;
      if (matchSegments(rule.segments, prefix)) return true;
    }
  }
  return false;
}

export interface ParsedIgnoreFile {
  rules: Rule[];
  /** Lines that were not accepted, with the reason. */
  rejected: { line: number; pattern: string; reason: string }[];
}

/**
 * Parse the ignore file: one pattern per line, `#` comments, blank lines skipped. Patterns are repository-relative
 * with `/`; a pattern that could leave the repository (`..`), uses `\`, `!` negation or a drive letter is rejected.
 */
export function parseIgnoreFile(text: string): ParsedIgnoreFile {
  const rules: Rule[] = [];
  const rejected: ParsedIgnoreFile["rejected"] = [];
  text.split("\n").forEach((raw, index) => {
    const pattern = raw.trim();
    if (pattern === "" || pattern.startsWith("#")) return;
    const reject = (reason: string) => rejected.push({ line: index + 1, pattern, reason });
    if (pattern.length > MAX_PATTERN_LENGTH) return reject("pattern is too long");
    if (pattern.startsWith("!")) return reject("negation is not supported");
    if (pattern.includes("\\") || pattern.includes("\0")) return reject('use "/" as the separator');
    const first = pattern.charCodeAt(0);
    const isLetter = (first >= 65 && first <= 90) || (first >= 97 && first <= 122);
    if (isLetter && pattern[1] === ":") return reject("patterns are relative to the repository root");
    if (pattern.split("/").includes("..")) return reject('".." patterns cannot leave the repository');
    if (rules.length >= MAX_PATTERNS) return reject("too many patterns");
    const rule = compile(pattern);
    if (rule) rules.push(rule);
  });
  return { rules, rejected };
}

export interface Ignore {
  /** The reason a path is ignored, or undefined. Explicitly named files are the caller's business. */
  reason(path: string): string | undefined;
  /** Findings about the ignore file itself (rejected patterns). */
  findings: Finding[];
}

export const NO_IGNORE: Ignore = { reason: () => undefined, findings: [] };

/** Build the matcher from the defaults and the ignore file of `source`. */
export async function loadIgnore(source: TreeSource): Promise<Ignore> {
  const defaults = compileAll(DEFAULT_PATTERNS);
  const read = await source.read(IGNORE_FILE_NAME);
  let file: Rule[] = [];
  const findings: Finding[] = [];
  const skipped = (why: string) =>
    findings.push({
      file: IGNORE_FILE_NAME,
      severity: "warning",
      code: "ignore-file-skipped",
      message: `${IGNORE_FILE_NAME} was not read: ${why}`,
    });
  if (read.state === "skipped") skipped(read.reason);
  else if (read.state === "ok") {
    if (read.text.length > MAX_IGNORE_FILE_BYTES) skipped(`larger than ${MAX_IGNORE_FILE_BYTES / 1024} KiB`);
    else {
      const parsed = parseIgnoreFile(read.text);
      file = parsed.rules;
      for (const item of parsed.rejected) {
        findings.push({
          file: IGNORE_FILE_NAME,
          line: item.line,
          column: 1,
          severity: "warning",
          code: "ignore-pattern-rejected",
          message: `Pattern ignored: ${item.reason}`,
        });
      }
    }
  }
  return {
    reason(path) {
      if (matches(defaults, path)) return DEFAULT_IGNORE_LABEL;
      if (matches(file, path)) return IGNORE_FILE_NAME;
      return undefined;
    },
    findings,
  };
}

/** The labels of the sources that ignored at least one file, in a fixed order. */
export function ignoredBy(reasons: Iterable<string>): string[] {
  const seen = new Set(reasons);
  return [DEFAULT_IGNORE_LABEL, IGNORE_FILE_NAME].filter((label) => seen.has(label));
}
