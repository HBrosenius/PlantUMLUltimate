import type { MermaidSource } from "./detect";
import { ID, splitStatements } from "./state-statements";
import { plantText, Report, type MermaidConversion } from "./types";

const REF_AT_START = new RegExp(`^(?:\\[\\*\\]|${ID})`, "u");
const STYLE_AT_START = /^:::\s*[\w-]+/;
const PLAIN_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
/** The app reads crow's-foot marks anywhere in a line as an entity relationship diagram. */
const CROWS_FOOT = /(?:\|\||\|o|o\||\}o|\}\|)[ \t]*[-.]{2}|[-.]{2}[ \t]*(?:\|\||o\||\|o|o\{|\|\{)/;
const MAX_DEPTH = 100;
const STYLES = "styles and colours were left out";

/**
 * Words that PlantUML, the app's State parser or its kind detection read as the start of another statement. A state
 * with such a name gets an alias (`S_note`), and a note line that starts with one is not written as a block line.
 */
const LINE_WORDS = new Set(
  [
    "note rnote hnote state title end hide show remove restore scale legend header footer caption skinparam sprite",
    "start stop detach kill if elseif else endif switch case endswitch fork split repeat while endwhile join choice",
    "class interface enum annotation abstract component usecase database queue cloud node artifact file folder",
    "package namespace frame together rectangle left right top bottom direction page newpage set mainframe as of",
    "clock robust concise binary analog archimate nwdiag network entity object map json yaml",
  ]
    .join(" ")
    .split(" "),
);

function startsLikeStatement(text: string): boolean {
  const word = /^[A-Za-z]+/.exec(text)?.[0];
  return word !== undefined && LINE_WORDS.has(word.toLowerCase()) && !/^\w/.test(text.slice(word.length));
}

type Kind = "choice" | "fork" | "join";

interface Note {
  side: "left" | "right";
  lines: string[];
  comments: string[];
}

interface State {
  id: string;
  /** The label and then the further descriptions, in source order. */
  texts: string[];
  kind?: Kind;
  parent: State | undefined;
  region: number;
  /** How firmly `parent` and `region` are known: see the `Placed` values. */
  placed: number;
  composite: boolean;
  /** Number of `--` separators in the block. */
  separators: number;
  comments: string[];
  notes: Note[];
  /** Comments left over at the end of each region of the block. */
  tails: string[][];
  line: number;
}

/** A state lives where it is declared; failing that, in the first composite that mentions it. */
const Placed = { mention: 1, description: 2, declaration: 3, block: 4 } as const;

interface Scope {
  node: State;
  region: number;
}

interface Transition {
  from: State | undefined;
  to: State | undefined;
  label: string;
  scope: Scope | undefined;
  comments: string[];
  line: number;
  text: string;
}

interface Ref {
  /** `[*]` or a state id. */
  name: string;
  styled: boolean;
  rest: string;
}

/** Reads `[*]` or a state id, with any `:::style`, from the start of `text`. */
function takeRef(text: string): Ref | undefined {
  const name = REF_AT_START.exec(text)?.[0];
  if (name === undefined) return undefined;
  let rest = text.slice(name.length).trimStart();
  const style = STYLE_AT_START.exec(rest)?.[0];
  if (style) rest = rest.slice(style.length).trimStart();
  return { name, styled: style !== undefined, rest };
}

function readTransition(text: string): { from: Ref; to: Ref; label: string } | undefined {
  const from = takeRef(text);
  if (!from?.rest.startsWith("-->")) return undefined;
  const to = takeRef(from.rest.slice(3).trimStart());
  if (!to || (to.rest !== "" && !to.rest.startsWith(":"))) return undefined;
  return { from, to, label: to.rest.slice(1).trim() };
}

/** Splits `statement %% comment`; `%%` inside quotes is part of the text. */
function splitComment(line: string): { text: string; comment?: string } {
  let quoted = false;
  for (let at = 0; at < line.length; at++) {
    if (line[at] === '"') quoted = !quoted;
    else if (!quoted && line.startsWith("%%", at) && /\s/.test(line[at - 1] ?? ""))
      return { text: line.slice(0, at).trimEnd(), comment: line.slice(at + 2).trim() };
  }
  return { text: line };
}

/** Text safe in a label, description or comment. */
function safeText(text: string): string {
  const out = plantText(text);
  if (!CROWS_FOOT.test(out)) return out;
  return out.replace(/[|{}]/g, (mark) => `<U+00${mark.charCodeAt(0).toString(16).toUpperCase()}>`);
}

export function convertState(source: MermaidSource): MermaidConversion {
  const report = new Report();
  const states = new Map<string, State>();
  const transitions: Transition[] = [];
  const scopes: Scope[] = [];
  const rootTail: string[] = [];
  let comments: string[] = [];
  let openNote: { note: Note; target: State } | undefined;
  let openDescription = false;
  let skippedBlocks = 0;
  let strayLine = 0;
  let leftToRight = false;
  let hideEmpty = false;
  if (source.frontMatterIgnored.length)
    report.note(`Front matter or directives left out: ${[...new Set(source.frontMatterIgnored)].join(", ")}.`);

  const takeComments = (): string[] => {
    const taken = comments;
    comments = [];
    return taken;
  };
  const isInside = (node: State | undefined, ancestor: State): boolean => {
    for (let at = node; at; at = at.parent) if (at === ancestor) return true;
    return false;
  };
  /** The state called `id`, made on first mention, moved into the current scope when `placed` beats what is known. */
  const stateNamed = (id: string, placed: number, line: number): State => {
    let node = states.get(id);
    if (!node) {
      node = {
        id,
        texts: [],
        parent: undefined,
        region: 0,
        placed: 0,
        composite: false,
        separators: 0,
        comments: [],
        notes: [],
        tails: [],
        line,
      };
      states.set(id, node);
    }
    const scope = scopes.at(-1);
    // A mention at the top level says nothing about where a state belongs.
    if (placed > node.placed && (scope || placed > Placed.mention) && !(scope && isInside(scope.node, node))) {
      node.parent = scope?.node;
      node.region = scope?.region ?? 0;
      node.placed = placed;
    }
    return node;
  };
  const addText = (node: State, text: string) => {
    if (text.trim()) node.texts.push(text.trim());
  };
  const closeNote = () => {
    if (!openNote) return;
    const { note, target } = openNote;
    while (note.lines[0] === "") note.lines.shift();
    while (note.lines.at(-1) === "") note.lines.pop();
    if (note.lines.length) target.notes.push(note);
    openNote = undefined;
  };
  const tail = (): string[] => {
    const scope = scopes.at(-1);
    return scope ? (scope.node.tails[scope.region] ??= []) : rootTail;
  };

  /** Everything after `state`. */
  const readDeclaration = (text: string, number: number): boolean => {
    let label: string | undefined;
    let rest = text;
    if (rest.startsWith('"')) {
      const end = rest.indexOf('"', 1);
      const as = end < 0 ? null : /^\s*as\s+/.exec(rest.slice(end + 1));
      if (!as) return false;
      label = rest.slice(1, end);
      rest = rest.slice(end + 1 + as[0].length);
    }
    const ref = takeRef(rest);
    if (!ref || ref.name === "[*]") return false;
    rest = ref.rest;
    let styled = ref.styled;
    let kind: Kind | undefined;
    let description: string | undefined;
    let body: string | undefined;
    const otherStereotypes: string[] = [];
    while (rest !== "") {
      let match: RegExpExecArray | null;
      if ((match = STYLE_AT_START.exec(rest))) styled = true;
      else if ((match = /^<<([^<>]*)>>/.exec(rest)) || (match = /^\[\[([^[\]]*)\]\]/.exec(rest))) {
        const word = match[1]!.trim().toLowerCase();
        if (word === "choice" || word === "fork" || word === "join") kind = word;
        else otherStereotypes.push(match[0]);
      } else if (rest.startsWith("{")) {
        body = rest.slice(1).trim();
        if (body !== "" && body !== "}") return false;
        break;
      } else if (rest.startsWith(":")) {
        description = rest.slice(1);
        break;
      } else return false;
      rest = rest.slice(match[0].length).trimStart();
    }
    const node = stateNamed(ref.name, body === undefined ? Placed.declaration : Placed.block, number);
    node.comments.push(...takeComments());
    if (label !== undefined && label.trim() !== node.texts[0]) addText(node, label);
    if (description !== undefined) addText(node, description);
    if (kind) {
      node.kind = kind;
      node.line = number;
    }
    if (styled) report.grouping(STYLES, number);
    for (const stereotype of otherStereotypes)
      report.dropped(number, stereotype, "is not a state type Mermaid defines and was left out");
    if (body === undefined) return true;
    if (scopes.length >= MAX_DEPTH) {
      report.dropped(
        number,
        text,
        `is nested more than ${MAX_DEPTH} deep; its contents were kept in the block around it`,
      );
      if (body === "") skippedBlocks++;
      return true;
    }
    node.composite = true;
    if (body === "") scopes.push({ node, region: 0 });
    return true;
  };

  for (const { number, text: original } of source.lines) {
    if (original.length > 2000) {
      report.dropped(number, original, "is longer than 2000 characters and was left out");
      continue;
    }
    if (original.startsWith("%%{")) {
      report.dropped(number, original, "is a Mermaid directive (configuration) and was left out");
      continue;
    }
    if (original.startsWith("%%")) {
      comments.push(`' ${safeText(original.slice(2))}`);
      continue;
    }
    if (openNote) {
      if (/^end\s*note$/i.test(original)) closeNote();
      else openNote.note.lines.push(original);
      continue;
    }
    if (openDescription) {
      if (original.endsWith("}")) openDescription = false;
      continue;
    }
    const split = splitComment(original);
    if (split.comment !== undefined) comments.push(`' ${safeText(split.comment)}`);
    const statements = splitStatements(split.text, scopes.length + skippedBlocks);
    for (const [index, statement] of statements.entries()) {
      const text = statement.replace(/;\s*$/, "").trim();
      if (text === "") continue;
      let match: RegExpExecArray | null;

      if (text === "}") {
        if (skippedBlocks) skippedBlocks--;
        else if (scopes.length) {
          tail().push(...takeComments());
          scopes.pop();
        } else if (strayLine !== number) {
          // Once for each line, however many braces it has.
          strayLine = number;
          report.dropped(number, text, "closes a block that was never opened and was left out");
        }
        continue;
      }
      if (text === "--") {
        const scope = scopes.at(-1);
        if (!scope) {
          report.dropped(number, text, "separates concurrency regions outside a composite state and was left out");
          continue;
        }
        tail().push(...takeComments());
        scope.region++;
        scope.node.separators = Math.max(scope.node.separators, scope.region);
        continue;
      }
      const transition = readTransition(text);
      if (transition) {
        const { from, to, label } = transition;
        if (from.name === "[*]" && to.name === "[*]") {
          report.dropped(number, text, "joins a start to an end without a state and was left out");
          continue;
        }
        if (from.styled || to.styled) report.grouping(STYLES, number);
        const end = (ref: Ref) => (ref.name === "[*]" ? undefined : stateNamed(ref.name, Placed.mention, number));
        const scope = scopes.at(-1);
        transitions.push({
          from: end(from),
          to: end(to),
          label,
          scope: scope && { ...scope },
          comments: takeComments(),
          line: number,
          text,
        });
        continue;
      }
      if ((match = /^state\s+(?=\S)/.exec(text)) && readDeclaration(text.slice(match[0].length), number)) continue;
      if ((match = /^note\s+(left|right)\s+of\s+(?=\S)/i.exec(text))) {
        const ref = takeRef(text.slice(match[0].length));
        if (ref && ref.name !== "[*]" && (ref.rest === "" || ref.rest.startsWith(":"))) {
          if (ref.styled) report.grouping(STYLES, number);
          const target = stateNamed(ref.name, Placed.mention, number);
          const note: Note = { side: match[1]!.toLowerCase() as Note["side"], lines: [], comments: takeComments() };
          if (ref.rest === "") {
            // Its text would be the lines below, so it cannot be followed by anything on this one.
            if (index === statements.length - 1) openNote = { note, target };
            else report.dropped(number, text, "is a note with no text on its line and was left out");
          } else if (ref.rest.slice(1).trim()) {
            note.lines.push(ref.rest.slice(1).trim());
            target.notes.push(note);
          }
          continue;
        }
      }
      if ((match = /^direction\s+(TB|TD|BT|LR|RL)$/i.exec(text))) {
        const direction = match[1]!.toUpperCase();
        if (scopes.length) {
          report.dropped(number, text, "sets the direction inside a composite state, which PlantUML cannot do");
          continue;
        }
        leftToRight = direction === "LR" || direction === "RL";
        if (direction === "RL") report.dropped(number, text, "is drawn left to right; PlantUML has no right to left");
        if (direction === "BT") report.dropped(number, text, "is drawn top to bottom; PlantUML has no bottom to top");
        continue;
      }
      if (/^hide\s+empty\s+description$/i.test(text)) {
        hideEmpty = true;
        continue;
      }
      if (/^(?:classDef|class|style)\s+[^\s:]/.test(text)) {
        report.grouping(STYLES, number);
        continue;
      }
      if (/^(?:click|link)\s+[^\s:]/.test(text)) {
        report.dropped(number, text, "is a link or click action and was left out");
        continue;
      }
      if (/^(?:accTitle|accDescr)\s*(?:[:{]|$)/.test(text)) {
        report.dropped(number, text, "is an accessibility description, which PlantUML has no equivalent for");
        openDescription = /^accDescr\s*\{[^}]*$/.test(text);
        continue;
      }
      const ref = takeRef(text);
      if (ref && ref.name !== "[*]" && (ref.rest === "" || ref.rest.startsWith(":"))) {
        // A lone `scale` is a state; `scale 2 width` is not recognised and falls through to the report.
        const node = stateNamed(ref.name, ref.rest === "" ? Placed.declaration : Placed.description, number);
        node.comments.push(...takeComments());
        addText(node, ref.rest.slice(1));
        if (ref.styled) report.grouping(STYLES, number);
        continue;
      }
      report.dropped(number, text, "was not recognised and was left out");
    }
  }
  if (openNote) {
    report.note("A note was never closed with end note; it was closed at the end of the diagram.");
    closeNote();
  }
  if (scopes.length) report.note("A block was never closed with }; it was closed at the end of the diagram.");

  // PlantUML reads a dot as nesting and a dash as part of an arrow. Plain names are taken first, so no alias steals one.
  const aliases = new Map<State, string>();
  const used = new Set<string>();
  const isPlain = (id: string) => PLAIN_NAME.test(id) && !startsLikeStatement(id);
  const allocate = (node: State) => {
    let alias = node.id;
    if (!PLAIN_NAME.test(alias)) {
      alias = alias.replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/g, "") || "S";
      if (/^\p{N}/u.test(alias)) alias = `S_${alias}`;
    }
    if (startsLikeStatement(alias)) alias = `S_${alias}`;
    const base = alias;
    for (let n = 2; used.has(alias.toLowerCase()); n++) alias = `${base}_${n}`;
    used.add(alias.toLowerCase());
    aliases.set(node, alias);
  };
  for (const node of states.values()) if (isPlain(node.id)) allocate(node);
  for (const node of states.values()) if (!isPlain(node.id)) allocate(node);

  // Where each line is written. A container is a composite and one of its regions; "" is the top level.
  const keys = new Map<State | undefined, number>([[undefined, 0]]);
  for (const node of states.values()) keys.set(node, keys.size);
  const container = (parent: State | undefined, region: number) => (parent ? `${keys.get(parent)!}:${region}` : "");
  const inLaterRegion = (parent: State | undefined, region: number): boolean => {
    for (; parent; region = parent.region, parent = parent.parent) if (region > 0) return true;
    return false;
  };
  const written = new Map<string, Transition[]>();
  for (const transition of transitions) {
    const scope = transition.scope;
    const here = { parent: scope?.node, region: scope?.region ?? 0 };
    // `[*]` belongs to the block and region it is written in.
    const ends = [transition.from, transition.to].map((end) =>
      end ? { parent: end.parent, region: end.region } : here,
    );
    const [from, to] = ends as [typeof here, typeof here];
    let at: string;
    if (ends.some((end) => inLaterRegion(end.parent, end.region))) {
      // PlantUML links a state in a later region only to its neighbours, and only from inside that region.
      at = container(from.parent, from.region);
      if (at !== container(to.parent, to.region)) {
        report.dropped(
          transition.line,
          transition.text,
          "links a concurrency region with something outside it, which PlantUML cannot draw, and was left out",
        );
        comments.push(...transition.comments);
        continue;
      }
    } else {
      // A block may only hold its own states, or PlantUML would pull the others into it; a later region holds only
      // lines between its own states.
      const owned =
        !scope ||
        (!inLaterRegion(here.parent, here.region) &&
          [transition.from, transition.to].every((end) => !end || isInside(end.parent, scope.node)));
      const pinned = !transition.from || !transition.to;
      at = owned || pinned ? container(here.parent, here.region) : "";
    }
    const list = written.get(at);
    if (list) list.push(transition);
    else written.set(at, [transition]);
  }

  const children = new Map<string, State[]>();
  for (const node of states.values()) {
    const at = container(node.parent, node.region);
    const list = children.get(at);
    if (list) list.push(node);
    else children.set(at, [node]);
  }

  const out: string[] = [];
  const writeNote = (note: Note, alias: string, indent: string) => {
    const lines = note.lines.map(safeText);
    const head = `note ${note.side} of ${alias}`;
    out.push(...note.comments.map((line) => indent + line));
    // A block line that looks like a statement, a macro or a preprocessor line would be read as one.
    const plain = lines.every(
      (line) =>
        line === "" ||
        (/^[\p{L}\p{N}]/u.test(line) && !startsLikeStatement(line) && !/^[\p{L}\p{N}_]+\s*\(/u.test(line)),
    );
    if (lines.length > 1 && plain)
      out.push(indent + head, ...lines.map((line) => (line ? `${indent}  ${line}` : "")), `${indent}end note`);
    else out.push(`${indent}${head} : ${lines.join("\\n")}`);
  };
  const writeState = (node: State, indent: string) => {
    const alias = aliases.get(node)!;
    const [first, ...more] = node.texts;
    const shown = safeText(first ?? node.id) || alias;
    let head = shown === alias ? `state ${alias}` : `state "${shown}" as ${alias}`;
    if (node.kind && node.composite)
      report.dropped(node.line, node.id, `has a block, so it was not made a ${node.kind}`);
    else if (node.kind) {
      head += ` <<${node.kind}>>`;
      if (node.texts.length)
        report.dropped(node.line, node.id, `is a ${node.kind}; PlantUML keeps its text but does not draw it`);
    }
    out.push(...node.comments.map((line) => indent + line));
    if (node.composite) {
      out.push(`${indent}${head} {`);
      for (let region = 0; region <= node.separators; region++) {
        if (region > 0) out.push(`${indent}  --`);
        writeBlock(node, region, `${indent}  `);
      }
      out.push(`${indent}}`);
    } else out.push(indent + head);
    out.push(...more.map((text) => `${indent}${alias} : ${safeText(text)}`));
    for (const note of node.notes) writeNote(note, alias, indent);
  };
  const writeBlock = (parent: State | undefined, region: number, indent: string) => {
    const at = container(parent, region);
    for (const node of children.get(at) ?? []) writeState(node, indent);
    for (const transition of written.get(at) ?? []) {
      const name = (end: State | undefined) => (end ? aliases.get(end)! : "[*]");
      const label = transition.label ? ` : ${safeText(transition.label)}` : "";
      out.push(...transition.comments.map((line) => indent + line));
      out.push(`${indent}${name(transition.from)} --> ${name(transition.to)}${label}`);
    }
    out.push(...(parent?.tails[region] ?? []).map((line) => indent + line));
  };
  writeBlock(undefined, 0, "");
  out.push(...rootTail, ...comments);

  const lines = ["@startuml"];
  if (source.frontMatterTitle) lines.push(`title ${safeText(source.frontMatterTitle)}`);
  if (leftToRight) lines.push("left to right direction");
  if (hideEmpty) lines.push("hide empty description");
  lines.push(...out, "@enduml");
  return { kind: "state", source: `${lines.join("\n")}\n`, dropped: report.list() };
}
