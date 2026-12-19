import type { MermaidSource } from "./detect";
import { plantText, Report, type MermaidConversion } from "./types";

const SIMPLE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Words that mean something to PlantUML at the start of a line, so they cannot stand alone as a participant name. */
const RESERVED = new Set(
  [
    "participant actor boundary control entity database collections queue note hnote rnote end alt else opt loop par",
    "break critical group box title legend header footer autonumber activate deactivate destroy create return ref",
    "skinparam hide show newpage left right over across as is",
  ]
    .join(" ")
    .split(" "),
);
const TYPE_KEYWORDS = new Set(["boundary", "control", "entity", "database", "collections", "queue"]);

/** Mermaid arrow → PlantUML arrow. `headless` arrows have no head in Mermaid; PlantUML always draws one. */
const ARROWS: Record<string, { plant: string; headless?: true; reverse?: true }> = {
  "->>": { plant: "->" },
  "-->>": { plant: "-->" },
  "->": { plant: "->", headless: true },
  "-->": { plant: "-->", headless: true },
  "-x": { plant: "->x" },
  "--x": { plant: "-->x" },
  "-)": { plant: "->>" },
  "--)": { plant: "-->>" },
  "<<->>": { plant: "<->" },
  "<<-->>": { plant: "<-->" },
  "-|\\": { plant: "-\\" },
  "-|/": { plant: "-/" },
  "--|\\": { plant: "--\\" },
  "--|/": { plant: "--/" },
};

const MESSAGE = /^(.+?)\s*(<<-->>|<<->>|--?>>|--?>|--?x|--?\)|--?\|[\\/])\s*([+-]?)\s*([^:]+?)\s*:\s*(.*)$/;
const COLOUR_WORD = /^(?:rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-fA-F]{3,8}|transparent)(?:\s+|$)/;

export function convertSequence(source: MermaidSource): MermaidConversion {
  const report = new Report();
  const out: string[] = [];
  const aliasOf = new Map<string, string>();
  const used = new Set<string>();
  const stack: Array<"fragment" | "box" | "rect"> = [];
  let title = source.frontMatterTitle;
  if (source.frontMatterIgnored.length)
    report.note(`Front matter or directives left out: ${[...new Set(source.frontMatterIgnored)].join(", ")}.`);

  const allocate = (id: string): string => {
    let alias = id;
    if (!SIMPLE_ID.test(alias) || RESERVED.has(alias.toLowerCase()))
      alias = `P_${id.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "x"}`;
    const base = alias;
    for (let n = 2; used.has(alias.toLowerCase()); n++) alias = `${base}_${n}`;
    used.add(alias.toLowerCase());
    aliasOf.set(id, alias);
    return alias;
  };

  /** The PlantUML name for a Mermaid id; an id PlantUML cannot use bare is declared where it first appears. */
  const reference = (id: string): string => {
    const known = aliasOf.get(id);
    if (known) return known;
    const alias = allocate(id);
    if (alias !== id) out.push(`participant ${alias} as "${plantText(id)}"`);
    return alias;
  };

  const declare = (keyword: string, id: string, label: string | undefined, number: number, text: string) => {
    if (aliasOf.has(id)) {
      report.dropped(number, text, "declares a participant that already exists, so it was left out");
      return;
    }
    const alias = allocate(id);
    const shown = label ? plantText(label) : alias === id ? undefined : plantText(id);
    out.push(shown ? `${keyword} ${alias} as "${shown}"` : `${keyword} ${alias}`);
  };

  for (const { number, text: original } of source.lines) {
    const text = original.replace(/;\s*$/, "").trim();
    if (text === "") continue;
    if (text.length > 2000) {
      report.dropped(number, text, "is longer than 2000 characters and was left out");
      continue;
    }
    if (text.startsWith("%%{")) {
      report.dropped(number, text, "is a Mermaid directive (configuration) and was left out");
      continue;
    }
    if (text.startsWith("%%")) {
      out.push(`' ${text.slice(2).trim()}`);
      continue;
    }
    let match: RegExpExecArray | null;
    if ((match = /^title\s*:?\s+(.+)$/i.exec(text))) {
      if (title && title !== match[1]!.trim()) report.note(`Line ${number}: a second title replaced "${title}".`);
      title = match[1]!.trim();
      continue;
    }
    if ((match = /^autonumber(?:\s+(.*))?$/i.exec(text))) {
      const args = (match[1] ?? "").trim();
      if (/^off$/i.test(args)) out.push("autonumber stop");
      else if (/^\d+(?:\s+\d+)?$/.test(args)) out.push(`autonumber ${args}`);
      else {
        out.push("autonumber");
        if (args !== "")
          report.dropped(number, text, "has autonumber options that were not recognised; plain autonumber is used");
      }
      continue;
    }
    if ((match = /^(?:create\s+)?(participant|actor)\s+(.+)$/i.exec(text))) {
      const isCreate = /^create\b/i.test(text);
      let rest = match[2]!;
      let keyword = match[1]!.toLowerCase();
      const config = /@\{([^}]*)\}/.exec(rest);
      if (config) {
        rest = rest.replace(config[0], " ").trim();
        const type = /"?type"?\s*:\s*"?(\w+)"?/i.exec(config[1]!)?.[1]?.toLowerCase();
        if (type && TYPE_KEYWORDS.has(type)) keyword = type;
        else if (type && type !== "participant" && type !== "actor")
          report.dropped(
            number,
            text,
            `uses the participant type "${type}", which PlantUML does not have; it is a plain participant`,
          );
      }
      const alias = /^(.+?)\s+as\s+(.+)$/i.exec(rest);
      const id = (alias ? alias[1]! : rest).trim();
      const label = alias ? alias[2]!.trim() : undefined;
      declare(keyword, id, label, number, text);
      if (isCreate)
        report.grouping(
          "participants made with create appear from the start of the diagram, not at that point",
          number,
        );
      continue;
    }
    if ((match = /^destroy\s+(.+)$/i.exec(text))) {
      out.push(`destroy ${reference(match[1]!.trim())}`);
      continue;
    }
    if ((match = /^box\b\s*(.*)$/i.exec(text))) {
      let rest = match[1]!;
      const colour = COLOUR_WORD.exec(rest);
      if (colour) {
        rest = rest.slice(colour[0].length);
        report.grouping("a box colour was left out", number);
      }
      stack.push("box");
      out.push(rest.trim() ? `box "${plantText(rest)}"` : "box");
      continue;
    }
    if ((match = /^(activate|deactivate)\s+(.+)$/i.exec(text))) {
      out.push(`${match[1]!.toLowerCase()} ${reference(match[2]!.trim())}`);
      continue;
    }
    if ((match = /^note\s+(left of|right of|over)\s+([^:]+?)\s*:\s*(.*)$/i.exec(text))) {
      const place = match[1]!.toLowerCase();
      const targets = match[2]!
        .split(",")
        .map((id) => reference(id.trim()))
        .join(", ");
      out.push(`note ${place} ${targets} : ${plantText(match[3]!)}`);
      continue;
    }
    if ((match = /^(loop|alt|opt|par|critical|break|rect)\b\s*(.*)$/i.exec(text))) {
      const keyword = match[1]!.toLowerCase();
      if (keyword === "rect") {
        stack.push("rect");
        report.dropped(number, text, "is a coloured background block; its contents were kept without the background");
        continue;
      }
      stack.push("fragment");
      out.push(`${keyword}${match[2] ? ` ${plantText(match[2])}` : ""}`);
      continue;
    }
    if ((match = /^(else|and|option)\b\s*(.*)$/i.exec(text)) && stack.at(-1) === "fragment") {
      out.push(`else${match[2] ? ` ${plantText(match[2])}` : ""}`);
      continue;
    }
    if (/^end$/i.test(text)) {
      const closed = stack.pop();
      if (closed === "fragment") out.push("end");
      else if (closed === "box") out.push("end box");
      else if (!closed) report.dropped(number, text, "closes a block that was never opened and was left out");
      continue;
    }
    if (/^(?:accTitle|accDescr)\b/i.test(text)) {
      report.dropped(number, text, "is an accessibility description, which PlantUML has no equivalent for");
      continue;
    }
    if (/^(?:links?|properties|details|click)\b/i.test(text)) {
      report.dropped(number, text, "is a link or popup menu, which PlantUML sequence diagrams do not have");
      continue;
    }
    if ((match = MESSAGE.exec(text))) {
      const arrow = ARROWS[match[2]!];
      if (!arrow) {
        report.dropped(number, text, `uses the arrow ${match[2]!}, which was not recognised`);
        continue;
      }
      if (arrow.headless)
        report.grouping("Mermaid arrows without an arrowhead (-> and -->) are drawn with an arrowhead", number);
      const from = reference(match[1]!.trim());
      const to = reference(match[4]!.trim());
      const message = plantText(match[5]!);
      out.push(`${from} ${arrow.plant} ${to}${message ? ` : ${message}` : ""}`);
      if (match[3] === "+") out.push(`activate ${to}`);
      else if (match[3] === "-") out.push(`deactivate ${from}`);
      continue;
    }
    report.dropped(number, text, "was not recognised and was left out");
  }
  for (let open = stack.length - 1; open >= 0; open--) {
    const closed = stack[open];
    if (closed === "fragment") out.push("end");
    else if (closed === "box") out.push("end box");
    report.note("A block was never closed with end; it was closed at the end of the diagram.");
  }
  const lines = ["@startuml"];
  if (title) lines.push(`title ${plantText(title)}`);
  lines.push(...out, "@enduml");
  return { kind: "sequence", source: `${lines.join("\n")}\n`, dropped: report.list() };
}
