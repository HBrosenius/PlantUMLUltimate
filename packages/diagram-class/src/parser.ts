import { CLASS_DECLARATION_WORDS } from "./keywords";
import type { ClassDocument, ClassEntity, ClassMember, ClassPackage, ClassRelationshipKind } from "./model";

/** Groups: 1 source endpoint, 2 source multiplicity, 3 arrow, 4 target multiplicity, 5 target endpoint, 6 label, untrimmed. */
export const CLASS_RELATIONSHIP_PATTERN =
  /^\s*("[^"]+"|[\p{L}\p{N}_.$-]+)(?:\s+"([^"]+)")?\s+([^\s]+)\s+(?:"([^"]+)"\s+)?("[^"]+"|[\p{L}\p{N}_.$-]+)(?:\s*:(.*))?$/u;
/** Names PlantUML accepts unquoted as a relationship endpoint. */
export const BARE_CLASS_NAME = /^[\p{L}\p{N}_.$-]+$/u;
/** The keywords before a declared name, `+record` included. */
export const CLASS_DECLARATION_PREFIX = new RegExp(`^\\s*[+~#-]?(?:${CLASS_DECLARATION_WORDS})\\s+`, "i");
/** Groups: 1 keyword, 2 name, 3 name after `as`, 4 generic, 5 the rest of the line. */
export const CLASS_ENTITY_PATTERN = new RegExp(
  `^\\s*[+~#-]?(${CLASS_DECLARATION_WORDS})\\s+("[^"]+"|[^\\s{#<]+)(?:\\s+as\\s+("[^"]+"|[^\\s{#<]+))?(?:\\s*<(?!<)([^>{}]+)>)?([\\s\\S]*)$`,
  "i",
);
/**
 * The declaration on a line, if it is one. The keywords are also common class names, so a relationship
 * (`record --> A`) and a member (`record : id int`) are not declarations of their second word.
 *
 * Group 5 is the rest of the line without the opening brace, which is group 6. They are split here: a pattern that
 * looks for `{` and trailing spaces itself backtracks on every run of spaces.
 */
export function matchClassDeclaration(line: string): RegExpExecArray | null {
  const match = CLASS_ENTITY_PATTERN.exec(line);
  if (!match || match[2]!.startsWith(":")) return null;
  const relation = CLASS_RELATIONSHIP_PATTERN.exec(line);
  if (relation && /[-.]/.test(relation[3]!) && relation[1]!.toLowerCase() === match[1]!.toLowerCase()) return null;
  const tail = match[5]!.trimEnd();
  const opens = tail.endsWith("{");
  match[5] = opens ? tail.slice(0, -1) : tail;
  if (opens) match[6] = "{";
  return match;
}
/** `entity a as "Long name"` names the entity the other way round: the quoted text is the label. */
export const isAliasFirst = (name: string, afterAs: string | undefined) =>
  !name.startsWith('"') && Boolean(afterAs?.startsWith('"'));
const normalizedId = (v: string) => v.trim().replace(/^"|"$/g, "").toLowerCase();
const unquote = (v: string) =>
  v
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replaceAll("&#34;", '"');
const MAX_SOURCE_LENGTH = 100_000;
/**
 * Blanks out what PlantUML ignores — `/' ... '/` block comments and every diagram after the first
 * `@enduml` — with spaces, so the parser skips it while source offsets stay unchanged.
 */
const visibleSource = (source: string) => {
  const blank = (text: string) => text.replace(/[^\r\n]/g, " ");
  const visible = source.replace(/^[ \t]*\/'[\s\S]*?(?:'\/|(?![\s\S]))/gm, blank);
  const end = /^[ \t]*@enduml\b.*$/im.exec(visible);
  const after = end ? end.index + end[0].length : visible.length;
  const later = /^[ \t]*@startuml\b/im.exec(visible.slice(after));
  return later
    ? { text: visible.slice(0, after) + blank(visible.slice(after)), ignored: after + later.index }
    : { text: visible };
};
/** `--`, `..`, `==` and `__`, alone or around a title, draw a line across a body. */
const SEPARATOR = /^(--|\.\.|==|__)(?:.*\1)?$/;
const MODIFIERS = /\{(static|abstract|field|method)\}\s*/gi;
const member = (text: string, sourceRange: { from: number; to: number }, id: string): ClassMember => {
  const trimmed = text.trim();
  const modifiers = [...trimmed.matchAll(MODIFIERS)].map((match) => match[1]!.toLowerCase());
  let body = trimmed.replace(MODIFIERS, "").trim();
  const modifier = modifiers.includes("field") ? "field" : modifiers.includes("method") ? "method" : undefined;
  const required = /^\*(?!\*)/.test(body);
  if (required) body = body.slice(1).trim();
  const separator = SEPARATOR.test(body);
  const visibility = !separator && /^[+\-#~]/.test(body) ? (body[0] as "+" | "-" | "#" | "~") : undefined;
  if (visibility) body = body.slice(1).trim();
  // `+*id` draws the `*` as text, so it is not a marker and the member is left as written.
  const raw = separator || (body.startsWith("*") && !body.startsWith("**"));
  // No `\s*` next to the name: a long run of spaces would take quadratic time.
  const methodMatch = raw || modifier === "field" ? null : /^([^():]+)\((.*)\)\s*(?::(.+))?$/.exec(body);
  const fieldMatch = raw || methodMatch ? null : /^([^:]+):(.+)$/.exec(body);
  // `{field}`, `{method}` and `*` say what a lone name is.
  const named =
    !raw && !methodMatch && !fieldMatch && body && (modifier || (required && /^[\p{L}\p{N}_.$-]+$/u.test(body)));
  const plainField = !modifier && fieldMatch && /[()]/.test(fieldMatch[1]!);
  const field = plainField ? null : fieldMatch;
  const kind = methodMatch ? "method" : field || named ? (modifier ?? "field") : "raw";
  const name = (methodMatch?.[1] ?? field?.[1] ?? (named ? body : "")).trim();
  const type = (methodMatch?.[3] ?? field?.[2] ?? "").trim();
  return {
    id,
    text: trimmed,
    kind,
    ...(name ? { name } : {}),
    ...(type ? { type } : {}),
    ...(methodMatch ? { parameters: methodMatch[2] ?? "" } : {}),
    ...(kind === "method" && !methodMatch ? { bare: true } : {}),
    ...(visibility ? { visibility } : {}),
    ...(modifier ? { modifier } : {}),
    ...(required ? { required } : {}),
    isStatic: modifiers.includes("static"),
    isAbstract: modifiers.includes("abstract"),
    sourceRange,
  };
};
let lastSource: string | undefined;
let lastResult: ClassDocument | undefined;

export function parseClassDiagram(source: string): ClassDocument {
  if (source === lastSource && lastResult) return lastResult;
  const result = parseClassDiagramUncached(source);
  lastSource = source;
  lastResult = result;
  return result;
}

function parseClassDiagramUncached(source: string): ClassDocument {
  if (source.length > MAX_SOURCE_LENGTH) throw new RangeError("Class source exceeds the 100,000 character limit");
  const visible = visibleSource(source);
  // Keep existing IDs stable unless case folding would merge distinct PlantUML names.
  const names = new Map<string, Set<string>>();
  for (const match of visible.text.matchAll(
    new RegExp(
      `^[^\\S\\n]*[+~#-]?(?:${CLASS_DECLARATION_WORDS}|package|namespace|frame)\\s+("[^"]+"|[^\\s{#<]+)(?:\\s+as\\s+("[^"]+"|[^\\s{#<]+))?`,
      "gim",
    ),
  )) {
    const name = unquote(match[2] && isAliasFirst(match[1]!, match[2]) ? match[1]! : (match[2] ?? match[1]!));
    const variants = names.get(normalizedId(name)) ?? new Set<string>();
    variants.add(name);
    names.set(normalizedId(name), variants);
  }
  const normalize = (value: string) => {
    const name = unquote(value);
    return (names.get(normalizedId(name))?.size ?? 0) > 1 ? name : normalizedId(name);
  };
  const entities: ClassEntity[] = [];
  const packages: ClassPackage[] = [];
  const relationships: ClassDocument["relationships"] = [];
  const notes: ClassDocument["notes"] = [];
  const unknown: ClassDocument["unknown"] = [];
  const diagnostics: ClassDocument["diagnostics"] = [];
  const aliases = new Map<string, string>();
  const anonymousGroups: Array<{ depth: number; range: { from: number; to: number } }> = [];
  const stack: Array<{ item: ClassPackage; from: number }> = [];
  const lines: Array<{ text: string; from: number; to: number }> = [];
  if (visible.ignored !== undefined)
    diagnostics.push({
      severity: "warning",
      message: "Only the first @startuml diagram is edited visually",
      range: { from: visible.ignored, to: visible.ignored },
      code: "multiple-diagrams",
    });
  let offset = 0;
  for (const raw of visible.text.split("\n")) {
    // Ignore the carriage return of CRLF line endings while keeping offsets in the original source.
    const text = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    lines.push({ text, from: offset, to: offset + text.length });
    offset += raw.length + 1;
  }
  const consumed = new Set<number>();
  let lastRelationshipId: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const note = line.text.match(
      /^\s*note\s+(left|right|top|bottom)\s+of\s+("[^"]+"|[^\s:#]+(?:::(?:"[^"]+"|[^\s#]+))?)(?:\s+(#[\w]+))?\s*(?::\s*(.*))?$/i,
    );
    if (!note) continue;
    let end = i;
    let text = note[4] ?? "";
    if (!note[4]) {
      const body: string[] = [];
      end = i + 1;
      while (end < lines.length && !/^\s*end note\s*$/i.test(lines[end]!.text)) body.push(lines[end++]!.text);
      if (end >= lines.length) {
        diagnostics.push({
          severity: "error",
          message: "Note is missing end note",
          range: { from: line.from, to: line.to },
          code: "unterminated-note",
        });
        end = i;
      } else text = body.join("\n").trim();
    }
    for (let j = i; j <= end; j++) consumed.add(j);
    notes.push({
      id: `note-${notes.length}`,
      text,
      placement: note[1]!.toLowerCase() as "left" | "right" | "top" | "bottom",
      targetId: normalize(note[2]!),
      ...(note[3] ? { color: note[3] } : {}),
      sourceRange: { from: line.from, to: lines[end]!.to },
    });
    i = end;
  }
  let preservedDepth = 0;
  for (let i = 0; i < lines.length; i++) {
    if (consumed.has(i)) continue;
    const line = lines[i]!;
    const text = line.text.trim();
    const range = { from: line.from, to: line.to };
    if (preservedDepth > 0 || /^(?:skinparam|json)\b.*\{/i.test(text)) {
      const structural = text.replace(/"(?:\\.|[^"\\])*"/g, "");
      preservedDepth = Math.max(
        0,
        preservedDepth + (structural.match(/\{/g)?.length ?? 0) - (structural.match(/\}/g)?.length ?? 0),
      );
      unknown.push({ text: line.text, range });
      continue;
    }
    const linkNote = line.text.match(/^\s*note\s+on\s+link(?:\s+(#[\w]+))?\s*(?::\s*(.*))?$/i);
    if (linkNote) {
      let end = i;
      let noteText = linkNote[2] ?? "";
      if (!linkNote[2]) {
        const body: string[] = [];
        end = i + 1;
        while (end < lines.length && !/^\s*end note\s*$/i.test(lines[end]!.text)) body.push(lines[end++]!.text);
        if (end >= lines.length) {
          diagnostics.push({
            severity: "error",
            message: "Link note is missing end note",
            range,
            code: "unterminated-note",
          });
          end = i;
        } else noteText = body.join("\n").trim();
      }
      notes.push({
        id: `note-${notes.length}`,
        text: noteText,
        ...(lastRelationshipId ? { targetId: lastRelationshipId } : {}),
        ...(linkNote[1] ? { color: linkNote[1] } : {}),
        sourceRange: { from: line.from, to: lines[end]!.to },
      });
      if (!lastRelationshipId)
        diagnostics.push({
          severity: "error",
          message: "Link note has no preceding relationship",
          range,
          code: "orphan-link-note",
        });
      i = end;
      continue;
    }
    if (
      !text ||
      text.startsWith("'") ||
      /^@(?:startuml|enduml)\b/i.test(text) ||
      /^(?:title|caption|header|footer|skinparam\b|hide\b|show\b|left to right direction|top to bottom direction)/i.test(
        text,
      )
    )
      continue;
    if (/^together\s*\{\s*$/i.test(text)) {
      anonymousGroups.push({ depth: stack.length, range });
      unknown.push({ text: line.text, range });
      continue;
    }
    const pkg = line.text.match(
      /^\s*(package|namespace|folder|frame|node)\s+("[^"]+"|[^\s{#]+)(?:\s+as\s+([^\s{#]+))?(?:\s*<<[^>]+>>)?(?:\s+(#[\w/|\\-]+))?\s*\{\s*$/i,
    );
    if (pkg) {
      const label = unquote(pkg[2]!);
      const id = normalize(pkg[3] ?? label);
      const item: ClassPackage = {
        id,
        kind: pkg[1]!.toLowerCase() as ClassPackage["kind"],
        label,
        ...(pkg[3] ? { alias: pkg[3] } : {}),
        ...(pkg[4] ? { color: pkg[4] } : {}),
        ...(stack.at(-1) ? { parentId: stack.at(-1)!.item.id } : {}),
        sourceRange: range,
        openRange: range,
        closeRange: range,
      };
      packages.push(item);
      stack.push({ item, from: line.from });
      aliases.set(normalize(label), id);
      aliases.set(id, id);
      continue;
    }
    if (/^}\s*$/.test(text)) {
      if (anonymousGroups.at(-1)?.depth === stack.length) {
        anonymousGroups.pop();
        unknown.push({ text: line.text, range });
        continue;
      }
      const open = stack.pop();
      if (open) {
        open.item.closeRange = range;
        open.item.sourceRange = { from: open.from, to: line.to };
      } else
        diagnostics.push({
          severity: "error",
          message: "Unexpected closing brace",
          range,
          code: "unexpected-package-end",
        });
      continue;
    }
    const decl = matchClassDeclaration(line.text);
    if (decl) {
      const word = decl[1]!.toLowerCase();
      const kind = word.split(/\s/)[0] as ClassEntity["kind"];
      const swapped = isAliasFirst(decl[2]!, decl[3]);
      const label = unquote(swapped ? decl[3]! : decl[2]!);
      const alias = swapped ? decl[2] : decl[3];
      const id = normalize(alias ?? label);
      const rest = decl[5] ?? "";
      // Cut after the last `>>`, or every unclosed `<<` scans to the end of the line.
      const closed = rest.slice(0, rest.lastIndexOf(">>") + 2);
      const stereotype = closed.match(/<<(.*?)>>/)?.[1]?.trim();
      // A spot colour belongs to its stereotype, not to the entity.
      // Nor does a `#` inside a one-line body.
      const color = (closed.replace(/<<.*?>>/g, "") + rest.slice(closed.length)).split("{")[0]!.match(/#\w+/)?.[0];
      let end = i;
      const members: ClassMember[] = [];
      // From the first `{` to a closing `}`; found without a regex, which would backtrack over spaces and braces.
      const body = line.text.trimEnd();
      const bodyFrom = body.indexOf("{");
      const inlineMembers = bodyFrom >= 0 && body.endsWith("}") ? body.slice(bodyFrom + 1, -1).trim() : undefined;
      if (inlineMembers !== undefined) {
        const contentAt = line.text.indexOf(inlineMembers);
        for (const match of inlineMembers.matchAll(/[^;]+/g)) {
          const value = match[0].trim();
          if (!value || match.index === undefined) continue;
          const leading = match[0].indexOf(value);
          const from = line.from + contentAt + match.index + leading;
          members.push(member(value, { from, to: from + value.length }, `${id}:member-${members.length}`));
        }
      } else if (decl[6]) {
        end = i + 1;
        while (end < lines.length && !/^\s*}\s*$/.test(lines[end]!.text)) {
          const memberLine = lines[end++]!;
          const value = memberLine.text.trim();
          if (!value || value.startsWith("'")) continue;
          const from = memberLine.from + memberLine.text.indexOf(value);
          members.push(member(value, { from, to: from + value.length }, `${id}:member-${members.length}`));
        }
        if (end >= lines.length) {
          diagnostics.push({ severity: "error", message: `${label} is missing }`, range, code: "unterminated-class" });
          end = i;
        } else for (let j = i + 1; j <= end; j++) consumed.add(j);
      }
      const item: ClassEntity = {
        id,
        kind,
        label,
        ...(alias ? { alias } : {}),
        ...(decl[4] ? { generic: decl[4] } : {}),
        ...(stereotype ? { stereotype } : {}),
        ...(color ? { color } : {}),
        members,
        ...(stack.at(-1) ? { packageId: stack.at(-1)!.item.id } : {}),
        sourceRange: { from: line.from, to: lines[end]!.to },
        openRange: range,
      };
      entities.push(item);
      aliases.set(normalize(label), id);
      aliases.set(id, id);
      i = end;
      continue;
    }
    const rel = line.text.match(CLASS_RELATIONSHIP_PATTERN);
    if (rel && /[-.]/.test(rel[3]!)) {
      const arrow = rel[3]!;
      const modifiers =
        arrow
          .match(/\[([^[\]]+)\]/)?.[1]
          ?.split(",")
          .map((value) => value.trim()) ?? [];
      const color = modifiers.find((value) => value.startsWith("#"));
      const lineStyle = modifiers.find((value) => ["dashed", "dotted", "bold"].includes(value)) as
        "dashed" | "dotted" | "bold" | undefined;
      // Crow's-foot ends say how many, not which kind of relationship: their `o` is no aggregation.
      const crowsFoot = /[{}]|\|\||\|o|o\|/.test(arrow.replace(/\[[^[\]]*\]/g, ""));
      const kind: ClassRelationshipKind =
        arrow.includes("<|") || arrow.includes("|>")
          ? arrow.includes(".")
            ? "implementation"
            : "inheritance"
          : crowsFoot
            ? "association"
            : arrow.includes("*")
              ? "composition"
              : arrow.includes("o")
                ? "aggregation"
                : arrow.includes(".")
                  ? "dependency"
                  : "association";
      const relationshipId = `relationship-${relationships.length}`;
      relationships.push({
        id: relationshipId,
        from: aliases.get(normalize(rel[1]!)) ?? normalize(rel[1]!),
        to: aliases.get(normalize(rel[5]!)) ?? normalize(rel[5]!),
        arrow,
        kind,
        ...(rel[2] ? { fromMultiplicity: rel[2] } : {}),
        ...(rel[4] ? { toMultiplicity: rel[4] } : {}),
        ...(rel[6]?.trim() ? { label: rel[6].trim() } : {}),
        ...(color ? { color } : {}),
        ...(lineStyle ? { lineStyle } : {}),
        sourceRange: range,
      });
      lastRelationshipId = relationshipId;
      continue;
    }
    unknown.push({ text: line.text, range });
  }
  for (const open of stack)
    diagnostics.push({
      severity: "error",
      message: `Package ${open.item.label} is missing }`,
      range: open.item.openRange,
      code: "unterminated-package",
    });
  const declarations = [...entities, ...packages];
  const ids = new Set(entities.map((x) => x.id));
  for (const declaration of declarations) {
    if (
      declarations.some(
        (item) => item !== declaration && item.id === declaration.id && item.label !== declaration.label,
      )
    )
      diagnostics.push({
        severity: "error",
        message: `Duplicate alias: ${declaration.alias ?? declaration.label}`,
        range: declaration.sourceRange,
        code: "duplicate-alias",
      });
  }
  for (const r of relationships) {
    // PlantUML relationships introduce undeclared classes implicitly.
    // Resolve forward declarations before collecting valid note targets.
    r.from = aliases.get(r.from) ?? r.from;
    r.to = aliases.get(r.to) ?? r.to;
    ids.add(r.from);
    ids.add(r.to);
  }
  for (const group of anonymousGroups)
    diagnostics.push({
      severity: "error",
      message: "Together group is missing }",
      range: group.range,
      code: "unterminated-group",
    });
  const noteTargets = new Set([...ids, ...relationships.map((item) => item.id)]);
  for (const note of notes)
    if (note.targetId && !noteTargets.has(normalize(note.targetId.split("::")[0]!)))
      diagnostics.push({
        severity: "error",
        message: "Unknown note target",
        range: note.sourceRange,
        code: "unknown-note-target",
      });
  return {
    entities,
    packages,
    relationships,
    notes,
    stereotypes: [...new Set(entities.flatMap((x) => (x.stereotype ? [x.stereotype] : [])))],
    unknown,
    diagnostics,
  };
}
export const findClassObjectAt = (d: ClassDocument, p: number) =>
  [...d.entities, ...d.packages, ...d.relationships, ...d.notes]
    .filter((x) => p >= x.sourceRange.from && p <= x.sourceRange.to)
    .sort((a, b) => a.sourceRange.to - a.sourceRange.from - (b.sourceRange.to - b.sourceRange.from))[0];
