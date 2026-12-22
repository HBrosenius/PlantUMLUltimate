import { generics, plantMember, startsLikeStatement } from "./class-members";
import type { MermaidSource } from "./detect";
import { plantText, Report, type MermaidConversion } from "./types";

const NAME = "`[^`]+`|[\\p{L}\\p{N}_]+(?:[-.][\\p{L}\\p{N}_]+)*";
const NAME_AT_START = new RegExp(`^(?:${NAME})`, "u");
const LEFT_END = /^(?:<\||\*|o(?=--|\.\.)|<|\(\))/;
const RIGHT_END = /^(?:\|>|\*|o(?=[\s"`])|>|\(\))/;
const PLAIN_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;

interface MermaidClass {
  name: string;
  label?: string;
  generic?: string;
  annotations: string[];
  /** PlantUML member lines and comments, in order. */
  body: string[];
  comments: string[];
  space?: Namespace;
}

interface Namespace {
  name: string;
  label?: string;
  children: Array<Namespace | MermaidClass>;
  comments: string[];
}

interface Relation {
  type: "relation";
  from: string;
  to: string;
  arrow: string;
  fromCount: string;
  toCount: string;
  label: string;
  /** `to` is a lollipop interface: a circle of its own, not a class. */
  lollipop: boolean;
}

interface Note {
  type: "note";
  target?: string;
  text: string;
}

type Statement = (Relation | Note) & { comments: string[] };

/** Reads a name (`Foo`, `` `Foo bar` ``) from the start of `text`; `rest` is what follows, without leading spaces. */
function takeName(text: string): { name: string; rest: string } | undefined {
  const found = NAME_AT_START.exec(text)?.[0];
  if (!found) return undefined;
  return { name: found.replace(/`/g, "").trim(), rest: text.slice(found.length).trimStart() };
}

/** Reads a `~Generic~` that may hold nested ones; it ends at the last tilde before whatever comes next. */
function takeGeneric(text: string): { generic?: string; rest: string } {
  if (!text.startsWith("~")) return { rest: text };
  const stop = text.search(/[[{:"]|<<|--|\.\./);
  const end = text.lastIndexOf("~", stop < 0 ? text.length : stop);
  if (end <= 1) return { rest: text };
  return { generic: generics(text.slice(1, end)).trim(), rest: text.slice(end + 1).trimStart() };
}

function takeQuoted(text: string): { value: string; rest: string } | undefined {
  if (!text.startsWith('"')) return undefined;
  const end = text.indexOf('"', 1);
  return end < 0 ? undefined : { value: text.slice(1, end), rest: text.slice(end + 1).trimStart() };
}

/** `A "1" <|-- "*" B : label`, spaces optional around the arrow. Undefined when the line is not a relationship. */
function readRelation(text: string): Relation | undefined {
  const from = takeName(text);
  if (!from) return undefined;
  let rest = takeGeneric(from.rest).rest;
  const fromCount = takeQuoted(rest);
  if (fromCount) rest = fromCount.rest;
  const left = LEFT_END.exec(rest)?.[0] ?? "";
  rest = rest.slice(left.length);
  const line = rest.slice(0, 2);
  if (line !== "--" && line !== "..") return undefined;
  rest = rest.slice(2);
  const right = RIGHT_END.exec(rest)?.[0] ?? "";
  rest = rest.slice(right.length).trimStart();
  const toCount = takeQuoted(rest);
  if (toCount) rest = toCount.rest;
  const to = takeName(rest);
  if (!to) return undefined;
  rest = takeGeneric(to.rest).rest;
  if (rest !== "" && !rest.startsWith(":")) return undefined;
  const label = rest.slice(1).trim();
  const relation = { type: "relation" as const, label };
  // PlantUML draws the circle at either end, but only a plain name after the arrow reads safely in every case.
  if (left === "()" && right !== "()")
    return {
      ...relation,
      from: to.name,
      to: from.name,
      arrow: `${({ "|>": "<|", ">": "<" } as Record<string, string>)[right] ?? right}${line}()`,
      fromCount: toCount?.value ?? "",
      toCount: fromCount?.value ?? "",
      lollipop: true,
    };
  if (left === "()") return undefined;
  return {
    ...relation,
    from: from.name,
    to: to.name,
    arrow: `${left}${line}${right}`,
    fromCount: fromCount?.value ?? "",
    toCount: toCount?.value ?? "",
    lollipop: right === "()",
  };
}

export function convertClass(source: MermaidSource): MermaidConversion {
  const report = new Report();
  const classes = new Map<string, MermaidClass>();
  const spaces = new Map<string, Namespace>();
  const root: Namespace = { name: "", children: [], comments: [] };
  const statements: Statement[] = [];
  const openSpaces: string[] = [];
  let openClass: MermaidClass | undefined;
  let openDescription = false;
  let comments: string[] = [];
  let leftToRight = false;
  if (source.frontMatterIgnored.length)
    report.note(`Front matter or directives left out: ${[...new Set(source.frontMatterIgnored)].join(", ")}.`);

  const takeComments = (): string[] => {
    const taken = comments;
    comments = [];
    return taken;
  };
  /** The class called `name`, made at the top level when this is the first mention of it. */
  const classNamed = (name: string): MermaidClass => {
    let found = classes.get(name);
    if (!found) {
      found = { name, annotations: [], body: [], comments: [] };
      classes.set(name, found);
      root.children.push(found);
    }
    return found;
  };
  const moveInto = (item: MermaidClass, space: Namespace) => {
    const old = item.space ?? root;
    if (old === space) return;
    old.children.splice(old.children.indexOf(item), 1);
    space.children.push(item);
    item.space = space;
  };
  /** The namespace with this dotted path; missing parents are made, as Mermaid does. */
  const spaceAt = (path: string): Namespace => {
    const known = spaces.get(path);
    if (known) return known;
    const dot = path.lastIndexOf(".");
    const parent = dot < 0 ? root : spaceAt(path.slice(0, dot));
    const made: Namespace = { name: path.slice(dot + 1), children: [], comments: [] };
    spaces.set(path, made);
    parent.children.push(made);
    return made;
  };
  const addMember = (item: MermaidClass, text: string) => {
    const annotation = /^<<([^<>]+)>>$/.exec(text)?.[1]?.trim();
    if (annotation) item.annotations.push(annotation);
    else item.body.push(plantMember(text));
  };

  /** Everything after `class`: name, generic, label, style, annotation and the start of a body, in any order. */
  const readClass = (text: string, number: number): boolean => {
    const named = takeName(text);
    if (!named) return false;
    let rest = named.rest;
    let label: string | undefined;
    let generic: string | undefined;
    const annotations: string[] = [];
    let body: string | undefined;
    while (rest !== "") {
      const typed = takeGeneric(rest);
      let match: RegExpExecArray | null;
      if (typed.generic) {
        generic = typed.generic;
        rest = typed.rest;
      } else if ((match = /^\[\s*"([^"]*)"\s*\]/.exec(rest)) || (match = /^\[\s*`([^`]*)`\s*\]/.exec(rest))) {
        label = match[1]!;
        rest = rest.slice(match[0].length).trimStart();
      } else if ((match = /^:::\s*[\w-]+/.exec(rest))) {
        report.grouping("styles and colours were left out", number);
        rest = rest.slice(match[0].length).trimStart();
      } else if ((match = /^<<([^<>]+)>>/.exec(rest))) {
        annotations.push(match[1]!.trim());
        rest = rest.slice(match[0].length).trimStart();
      } else if (rest.startsWith("{")) {
        body = rest.slice(1).trim();
        rest = "";
      } else return false;
    }
    const item = classNamed(named.name);
    item.comments.push(...takeComments());
    item.annotations.push(...annotations);
    if (label) item.label = label;
    if (generic) item.generic = generic;
    if (openSpaces.length) moveInto(item, spaceAt(openSpaces.at(-1)!));
    if (body !== undefined) {
      const closed = body.endsWith("}");
      const inside = closed ? body.slice(0, -1).trim() : body;
      if (inside) addMember(item, inside);
      if (!closed) openClass = item;
    }
    return true;
  };

  for (const { number, text: original } of source.lines) {
    if (original === "") continue;
    if (original.length > 2000) {
      report.dropped(number, original, "is longer than 2000 characters and was left out");
      continue;
    }
    if (original.startsWith("%%{")) {
      report.dropped(number, original, "is a Mermaid directive (configuration) and was left out");
      continue;
    }
    if (original.startsWith("%%")) {
      const comment = `' ${original.slice(2).trim()}`;
      if (openClass) openClass.body.push(comment);
      else comments.push(comment);
      continue;
    }
    if (openDescription) {
      if (original.endsWith("}")) openDescription = false;
      continue;
    }
    if (openClass) {
      const closes = original.endsWith("}");
      const member = closes ? original.slice(0, -1).trim() : original;
      if (member) addMember(openClass, member);
      if (closes) openClass = undefined;
      continue;
    }
    const text = original.replace(/;\s*$/, "").trim();
    if (text === "") continue;
    let match: RegExpExecArray | null;
    if (text === "}") {
      if (openSpaces.pop() === undefined)
        report.dropped(number, text, "closes a block that was never opened and was left out");
      continue;
    }
    const relation = readRelation(text);
    if (relation) {
      classNamed(relation.from);
      if (!relation.lollipop) classNamed(relation.to);
      statements.push({ ...relation, comments: takeComments() });
      continue;
    }
    if ((match = /^class\s+(.+)$/.exec(text)) && readClass(match[1]!, number)) continue;
    if ((match = /^namespace\s+(.+?)\s*\{$/.exec(text))) {
      const named = takeName(match[1]!);
      const label = named && /^\[\s*"([^"]*)"\s*\]$/.exec(named.rest)?.[1];
      if (named && (named.rest === "" || label !== undefined)) {
        const path = [...openSpaces.slice(-1), named.name].join(".");
        const space = spaceAt(path);
        if (label) space.label = label;
        space.comments.push(...takeComments());
        openSpaces.push(path);
        continue;
      }
    }
    if ((match = /^<<([^<>]+)>>\s*(.+)$/.exec(text))) {
      const named = takeName(match[2]!);
      if (named && named.rest === "") {
        classNamed(named.name).annotations.push(match[1]!.trim());
        continue;
      }
    }
    if ((match = /^note\s+(?:for\s+(.+?)\s*)?"([^"]*)"$/.exec(text))) {
      const target = match[1] === undefined ? undefined : takeName(match[1]);
      if (match[1] === undefined || target?.rest === "") {
        if (target) classNamed(target.name);
        if (match[2]!.trim())
          statements.push({
            type: "note",
            ...(target ? { target: target.name } : {}),
            text: match[2]!,
            comments: takeComments(),
          });
        continue;
      }
    }
    if ((match = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(text))) {
      const direction = match[1]!.toUpperCase();
      leftToRight = direction === "LR" || direction === "RL";
      if (direction === "RL") report.dropped(number, text, "is drawn left to right; PlantUML has no right to left");
      if (direction === "BT") report.dropped(number, text, "is drawn top to bottom; PlantUML has no bottom to top");
      continue;
    }
    if (/^(?:style|classDef|cssClass)\s/.test(text)) {
      report.grouping("styles and colours were left out", number);
      continue;
    }
    if (/^(?:click|link|callback)\s/.test(text)) {
      report.dropped(number, text, "is a link or click action and was left out");
      continue;
    }
    if (/^(?:accTitle|accDescr)\b/.test(text)) {
      report.dropped(number, text, "is an accessibility description, which PlantUML has no equivalent for");
      openDescription = /^accDescr\s*\{[^}]*$/.test(text);
      continue;
    }
    const owner = takeName(text);
    const after = owner && takeGeneric(owner.rest).rest;
    if (owner && after?.startsWith(":::")) {
      classNamed(owner.name);
      report.grouping("styles and colours were left out", number);
      continue;
    }
    if (owner && after?.startsWith(":") && after.slice(1).trim()) {
      const item = classNamed(owner.name);
      item.comments.push(...takeComments());
      addMember(item, after.slice(1).trim());
      continue;
    }
    report.dropped(number, text, "was not recognised and was left out");
  }
  if (openClass || openSpaces.length)
    report.note("A block was never closed with }; it was closed at the end of the diagram.");

  // PlantUML names: a dot would make a package and a dash an arrow, so such names become an alias with the name shown.
  const used = new Set<string>();
  const allocate = (name: string, prefix: string): string => {
    let alias = name;
    if (!PLAIN_NAME.test(alias)) {
      alias = alias.replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/g, "") || prefix;
      if (/^\p{N}/u.test(alias)) alias = `${prefix}_${alias}`;
    }
    const base = alias;
    for (let n = 2; used.has(alias.toLowerCase()); n++) alias = `${base}_${n}`;
    used.add(alias.toLowerCase());
    return alias;
  };
  const aliases = new Map([...classes.keys()].map((name) => [name, allocate(name, "C")]));
  /** A class as a relationship end or note target. */
  const end = (name: string): string => {
    const alias = aliases.get(name)!;
    return startsLikeStatement(alias) || /^(?:title|caption|header|footer|hide|show)/i.test(alias)
      ? `"${alias}"`
      : alias;
  };

  const out: string[] = [];
  const writeClass = (item: MermaidClass, indent: string) => {
    let keyword = "class";
    const stereotypes: string[] = [];
    for (const annotation of new Set(item.annotations)) {
      const kind = annotation.toLowerCase();
      if (keyword === "class" && kind === "interface") keyword = "interface";
      else if (keyword === "class" && kind === "abstract") keyword = "abstract class";
      else if (keyword === "class" && (kind === "enumeration" || kind === "enum")) keyword = "enum";
      else stereotypes.push(`<<${annotation}>>`);
    }
    const alias = aliases.get(item.name)!;
    const shown = plantText(item.label ?? item.name) || alias;
    const head = [
      `${keyword} ${shown === alias ? alias : `"${shown}" as ${alias}`}${item.generic ? `<${item.generic}>` : ""}`,
      ...stereotypes,
    ].join(" ");
    out.push(...item.comments.map((line) => indent + line));
    if (item.body.length === 0) out.push(indent + head);
    else out.push(`${indent}${head} {`, ...item.body.map((line) => `${indent}  ${line}`), `${indent}}`);
  };
  const writeSpace = (space: Namespace, indent: string) => {
    for (const child of space.children) {
      if (!("children" in child)) {
        writeClass(child, indent);
        continue;
      }
      const alias = allocate(child.name, "NS");
      const shown = plantText(child.label ?? child.name) || alias;
      out.push(...child.comments.map((line) => indent + line));
      out.push(`${indent}package ${shown === alias ? alias : `"${shown}" as ${alias}`} {`);
      writeSpace(child, `${indent}  `);
      out.push(`${indent}}`);
    }
  };
  writeSpace(root, "");
  let floating = 0;
  for (const statement of statements) {
    out.push(...statement.comments);
    if (statement.type === "note") {
      const text = plantText(statement.text);
      if (statement.target === undefined) out.push(`note "${text}" as ${allocate(`Note${++floating}`, "N")}`);
      else out.push(`note right of ${end(statement.target)} : ${text}`);
      continue;
    }
    const count = (text: string) => (text.trim() ? `"${plantText(text)}" ` : "");
    let target: string;
    if (statement.lollipop) {
      // The circle's label is its name, and PlantUML takes only a plain one there.
      target = statement.to.replace(/[^\p{L}\p{N}_]+/gu, "_");
      if (target !== statement.to) report.note(`The lollipop interface "${statement.to}" is written as ${target}.`);
    } else target = end(statement.to);
    const label = statement.label ? ` : ${plantText(statement.label)}` : "";
    out.push(
      `${end(statement.from)} ${count(statement.fromCount)}${statement.arrow} ${count(statement.toCount)}${target}${label}`,
    );
  }
  out.push(...comments);
  const lines = ["@startuml"];
  if (source.frontMatterTitle) lines.push(`title ${plantText(source.frontMatterTitle)}`);
  if (leftToRight) lines.push("left to right direction");
  lines.push(...out, "@enduml");
  return { kind: "class", source: `${lines.join("\n")}\n`, dropped: report.list() };
}
