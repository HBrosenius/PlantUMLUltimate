import type {
  ClassDocument,
  ClassEntity,
  ClassEntityKind,
  ClassMember,
  ClassPackage,
  ClassNote,
  ClassRelationship,
  ClassRelationshipKind,
} from "./model";
import { classKindKeyword } from "./keywords";
import {
  BARE_CLASS_NAME,
  CLASS_ENTITY_PATTERN,
  CLASS_RELATIONSHIP_PATTERN,
  isAliasFirst,
  matchClassDeclaration,
} from "./parser";
export interface ClassEntityInput {
  kind: ClassEntityKind;
  label: string;
  alias?: string;
  generic?: string;
  stereotype?: string;
  color?: string;
  members: string[];
}
export interface ClassMemberInput {
  kind: "field" | "method" | "raw";
  name?: string;
  type?: string;
  parameters?: string;
  visibility?: "+" | "-" | "#" | "~";
  isStatic?: boolean;
  isAbstract?: boolean;
  modifier?: "field" | "method" | undefined;
  required?: boolean;
  bare?: boolean;
  text?: string;
}
export interface ClassPackageInput {
  kind: ClassPackage["kind"];
  label: string;
  alias?: string;
  color?: string;
  parentId?: string;
}
export interface ClassRelationshipInput {
  from: string;
  to: string;
  kind: ClassRelationshipKind;
  label?: string;
  fromMultiplicity?: string;
  toMultiplicity?: string;
  color?: string;
  lineStyle?: "solid" | "dashed" | "dotted" | "bold";
  arrow?: string | undefined;
}
export interface ClassNoteInput {
  text: string;
  placement: "left" | "right" | "top" | "bottom";
  targetId: string;
  color?: string;
}
const MAX_SOURCE_LENGTH = 100_000;
// PlantUML has no escape for `"` in a quoted name, but renders the `&#34;` character reference.
const quote = (v: string) => `"${v.replaceAll('"', "&#34;")}"`;
/** Writes an endpoint bare when PlantUML accepts it unquoted, otherwise quoted. */
const endpoint = (name: string) => (BARE_CLASS_NAME.test(name) ? name : `"${name.replaceAll('"', "&#34;")}"`);
const ref = (d: ClassDocument, id: string) => {
  const x = d.entities.find((e) => e.id === id);
  return endpoint(x?.alias ?? x?.label ?? id);
};
/** Replaces only the endpoint tokens of a relationship that refer to a renamed entity. */
const endpointEdits = (s: string, r: ClassRelationship, id: string, token: string) => {
  const match = new RegExp(CLASS_RELATIONSHIP_PATTERN.source, `${CLASS_RELATIONSHIP_PATTERN.flags}d`).exec(
    s.slice(r.sourceRange.from, r.sourceRange.to),
  );
  if (!match?.indices) return undefined;
  const edits: { from: number; to: number; text: string }[] = [];
  for (const [group, endpointId] of [
    [1, r.from],
    [5, r.to],
  ] as const) {
    const range = match.indices[group];
    if (endpointId === id && range)
      edits.push({ from: r.sourceRange.from + range[0], to: r.sourceRange.from + range[1], text: token });
  }
  return edits;
};
const point = (s: string) => {
  if (s.length > MAX_SOURCE_LENGTH) throw new RangeError("Class source exceeds the 100,000 character limit");
  const m = /(?:^|\n)\s*@enduml\b/i.exec(s);
  return m ? m.index + (m[0].startsWith("\n") ? 1 : 0) : s.length;
};
const entityLine = (v: ClassEntityInput) =>
  `${classKindKeyword(v.kind)} ${quote(v.label.trim())}${v.alias?.trim() ? ` as ${v.alias.trim()}` : ""}${v.generic?.trim() ? `<${v.generic.trim()}>` : ""}${v.stereotype?.trim() ? ` <<${v.stereotype.trim()}>>` : ""}${v.color?.trim() ? ` ${v.color.startsWith("#") ? v.color : `#${v.color}`}` : ""}${v.members.length ? ` {\n${v.members.map((x) => `  ${drawnAsField(x.trim())}`).join("\n")}\n}` : ""}`;
/** PlantUML draws a member with parentheses as a method, so a field such as `id : VARCHAR(255)` says `{field}`. */
const drawnAsField = (text: string) => (/^[^():{}]+:.*[()]/.test(text) ? `{field} ${text}` : text);
/** The form values of a parsed member. */
export const classMemberInput = (member: ClassMember): ClassMemberInput =>
  member.kind === "raw"
    ? { kind: "raw", text: member.text }
    : {
        kind: member.kind,
        name: member.name ?? "",
        type: member.type ?? "",
        ...(member.kind === "method" ? { parameters: member.parameters ?? "" } : {}),
        ...(member.visibility ? { visibility: member.visibility } : {}),
        ...(member.modifier ? { modifier: member.modifier } : {}),
        ...(member.required ? { required: true } : {}),
        ...(member.bare ? { bare: true } : {}),
        isStatic: member.isStatic,
        isAbstract: member.isAbstract,
      };
export const classMemberText = (value: ClassMemberInput) => {
  if (value.kind === "raw") return value.text?.trim() ?? "";
  const visibility = value.visibility ?? "";
  const name = value.name?.trim() ?? "";
  const type = value.type?.trim();
  const parameters = value.parameters?.trim() ?? "";
  const body = value.kind === "method" && !(value.bare && !parameters) ? `${name}(${parameters})` : name;
  const needsField = value.kind === "field" && /[()]/.test(`${name}${type ?? ""}`);
  const modifier = value.modifier ?? (needsField ? "field" : undefined);
  const modifiers = `${modifier ? `{${modifier}} ` : ""}${value.isStatic ? "{static} " : ""}${value.isAbstract ? "{abstract} " : ""}`;
  return `${modifiers}${value.required ? "* " : ""}${visibility}${body}${type ? `: ${type}` : ""}`;
};
const arrow = (v: ClassRelationshipInput) => {
  if (v.arrow) return v.arrow;
  const color = v.color?.trim();
  const style = [
    color ? (color.startsWith("#") ? color : `#${color}`) : undefined,
    v.lineStyle && v.lineStyle !== "solid" ? v.lineStyle : undefined,
  ].filter(Boolean);
  const mod = style.length ? `[${style.join(",")}]` : "";
  if (v.kind === "inheritance") return `-${mod}-|>`;
  if (v.kind === "implementation") return `.${mod}.|>`;
  if (v.kind === "composition") return `*-${mod}->`;
  if (v.kind === "aggregation") return `o-${mod}->`;
  if (v.kind === "dependency") return `.${mod}.>`;
  return `-${mod}->`;
};
const relationLine = (
  d: ClassDocument,
  v: ClassRelationshipInput,
  from = ref(d, v.from),
  to = ref(d, v.to),
  drawn = arrow(v),
) =>
  `${from}${v.fromMultiplicity ? ` "${v.fromMultiplicity}"` : ""} ${drawn} ${v.toMultiplicity ? `"${v.toMultiplicity}" ` : ""}${to}${v.label?.trim() ? ` : ${v.label.trim()}` : ""}`;
const hashed = (color: string) => (color.startsWith("#") ? color : `#${color}`);
/** A new colour or line style on an authored arrow, whose ends (`||--o{`, `*--`) stay as they are. */
function restyleArrow(authored: string, before: ClassRelationship, v: ClassRelationshipInput) {
  const color = v.color?.trim() ? hashed(v.color.trim()) : undefined;
  const style = v.lineStyle && v.lineStyle !== "solid" ? v.lineStyle : undefined;
  if (color === before.color && style === before.lineStyle) return authored;
  const bracket = /\[[^[\]]*\]/;
  const kept = (authored.match(bracket)?.[0].slice(1, -1).split(",") ?? []).filter(
    (item) => !/^\s*(?:#.*|dashed|dotted|bold)\s*$/.test(item),
  );
  const items = [color, style, ...kept].filter(Boolean);
  const modifier = items.length ? `[${items.join(",")}]` : "";
  return bracket.test(authored)
    ? authored.replace(bracket, () => modifier)
    : authored.replace(/[-.]/, (shaft) => `${shaft}${modifier}`);
}
const replace = (s: string, r: { from: number; to: number; text: string }[]) =>
  r.sort((a, b) => b.from - a.from).reduce((c, x) => c.slice(0, x.from) + x.text + c.slice(x.to), s);
const insert = (s: string, text: string) => {
  const at = point(s);
  return s.slice(0, at) + (at && s[at - 1] !== "\n" ? "\n" : "") + text + "\n" + s.slice(at);
};
export const insertClassEntity = (s: string, v: ClassEntityInput) => insert(s, entityLine(v));
/**
 * Rewrites only the parts of a declaration line that changed, so `extends`, a `+` prefix, a spot stereotype and the
 * body stay as written.
 */
function headerEdits(source: string, e: ClassEntity, v: ClassEntityInput) {
  const header = source.slice(e.openRange.from, e.openRange.to);
  const declaration = matchClassDeclaration(header);
  if (!declaration) return [];
  // The same pattern with positions.
  const match = new RegExp(CLASS_ENTITY_PATTERN.source, "id").exec(header)!;
  const at = match.indices!;
  const edits: { from: number; to: number; text: string }[] = [];
  const edit = (from: number, to: number, text: string) =>
    edits.push({ from: e.openRange.from + from, to: e.openRange.from + to, text });
  if (v.kind !== e.kind) edit(...at[1]!, classKindKeyword(v.kind));
  const swapped = isAliasFirst(match[2]!, match[3]);
  const labelAt = at[swapped ? 3 : 2]!;
  const aliasAt = at[swapped ? 2 : 3];
  const label = v.label.trim();
  const alias = v.alias?.trim() ?? "";
  const nameEnd = (at[3] ?? at[2]!)[1];
  if (alias !== (e.alias ?? "")) edit(at[2]![0], nameEnd, `${quote(label)}${alias ? ` as ${alias}` : ""}`);
  else if (label !== e.label) {
    const bare = !header.slice(...labelAt).startsWith('"') && BARE_CLASS_NAME.test(label) && !aliasAt;
    edit(...labelAt, bare ? label : quote(label));
  }
  let end = nameEnd;
  const generic = v.generic?.trim() ?? "";
  if (at[4]) {
    end = at[4][1] + 1;
    if (generic !== e.generic) {
      if (generic) edit(...at[4], generic);
      else edit(header.lastIndexOf("<", at[4][0]), end, "");
    }
  }
  const [restFrom] = at[5]!;
  const rest = declaration[5]!;
  // Cut after the last `>>`, or every unclosed `<<` scans to the end of the line.
  const closed = rest.slice(0, rest.lastIndexOf(">>") + 2);
  // A found part with the spaces before it. A leading `\s*` in the pattern would take quadratic time.
  const spaced = (found: RegExpExecArray | null) => {
    if (!found) return undefined;
    const index = rest.slice(0, found.index).trimEnd().length;
    return { index, length: found.index + found[0].length - index };
  };
  const spot = spaced(/<<.*?>>/.exec(closed));
  const stereotype = v.stereotype?.trim() ?? "";
  const color = v.color?.trim() ? hashed(v.color.trim()) : "";
  let added = at[4] || !generic ? "" : `<${generic}>`;
  if (stereotype !== (e.stereotype ?? "")) {
    const text = stereotype ? ` <<${stereotype}>>` : "";
    if (spot) edit(restFrom + spot.index, restFrom + spot.index + spot.length, text);
    else added += text;
  }
  if (color !== (e.color ?? "")) {
    const masked = closed.replace(/<<.*?>>/g, (value) => "_".repeat(value.length)) + rest.slice(closed.length);
    const plain = masked.split("{")[0]!;
    // A new colour replaces the old one in place; a removed one takes its spaces with it.
    const written = /#[\w]+/.exec(plain);
    const found = color
      ? written && { index: written.index, length: written[0].length }
      : spaced(/#[^\s{]+/.exec(plain));
    if (found) edit(restFrom + found.index, restFrom + found.index + found.length, color);
    else if (color && spot) edit(restFrom + spot.index + spot.length, restFrom + spot.index + spot.length, ` ${color}`);
    else if (color) added += ` ${color}`;
  }
  if (added) edit(end, end, added);
  return edits;
}
export function updateClassEntity(s: string, d: ClassDocument, e: ClassEntity, v: ClassEntityInput) {
  const sameMembers =
    v.members.length === e.members.length && v.members.every((text, index) => text === e.members[index]!.text);
  const reps = sameMembers ? headerEdits(s, e, v) : [{ ...e.sourceRange, text: entityLine(v) }];
  const next = endpoint(v.alias?.trim() || v.label.trim());
  // Lines that name the entity only change with its name.
  if (v.label.trim() === e.label && (v.alias?.trim() ?? "") === (e.alias ?? "")) return replace(s, reps);
  for (const r of d.relationships) {
    if (r.from !== e.id && r.to !== e.id) continue;
    const edits = endpointEdits(s, r, e.id, next);
    if (edits) reps.push(...edits);
  }
  for (const note of d.notes) {
    if (note.targetId !== e.id || !note.placement) continue;
    const target = /^\s*note\s+\w+\s+of\s+("[^"]+"|(?:(?!::)[^\s:#])+)/i.exec(
      s.slice(note.sourceRange.from, note.sourceRange.to),
    );
    if (!target) continue;
    const to = note.sourceRange.from + target[0].length;
    reps.push({ from: to - target[1]!.length, to, text: next });
  }
  return replace(s, reps);
}
export function deleteClassEntity(s: string, d: ClassDocument, e: ClassEntity) {
  const removed = d.relationships.filter((r) => r.from === e.id || r.to === e.id);
  // `note on link` notes attach to the preceding relationship, so they must go with it.
  const targets = new Set([e.id, ...removed.map((r) => r.id)]);
  const ranges = [
    e.sourceRange,
    ...removed.map((r) => r.sourceRange),
    ...d.notes.filter((n) => n.targetId && targets.has(n.targetId)).map((n) => n.sourceRange),
  ];
  return replace(
    s,
    ranges.map((x) => ({ from: x.from, to: s[x.to] === "\n" ? x.to + 1 : x.to, text: "" })),
  );
}
export function insertClassMember(source: string, entity: ClassEntity, value: ClassMemberInput) {
  const text = classMemberText(value);
  if (!text) return source;
  const authored = source.slice(entity.sourceRange.from, entity.sourceRange.to);
  const closing = authored.lastIndexOf("}");
  if (closing >= 0) {
    const at = entity.sourceRange.from + closing;
    const inline = !authored.slice(0, closing).includes("\n");
    return `${source.slice(0, at)}${inline && entity.members.length ? "; " : inline ? " " : `  `}${text}${inline ? " " : "\n"}${source.slice(at)}`;
  }
  return `${source.slice(0, entity.openRange.to)} {\n  ${text}\n}${source.slice(entity.openRange.to)}`;
}
export function updateClassMember(source: string, member: ClassMember, value: ClassMemberInput) {
  let text = classMemberText(value);
  // An untouched member keeps its authored spacing and modifier order.
  if (text === classMemberText(classMemberInput(member))) return source;
  if (member.required && value.required) {
    if (/\*(?![ \t])/.test(member.text)) text = text.replace("* ", "*");
    if (/[ \t]:[ \t]/.test(member.text) && value.type?.trim())
      text = `${text.slice(0, text.lastIndexOf(`: ${value.type.trim()}`))} : ${value.type.trim()}`;
  }
  return replace(source, [{ ...member.sourceRange, text }]);
}
export function deleteClassMember(source: string, entity: ClassEntity, member: ClassMember) {
  const lineStart = source.lastIndexOf("\n", Math.max(entity.sourceRange.from, member.sourceRange.from - 1)) + 1;
  const lineEnd = source.indexOf("\n", member.sourceRange.to);
  const isOwnLine =
    source.slice(lineStart, member.sourceRange.from).trim() === "" &&
    source.slice(member.sourceRange.to, lineEnd < 0 ? source.length : lineEnd).trim() === "";
  if (isOwnLine) return replace(source, [{ from: lineStart, to: lineEnd < 0 ? source.length : lineEnd + 1, text: "" }]);
  let from = member.sourceRange.from;
  let to = member.sourceRange.to;
  const after = source.slice(to, entity.sourceRange.to).match(/^\s*;/);
  const before = source.slice(entity.sourceRange.from, from).match(/;\s*$/);
  if (after) to += after[0].length;
  else if (before) from -= before[0].length;
  return replace(source, [{ from, to, text: "" }]);
}
export function reorderClassMember(source: string, member: ClassMember, target: ClassMember) {
  if (member.id === target.id) return source;
  const first = member.sourceRange.from < target.sourceRange.from ? member : target;
  const second = first === member ? target : member;
  const firstText = source.slice(first.sourceRange.from, first.sourceRange.to);
  const secondText = source.slice(second.sourceRange.from, second.sourceRange.to);
  return replace(source, [
    { ...first.sourceRange, text: secondText },
    { ...second.sourceRange, text: firstText },
  ]);
}
export const insertClassRelationship = (s: string, d: ClassDocument, v: ClassRelationshipInput) =>
  insert(s, relationLine(d, v));
export function updateClassRelationship(s: string, d: ClassDocument, r: ClassRelationship, v: ClassRelationshipInput) {
  const line = s.slice(r.sourceRange.from, r.sourceRange.to);
  const authored = CLASS_RELATIONSHIP_PATTERN.exec(line);
  // An endpoint that stays is written as before: an undeclared class has a case-folded id.
  const from = v.from === r.from ? authored?.[1] : undefined;
  const to = v.to === r.to ? authored?.[5] : undefined;
  const drawn = v.arrow ?? (v.kind === r.kind ? restyleArrow(r.arrow, r, v) : undefined);
  const next = relationLine(d, v, from, to, drawn ?? arrow(v));
  if (next === relationLine(d, r, authored?.[1], authored?.[5], r.arrow)) return s;
  return replace(s, [{ ...r.sourceRange, text: `${/^\s*/.exec(line)![0]}${next}` }]);
}
export const deleteClassRelationship = (s: string, r: ClassRelationship, d?: ClassDocument) =>
  replace(
    s,
    [r.sourceRange, ...(d?.notes.filter((note) => note.targetId === r.id).map((note) => note.sourceRange) ?? [])].map(
      (range) => ({
        from: range.from,
        to: s[range.to] === "\n" ? range.to + 1 : range.to,
        text: "",
      }),
    ),
  );
export const insertClassPackage = (s: string, d: ClassDocument, v: ClassPackageInput) => {
  const text = `${v.kind} ${quote(v.label)}${v.alias ? ` as ${v.alias}` : ""}${v.color ? ` ${v.color.startsWith("#") ? v.color : `#${v.color}`}` : ""} {\n}`;
  const parent = v.parentId ? d.packages.find((item) => item.id === v.parentId) : undefined;
  if (!parent) return insert(s, text);
  const at = parent.closeRange.from;
  return s.slice(0, at) + text + "\n" + s.slice(at);
};
export const updateClassPackage = (s: string, p: ClassPackage, v: ClassPackageInput) =>
  replace(s, [
    {
      ...p.openRange,
      text: `${v.kind} ${quote(v.label)}${v.alias ? ` as ${v.alias}` : ""}${v.color ? ` ${v.color.startsWith("#") ? v.color : `#${v.color}`}` : ""} {`,
    },
  ]);
export const deleteClassPackage = (s: string, p: ClassPackage) =>
  replace(
    s,
    [p.closeRange, p.openRange].map((x) => ({ from: x.from, to: s[x.to] === "\n" ? x.to + 1 : x.to, text: "" })),
  );
export function moveClassEntityToPackage(s: string, d: ClassDocument, e: ClassEntity, packageId?: string) {
  if (e.packageId === packageId) return s;
  const target = packageId ? d.packages.find((x) => x.id === packageId) : undefined;
  if (packageId && !target) return s;
  const from = e.sourceRange.from,
    to = s[e.sourceRange.to] === "\n" ? e.sourceRange.to + 1 : e.sourceRange.to,
    text = s.slice(e.sourceRange.from, e.sourceRange.to).trim(),
    without = s.slice(0, from) + s.slice(to),
    original = target?.closeRange.from ?? point(s),
    at = original > to ? original - (to - from) : original;
  return without.slice(0, at) + text + "\n" + without.slice(at);
}
export function moveClassPackageToPackage(s: string, d: ClassDocument, item: ClassPackage, parentId?: string) {
  if (item.parentId === parentId || item.id === parentId) return s;
  const target = parentId ? d.packages.find((candidate) => candidate.id === parentId) : undefined;
  if (parentId && !target) return s;
  let ancestor = target;
  while (ancestor) {
    if (ancestor.id === item.id) return s;
    ancestor = ancestor.parentId ? d.packages.find((candidate) => candidate.id === ancestor!.parentId) : undefined;
  }
  const from = item.sourceRange.from,
    to = s[item.sourceRange.to] === "\n" ? item.sourceRange.to + 1 : item.sourceRange.to,
    text = s.slice(from, item.sourceRange.to).trim(),
    without = s.slice(0, from) + s.slice(to),
    original = target?.closeRange.from ?? point(s),
    at = original > to ? original - (to - from) : original;
  return without.slice(0, at) + text + "\n" + without.slice(at);
}
export function reorderClassEntity(s: string, e: ClassEntity, target: ClassEntity, placement: "before" | "after") {
  if (e.id === target.id || e.packageId !== target.packageId) return s;
  const from = e.sourceRange.from,
    to = s[e.sourceRange.to] === "\n" ? e.sourceRange.to + 1 : e.sourceRange.to,
    text = s.slice(from, e.sourceRange.to).trim(),
    targetAt =
      placement === "before"
        ? target.sourceRange.from
        : target.sourceRange.to + (s[target.sourceRange.to] === "\n" ? 1 : 0),
    without = s.slice(0, from) + s.slice(to),
    at = targetAt > to ? targetAt - (to - from) : targetAt;
  return without.slice(0, at) + text + "\n" + without.slice(at);
}
const noteLine = (d: ClassDocument, v: ClassNoteInput) => {
  const color = v.color?.trim();
  if (d.relationships.some((item) => item.id === v.targetId)) {
    const prefix = `note on link${color ? ` ${color.startsWith("#") ? color : `#${color}`}` : ""}`;
    return `${prefix}\n${v.text.trim()}\nend note`;
  }
  const prefix = `note ${v.placement} of ${ref(d, v.targetId)}${color ? ` ${color.startsWith("#") ? color : `#${color}`}` : ""}`;
  return v.text.includes("\n") ? `${prefix}\n${v.text.trim()}\nend note` : `${prefix} : ${v.text.trim()}`;
};
export const insertClassNote = (s: string, d: ClassDocument, v: ClassNoteInput) => {
  const relationship = d.relationships.find((item) => item.id === v.targetId);
  if (!relationship) return insert(s, noteLine(d, v));
  const at = relationship.sourceRange.to;
  return s.slice(0, at) + "\n" + noteLine(d, v) + s.slice(at);
};
export const updateClassNote = (s: string, d: ClassDocument, n: ClassNote, v: ClassNoteInput) => {
  const relationship = d.relationships.find((item) => item.id === v.targetId);
  if (!relationship || n.targetId === v.targetId) return replace(s, [{ ...n.sourceRange, text: noteLine(d, v) }]);
  const from = n.sourceRange.from,
    to = s[n.sourceRange.to] === "\n" ? n.sourceRange.to + 1 : n.sourceRange.to,
    without = s.slice(0, from) + s.slice(to),
    original = relationship.sourceRange.to,
    at = original > to ? original - (to - from) : original;
  return without.slice(0, at) + "\n" + noteLine(d, v) + without.slice(at);
};
export const deleteClassNote = (s: string, n: ClassNote) =>
  replace(s, [
    { from: n.sourceRange.from, to: s[n.sourceRange.to] === "\n" ? n.sourceRange.to + 1 : n.sourceRange.to, text: "" },
  ]);
