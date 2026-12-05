import type { DiagramKind } from "@plantuml-studio/review-core";
import { KIND_LABEL, type Finding, type Severity } from "./model";
import type { TreeSource } from "./source";

/**
 * Team rules (B6 R6): `.plantuml-ultimate.json` at the repository root. A small, fixed set of rules that `check` and
 * `review` apply to every checked diagram, each with its own severity. The file is read, never run: it is JSON, it is
 * validated strictly (an unknown key, a wrong type or a value out of range is an error, not a guess), and a bad file
 * stops the command with exit status 2 rather than being half applied.
 *
 * The rules look at the lines of the source. They use plain string operations on those lines: no regular
 * expressions, none built from the configuration, and nothing is evaluated.
 */

export const CONFIG_FILE_NAME = ".plantuml-ultimate.json";
export const MAX_CONFIG_BYTES = 64 * 1024;
/** The only version of the file format so far. */
export const CONFIG_VERSION = 1;

const MAX_LIST = 200;
const MAX_ENTRY_LENGTH = 200;
const MAX_PROBLEMS = 20;
const MAX_ELEMENTS_LIMIT = 100_000;

/** The configuration file is not usable. The command prints the problems and exits with status 2. */
export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`${CONFIG_FILE_NAME} is not valid`);
    this.name = "ConfigError";
  }
}

interface RuleBase {
  severity: Severity;
  /** Only diagrams of these kinds. Absent: every kind. */
  kinds?: readonly DiagramKind[];
}

export interface RuleSet {
  requireTitle?: RuleBase;
  forbidSkinparam?: RuleBase & { names: readonly string[] };
  forbidInclude?: RuleBase & { targets: readonly string[] };
  maxElements?: RuleBase & { max: number };
}

/** The rule names as written in the file, in the order they are applied and listed. */
export const RULE_NAMES = ["require-title", "forbid-skinparam", "forbid-include", "max-elements"] as const;
type RuleName = (typeof RULE_NAMES)[number];

const KINDS = Object.keys(KIND_LABEL) as DiagramKind[];
const SEVERITIES: readonly Severity[] = ["error", "warning", "note"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function hasControl(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/** What `JSON.stringify` would show for a value in an error message, shortened. Never the whole text. */
function show(value: unknown): string {
  const text = typeof value === "string" ? JSON.stringify(value) : (JSON.stringify(value) ?? String(value));
  return text.length > 40 ? `${text.slice(0, 37)}...` : text;
}

class Problems {
  readonly list: string[] = [];
  add(path: string, message: string): void {
    if (this.list.length < MAX_PROBLEMS) this.list.push(`${path}: ${message}`);
    else if (this.list.length === MAX_PROBLEMS) this.list.push("more problems were left out");
  }
}

function unknownKeys(object: Record<string, unknown>, allowed: readonly string[], path: string, problems: Problems) {
  for (const key of Object.keys(object)) {
    if (!allowed.includes(key)) problems.add(path === "" ? key : `${path}.${key}`, "unknown key");
  }
}

function readBase(object: Record<string, unknown>, path: string, problems: Problems): RuleBase | undefined {
  let severity: Severity | undefined;
  const given = object["severity"];
  if (given === undefined) severity = "warning";
  else if (typeof given === "string" && SEVERITIES.includes(given as Severity)) severity = given as Severity;
  else problems.add(`${path}.severity`, `must be "error", "warning" or "note" (got ${show(given)})`);
  let kinds: DiagramKind[] | undefined;
  if (object["kinds"] !== undefined) {
    const list = object["kinds"];
    if (!Array.isArray(list) || list.length === 0 || list.length > KINDS.length) {
      problems.add(`${path}.kinds`, `must be a non-empty list of diagram kinds (${KINDS.join(", ")})`);
    } else {
      const valid: DiagramKind[] = [];
      list.forEach((item, index) => {
        if (typeof item === "string" && KINDS.includes(item as DiagramKind)) valid.push(item as DiagramKind);
        else problems.add(`${path}.kinds[${index}]`, `unknown diagram kind ${show(item)} (use ${KINDS.join(", ")})`);
      });
      if (valid.length === list.length) kinds = valid;
    }
  }
  if (severity === undefined) return undefined;
  return { severity, ...(kinds === undefined ? {} : { kinds }) };
}

function readStringList(value: unknown, path: string, problems: Problems): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) {
    problems.add(path, "must be a non-empty list of strings");
    return undefined;
  }
  if (value.length > MAX_LIST) {
    problems.add(path, `has more than ${MAX_LIST} entries`);
    return undefined;
  }
  const out: string[] = [];
  let valid = true;
  value.forEach((item, index) => {
    if (typeof item !== "string" || item.trim() === "" || item.length > MAX_ENTRY_LENGTH || hasControl(item)) {
      problems.add(`${path}[${index}]`, `must be a non-empty string of up to ${MAX_ENTRY_LENGTH} characters`);
      valid = false;
    } else out.push(item.trim());
  });
  return valid ? out : undefined;
}

/**
 * Reads the text of a configuration file. Throws `ConfigError` listing every problem found (up to 20), so one run
 * shows them all.
 */
export function parseRules(text: string): RuleSet {
  const problems = new Problems();
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (error) {
    const reason = error instanceof SyntaxError ? error.message : "unreadable";
    throw new ConfigError([`not valid JSON (${reason})`]);
  }
  if (!isRecord(data)) throw new ConfigError(["the file must hold one JSON object"]);
  unknownKeys(data, ["version", "rules"], "", problems);
  if (data["version"] !== CONFIG_VERSION) {
    problems.add("version", `is required and must be ${CONFIG_VERSION} (got ${show(data["version"])})`);
  }
  const rules = data["rules"];
  const result: RuleSet = {};
  if (!isRecord(rules)) problems.add("rules", "is required and must be an object of rules");
  else {
    unknownKeys(rules, RULE_NAMES, "rules", problems);
    for (const name of RULE_NAMES) {
      if (!Object.hasOwn(rules, name)) continue;
      const entry = rules[name];
      const path = `rules.${name}`;
      if (!isRecord(entry)) {
        problems.add(path, "must be an object (use {} for the defaults)");
        continue;
      }
      readRule(name, entry, path, result, problems);
    }
  }
  if (problems.list.length > 0) throw new ConfigError(problems.list);
  return result;
}

function readRule(name: RuleName, entry: Record<string, unknown>, path: string, into: RuleSet, problems: Problems) {
  const common = ["severity", "kinds"];
  if (name === "require-title") {
    unknownKeys(entry, common, path, problems);
    const base = readBase(entry, path, problems);
    if (base) into.requireTitle = base;
  } else if (name === "forbid-skinparam") {
    unknownKeys(entry, [...common, "names"], path, problems);
    const base = readBase(entry, path, problems);
    const names = readStringList(entry["names"], `${path}.names`, problems);
    if (base && names) into.forbidSkinparam = { ...base, names };
  } else if (name === "forbid-include") {
    unknownKeys(entry, [...common, "targets"], path, problems);
    const base = readBase(entry, path, problems);
    const targets = readStringList(entry["targets"], `${path}.targets`, problems);
    if (base && targets) into.forbidInclude = { ...base, targets };
  } else {
    unknownKeys(entry, [...common, "max"], path, problems);
    const base = readBase(entry, path, problems);
    const max = entry["max"];
    if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > MAX_ELEMENTS_LIMIT) {
      problems.add(`${path}.max`, `must be a whole number from 1 to ${MAX_ELEMENTS_LIMIT} (got ${show(max)})`);
    } else if (base) into.maxElements = { ...base, max };
  }
}

export interface LoadedRules {
  rules: RuleSet;
  /** How many rules are switched on, for the output. */
  count: number;
}

/** Reads and validates the file from one side of a comparison. No file: undefined. A bad file: `ConfigError`. */
export async function loadRules(source: TreeSource): Promise<LoadedRules | undefined> {
  const read = await source.read(CONFIG_FILE_NAME);
  if (read.state === "missing") return undefined;
  if (read.state === "skipped") throw new ConfigError([`was not read: ${read.reason}`]);
  if (read.text.length > MAX_CONFIG_BYTES) throw new ConfigError([`is larger than ${MAX_CONFIG_BYTES / 1024} KiB`]);
  const rules = parseRules(read.text);
  return { rules, count: Object.keys(rules).length };
}

// ---------------------------------------------------------------------------------------------------------------
// Applying the rules

interface Line {
  /** 1-based line number in the file. */
  number: number;
  /** Trimmed text. */
  text: string;
  lower: string;
}

/** The lines that are not blank and not comments (`'` lines and `/' ... '/` blocks). */
function significantLines(source: string): Line[] {
  const lines: Line[] = [];
  let inBlock = false;
  source.split("\n").forEach((raw, index) => {
    const text = raw.trim();
    if (inBlock) {
      if (text.includes("'/")) inBlock = false;
      return;
    }
    if (text.startsWith("/'")) {
      if (!text.includes("'/", 2)) inBlock = true;
      return;
    }
    if (text === "" || text.startsWith("'")) return;
    lines.push({ number: index + 1, text, lower: text.toLowerCase() });
  });
  return lines;
}

const isWord = (code: number) =>
  (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;

/** `lower` starts with `keyword` and the keyword ends there (space, end of line, a bracket), so `titles` is not `title`. */
function startsWithKeyword(lower: string, keyword: string): boolean {
  return lower.startsWith(keyword) && (lower.length === keyword.length || !isWord(lower.charCodeAt(keyword.length)));
}

function firstLineOf(source: string): number {
  const lines = source.split("\n");
  const index = lines.findIndex((line) => line.trimStart().toLowerCase().startsWith("@start"));
  return index === -1 ? 1 : index + 1;
}

const INCLUDE_DIRECTIVES = ["!includeurl", "!include_many", "!include_once", "!includesub", "!include"];

/** Include target of a line (`!include <C4/C4_Container>`, `!include "a.puml"`, `!include a.puml!SUB`), or undefined. */
function includeTarget(line: Line): string | undefined {
  for (const directive of INCLUDE_DIRECTIVES) {
    if (!startsWithKeyword(line.lower, directive)) continue;
    let target = line.text.slice(directive.length).trim();
    if (target.length >= 2 && target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim();
    else if (target.length >= 2 && target.startsWith('"') && target.endsWith('"')) target = target.slice(1, -1).trim();
    return target;
  }
  return undefined;
}

/** Names set by `skinparam`, with the line they are on. Both `skinparam name value` and `skinparam element { name value }`. */
function skinparamUses(lines: readonly Line[]): Array<{ line: number; names: string[] }> {
  const uses: Array<{ line: number; names: string[] }> = [];
  let element: string | undefined;
  for (const line of lines) {
    if (element !== undefined) {
      if (line.text.startsWith("}")) {
        element = undefined;
        continue;
      }
      const name = firstToken(line.lower);
      uses.push({ line: line.number, names: [name, `${element}${name}`] });
    } else if (startsWithKeyword(line.lower, "skinparam")) {
      const rest = line.lower.slice("skinparam".length).trim();
      if (rest.endsWith("{")) {
        element = firstToken(rest.slice(0, -1).trim());
        continue;
      }
      uses.push({ line: line.number, names: [firstToken(rest)] });
    }
  }
  return uses;
}

function firstToken(text: string): string {
  let end = 0;
  while (end < text.length && text.charCodeAt(end) > 32) end += 1;
  return text.slice(0, end);
}

const TEXT_BLOCK_STARTS = ["title", "header", "footer", "caption", "legend"];
const SINGLE_LINE_SKIPS = [
  "title",
  "header",
  "footer",
  "caption",
  "skinparam",
  "hide",
  "show",
  "scale",
  "left to right direction",
  "top to bottom direction",
];

/**
 * How many statements the diagram has: the significant lines minus `@start`/`@end`, `!` directives, `skinparam`
 * (and the lines in its braces), `title`, `header`, `footer`, `caption`, `legend` (and the text of such a block),
 * `hide`/`show`, `scale`, the direction lines and lines that only close a brace. It is the same simple count for
 * every diagram kind, a size guard rather than a parse, and the output says so.
 */
function statements(lines: readonly Line[]): Line[] {
  const counted: Line[] = [];
  let openBlock: string | undefined;
  let inSkinparam = false;
  for (const line of lines) {
    if (openBlock !== undefined) {
      if (line.lower.startsWith(`end${openBlock}`) || line.lower.startsWith(`end ${openBlock}`)) openBlock = undefined;
      continue;
    }
    if (inSkinparam) {
      if (line.text.startsWith("}")) inSkinparam = false;
      continue;
    }
    if (line.text.startsWith("@") || line.text.startsWith("!") || line.text === "}") continue;
    if (startsWithKeyword(line.lower, "skinparam")) {
      if (line.text.endsWith("{")) inSkinparam = true;
      continue;
    }
    const block = TEXT_BLOCK_STARTS.find((keyword) => startsWithKeyword(line.lower, keyword));
    if (block !== undefined) {
      // `title Text` is one line; a bare `title` (or `legend right`) opens a block that ends at `end title`.
      const rest = line.lower.slice(block.length).trim();
      if (rest === "" || (block === "legend" && (rest === "left" || rest === "right" || rest === "center"))) {
        openBlock = block;
      }
      continue;
    }
    if (SINGLE_LINE_SKIPS.some((keyword) => startsWithKeyword(line.lower, keyword))) continue;
    counted.push(line);
  }
  return counted;
}

/**
 * Applies the rules to one diagram. `kind` is the detected kind (a rule with `kinds` skips other kinds, and
 * diagrams of unknown kind). Include fragments (`.iuml`) are not diagrams of their own and are skipped.
 */
export function applyRules(file: string, kind: DiagramKind | undefined, source: string, rules: RuleSet): Finding[] {
  if (file.toLowerCase().endsWith(".iuml")) return [];
  const applies = (rule: RuleBase) => rule.kinds === undefined || (kind !== undefined && rule.kinds.includes(kind));
  const findings: Finding[] = [];
  const lines = significantLines(source);
  const make = (rule: RuleBase, code: string, message: string, line: number): Finding => ({
    file,
    line,
    column: 1,
    severity: rule.severity,
    code,
    message,
  });

  if (rules.requireTitle && applies(rules.requireTitle)) {
    const has = lines.some((line) => startsWithKeyword(line.lower, "title"));
    if (!has) {
      findings.push(
        make(
          rules.requireTitle,
          "rule-require-title",
          "The diagram has no title (rule require-title)",
          firstLineOf(source),
        ),
      );
    }
  }

  if (rules.forbidSkinparam && applies(rules.forbidSkinparam)) {
    const forbidden = new Set(rules.forbidSkinparam.names.map((name) => name.toLowerCase()));
    for (const use of skinparamUses(lines)) {
      const hit = use.names.find((name) => forbidden.has(name));
      if (hit !== undefined) {
        findings.push(
          make(
            rules.forbidSkinparam,
            "rule-forbid-skinparam",
            `skinparam ${hit} is not allowed here (rule forbid-skinparam)`,
            use.line,
          ),
        );
      }
    }
  }

  if (rules.forbidInclude && applies(rules.forbidInclude)) {
    const targets = rules.forbidInclude.targets.map((target) => target.toLowerCase());
    for (const line of lines) {
      const target = includeTarget(line);
      if (target === undefined) continue;
      const lower = target.toLowerCase();
      if (targets.some((entry) => lower === entry || lower.startsWith(entry))) {
        findings.push(
          make(
            rules.forbidInclude,
            "rule-forbid-include",
            `Including ${show(target)} is not allowed here (rule forbid-include)`,
            line.number,
          ),
        );
      }
    }
  }

  if (rules.maxElements && applies(rules.maxElements)) {
    const counted = statements(lines);
    if (counted.length > rules.maxElements.max) {
      findings.push(
        make(
          rules.maxElements,
          "rule-max-elements",
          `The diagram has ${counted.length} statements; the limit is ${rules.maxElements.max} (rule max-elements)`,
          counted[rules.maxElements.max]!.number,
        ),
      );
    }
  }
  return findings;
}
