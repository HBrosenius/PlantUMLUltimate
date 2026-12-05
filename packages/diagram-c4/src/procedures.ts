import { c4Macro } from "./model";

/**
 * Aliases declared through user-defined preprocessor procedures and functions. A diagram can wrap a C4 element in
 * `!procedure Svc($a, $l)` and declare it with `Svc(procA, "label")`; the engine expands that to a `Container`, so the
 * alias exists even though no element macro names it. This does not evaluate the preprocessor. It finds the
 * procedures whose body (directly, or through another such procedure) calls a C4 element macro, and treats every bare
 * identifier passed to a call of one of them as declared. That can hide an undeclared alias that is passed to such a
 * procedure for a reason other than its name, but it never reports a declared alias as missing. All scanning is plain
 * string work, linear in the source size.
 */

const ELEMENT_CATEGORIES = new Set(["person", "system", "container", "component", "boundary", "node"]);
const DEFINITIONS: Array<{ keyword: string; end: string }> = [
  { keyword: "!unquoted procedure", end: "!endprocedure" },
  { keyword: "!unquoted function", end: "!endfunction" },
  { keyword: "!procedure", end: "!endprocedure" },
  { keyword: "!function", end: "!endfunction" },
];

const isStart = (char: string | undefined): boolean =>
  char !== undefined && ((char >= "A" && char <= "Z") || (char >= "a" && char <= "z") || char === "_");
const isWord = (char: string | undefined): boolean =>
  isStart(char) || (char !== undefined && char >= "0" && char <= "9");

function isIdentifier(text: string): boolean {
  if (!isStart(text[0])) return false;
  for (let at = 1; at < text.length; at++) if (!isWord(text[at])) return false;
  return true;
}

/** The names called in a line: each identifier directly followed (after optional spaces) by "(". */
function callNames(line: string): string[] {
  const names: string[] = [];
  let at = 0;
  while (at < line.length) {
    if (!isStart(line[at])) {
      at++;
      continue;
    }
    let end = at + 1;
    while (isWord(line[end])) end++;
    let paren = end;
    while (line[paren] === " " || line[paren] === "\t") paren++;
    const variable = at > 0 && (line[at - 1] === "$" || line[at - 1] === "%");
    if (line[paren] === "(" && !variable) names.push(line.slice(at, end));
    at = end;
  }
  return names;
}

/** The top-level, comma-separated arguments of the call that opens at `open` (the index of its "("). */
function callArguments(line: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let quote = "";
  let start = open + 1;
  for (let at = open + 1; at < line.length; at++) {
    const char = line[at]!;
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") {
      if (depth === 0) {
        args.push(line.slice(start, at).trim());
        return args;
      }
      depth--;
    } else if (char === "," && depth === 0) {
      args.push(line.slice(start, at).trim());
      start = at + 1;
    }
  }
  return args;
}

export function procedureDeclaredAliases(source: string): Set<string> {
  const declared = new Set<string>();
  if (!source.includes("!")) return declared;
  const lines = source.split("\n").map((line) => line.trim());
  // Procedure name -> the names called in its body.
  const callees = new Map<string, string[]>();
  let current: string[] | undefined;
  let endKeyword = "";
  for (const line of lines) {
    if (current) {
      if (line.startsWith(endKeyword)) current = undefined;
      else if (!line.startsWith("'")) current.push(...callNames(line));
      continue;
    }
    const definition = DEFINITIONS.find((candidate) => line.startsWith(candidate.keyword));
    if (!definition) continue;
    const rest = line.slice(definition.keyword.length);
    if (rest[0] !== " " && rest[0] !== "\t") continue;
    const text = rest.trim();
    let end = 0;
    while (isWord(text[end])) end++;
    const name = text.slice(0, end);
    if (!isIdentifier(name)) continue;
    current = [];
    endKeyword = definition.end;
    callees.set(name, current);
  }
  if (callees.size === 0) return declared;
  // A procedure declares elements when its body calls an element macro, or a procedure that does.
  const callersOf = new Map<string, string[]>();
  const declaring = new Set<string>();
  const queue: string[] = [];
  for (const [name, called] of callees) {
    for (const callee of called) {
      const list = callersOf.get(callee);
      if (list) list.push(name);
      else callersOf.set(callee, [name]);
      const macro = c4Macro(callee);
      if (macro && ELEMENT_CATEGORIES.has(macro.category) && !declaring.has(name)) {
        declaring.add(name);
        queue.push(name);
      }
    }
  }
  while (queue.length > 0) {
    for (const caller of callersOf.get(queue.pop()!) ?? [])
      if (!declaring.has(caller)) {
        declaring.add(caller);
        queue.push(caller);
      }
  }
  if (declaring.size === 0) return declared;
  for (const line of lines) {
    if (line.startsWith("'") || line.startsWith("!")) continue;
    if (!isStart(line[0])) continue;
    let end = 1;
    while (isWord(line[end])) end++;
    if (!declaring.has(line.slice(0, end))) continue;
    let paren = end;
    while (line[paren] === " " || line[paren] === "\t") paren++;
    if (line[paren] !== "(") continue;
    for (const argument of callArguments(line, paren)) if (isIdentifier(argument)) declared.add(argument);
  }
  return declared;
}
