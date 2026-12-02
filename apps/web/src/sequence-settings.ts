export interface SequenceSettings {
  title: string;
  header: string;
  footer: string;
  autoactivate: boolean;
  hideFootbox: boolean;
  hideUnlinked: boolean;
  autonumber: boolean;
  autonumberStart: string;
  autonumberIncrement: string;
  autonumberFormat: string;
  teoz: boolean;
  messageAlignment: "" | "left" | "center" | "right";
  responseBelowArrow: boolean;
  maxMessageSize: string;
  participantPadding: string;
  boxPadding: string;
  arrowColor: string;
  participantBackgroundColor: string;
  participantBorderColor: string;
  lifelineColor: string;
  noteBackgroundColor: string;
  noteBorderColor: string;
  groupBorderColor: string;
}

export function parseSequenceSettings(source: string): SequenceSettings {
  const value: SequenceSettings = {
    title: "",
    header: "",
    footer: "",
    autoactivate: false,
    hideFootbox: false,
    hideUnlinked: false,
    autonumber: false,
    autonumberStart: "",
    autonumberIncrement: "",
    autonumberFormat: "",
    teoz: false,
    messageAlignment: "",
    responseBelowArrow: false,
    maxMessageSize: "",
    participantPadding: "",
    boxPadding: "",
    arrowColor: "",
    participantBackgroundColor: "",
    participantBorderColor: "",
    lifelineColor: "",
    noteBackgroundColor: "",
    noteBorderColor: "",
    groupBorderColor: "",
  };
  for (const line of source.split(/\r?\n/)) {
    const presentation = line.match(/^\s*(title|header|footer)\s+(.+?)\s*$/i);
    if (presentation) value[presentation[1]!.toLowerCase() as "title" | "header" | "footer"] = presentation[2]!;
    const activation = line.match(/^\s*autoactivate\s+(on|off)\s*$/i);
    if (activation) value.autoactivate = activation[1]!.toLowerCase() === "on";
    if (/^\s*hide\s+footbox\s*$/i.test(line)) value.hideFootbox = true;
    if (/^\s*hide\s+unlinked\s*$/i.test(line)) value.hideUnlinked = true;
    const numbering = line.match(
      /^\s*autonumber(?!\s+(?:stop|resume|inc)\b)(?:\s+(\d+))?(?:\s+(\d+))?(?:\s+(?:"([^"]*)"|(\S+)))?\s*$/i,
    );
    if (numbering) {
      value.autonumber = true;
      value.autonumberStart = numbering[1] ?? "";
      value.autonumberIncrement = numbering[2] ?? "";
      value.autonumberFormat = numbering[3] ?? numbering[4] ?? "";
    }
    const teoz = line.match(/^\s*!?pragma\s+teoz\s+(true|false)\s*$/i);
    if (teoz) value.teoz = teoz[1]!.toLowerCase() === "true";
    const skinparam = line.match(
      /^\s*skinparam\s+(sequenceMessageAlign|responseMessageBelowArrow|maxMessageSize|ParticipantPadding|BoxPadding|sequenceArrowColor|sequenceParticipantBackgroundColor|sequenceParticipantBorderColor|sequenceLifeLineBorderColor|noteBackgroundColor|noteBorderColor|sequenceGroupBorderColor)\s+(\S+)\s*$/i,
    );
    if (skinparam) {
      const name = skinparam[1]!.toLowerCase();
      if (name === "sequencemessagealign")
        value.messageAlignment = skinparam[2]!.toLowerCase() as SequenceSettings["messageAlignment"];
      else if (name === "responsemessagebelowarrow") value.responseBelowArrow = skinparam[2]!.toLowerCase() === "true";
      else if (name === "maxmessagesize") value.maxMessageSize = skinparam[2]!;
      else if (name === "participantpadding") value.participantPadding = skinparam[2]!;
      else if (name === "boxpadding") value.boxPadding = skinparam[2]!;
      else if (name === "sequencearrowcolor") value.arrowColor = skinparam[2]!;
      else if (name === "sequenceparticipantbackgroundcolor") value.participantBackgroundColor = skinparam[2]!;
      else if (name === "sequenceparticipantbordercolor") value.participantBorderColor = skinparam[2]!;
      else if (name === "sequencelifelinebordercolor") value.lifelineColor = skinparam[2]!;
      else if (name === "notebackgroundcolor") value.noteBackgroundColor = skinparam[2]!;
      else if (name === "notebordercolor") value.noteBorderColor = skinparam[2]!;
      else value.groupBorderColor = skinparam[2]!;
    }
  }
  return value;
}

function quoteFormat(value: string): string {
  return `"${value.replaceAll('"', '\\"')}"`;
}

/** One managed setting: the lines that carry it, the settings it reads, and the line to write for a value. */
interface ManagedSetting {
  keys: readonly (keyof SequenceSettings)[];
  matches(line: string): boolean;
  line(value: SequenceSettings): string | undefined;
}

/** A `skinparam <name> <value>` line, compared by tokens rather than a pattern built from the name. */
const skinparamLine = (name: string) => (line: string) => {
  const tokens = line.trim().split(/\s+/);
  return (
    tokens.length > 2 && tokens[0]!.toLowerCase() === "skinparam" && tokens[1]!.toLowerCase() === name.toLowerCase()
  );
};
const MANAGED_SETTINGS: readonly ManagedSetting[] = [
  { keys: ["title"], matches: (line) => /^\s*title\s+.*$/i.test(line), line: (v) => text("title", v.title) },
  { keys: ["header"], matches: (line) => /^\s*header\s+.*$/i.test(line), line: (v) => text("header", v.header) },
  { keys: ["footer"], matches: (line) => /^\s*footer\s+.*$/i.test(line), line: (v) => text("footer", v.footer) },
  {
    keys: ["autoactivate"],
    matches: (line) => /^\s*autoactivate\s+(?:on|off)\s*$/i.test(line),
    line: (v) => (v.autoactivate ? "autoactivate on" : undefined),
  },
  {
    keys: ["hideFootbox"],
    matches: (line) => /^\s*hide\s+footbox\s*$/i.test(line),
    line: (v) => (v.hideFootbox ? "hide footbox" : undefined),
  },
  {
    keys: ["hideUnlinked"],
    matches: (line) => /^\s*hide\s+unlinked\s*$/i.test(line),
    line: (v) => (v.hideUnlinked ? "hide unlinked" : undefined),
  },
  {
    keys: ["autonumber", "autonumberStart", "autonumberIncrement", "autonumberFormat"],
    matches: (line) => /^\s*autonumber(?!\s+(?:stop|resume|inc)\b).*$/i.test(line),
    line: (v) => {
      if (!v.autonumber) return undefined;
      const parts = ["autonumber"];
      if (v.autonumberStart.trim()) parts.push(v.autonumberStart.trim());
      if (v.autonumberIncrement.trim()) parts.push(v.autonumberIncrement.trim());
      if (v.autonumberFormat.trim()) parts.push(quoteFormat(v.autonumberFormat.trim()));
      return parts.join(" ");
    },
  },
  {
    keys: ["teoz"],
    matches: (line) => /^\s*!?pragma\s+teoz\s+\w+\s*$/i.test(line),
    line: (v) => (v.teoz ? "!pragma teoz true" : undefined),
  },
  skinparamSetting("messageAlignment", "sequenceMessageAlign"),
  {
    keys: ["responseBelowArrow"],
    matches: skinparamLine("responseMessageBelowArrow"),
    line: (v) => (v.responseBelowArrow ? "skinparam responseMessageBelowArrow true" : undefined),
  },
  skinparamSetting("maxMessageSize", "maxMessageSize"),
  skinparamSetting("participantPadding", "ParticipantPadding"),
  skinparamSetting("boxPadding", "BoxPadding"),
  skinparamSetting("arrowColor", "sequenceArrowColor"),
  skinparamSetting("participantBackgroundColor", "sequenceParticipantBackgroundColor"),
  skinparamSetting("participantBorderColor", "sequenceParticipantBorderColor"),
  skinparamSetting("lifelineColor", "sequenceLifeLineBorderColor"),
  skinparamSetting("noteBackgroundColor", "noteBackgroundColor"),
  skinparamSetting("noteBorderColor", "noteBorderColor"),
  skinparamSetting("groupBorderColor", "sequenceGroupBorderColor"),
];

function text(keyword: string, value: string): string | undefined {
  return value.trim() ? `${keyword} ${value.trim()}` : undefined;
}

function skinparamSetting(key: keyof SequenceSettings, name: string): ManagedSetting {
  return {
    keys: [key],
    matches: skinparamLine(name),
    line: (v) => (String(v[key]).trim() ? `skinparam ${name} ${String(v[key]).trim()}` : undefined),
  };
}

const sameSetting = (a: SequenceSettings, b: SequenceSettings, keys: readonly (keyof SequenceSettings)[]) =>
  keys.every((key) =>
    typeof a[key] === "string" ? String(a[key]).trim() === String(b[key]).trim() : a[key] === b[key],
  );

/** Why the settings cannot be written yet, or undefined when they can. */
export function sequenceSettingsProblem(value: SequenceSettings): string | undefined {
  for (const [label, entry] of [
    ["Autonumber start", value.autonumberStart],
    ["Autonumber increment", value.autonumberIncrement],
  ] as const)
    if (value.autonumber && entry.trim() && !/^\d{1,9}$/.test(entry.trim())) return `${label} must be a whole number.`;
  for (const [label, entry] of [
    ["Message wrap width", value.maxMessageSize],
    ["Participant padding", value.participantPadding],
    ["Box padding", value.boxPadding],
  ] as const)
    if (entry.trim() && !/^\d{1,9}$/.test(entry.trim())) return `${label} must be a whole number.`;
  for (const [label, entry] of [
    ["Diagram title", value.title],
    ["Page header", value.header],
    ["Page footer", value.footer],
  ] as const)
    if (/[\r\n]/.test(entry)) return `${label} must be a single line.`;
  return undefined;
}

/**
 * Writes only the settings that differ from what the source already says. A changed setting is replaced where its
 * line already is, a cleared one is removed, and a new one is added just after `@startuml`; every other line,
 * including `autonumber` controls inside the flow, stays exactly where it was.
 */
export function updateSequenceSettings(source: string, value: SequenceSettings): string {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const current = parseSequenceSettings(source);
  const lines = source.split(/\r?\n/);
  const added: string[] = [];
  for (const setting of MANAGED_SETTINGS) {
    if (sameSetting(current, value, setting.keys)) continue;
    const next = setting.line(value);
    const found = lines.flatMap((line, index) => (setting.matches(line) ? [index] : []));
    if (next === undefined) {
      for (const index of found.reverse()) lines.splice(index, 1);
    } else if (found.length) {
      const index = found[found.length - 1]!;
      const indent = /^\s*/.exec(lines[index]!)?.[0] ?? "";
      lines[index] = `${indent}${next}`;
    } else added.push(next);
  }
  if (added.length) {
    // After the settings that already follow @startuml, so settings keep the order they were added in.
    const start = lines.findIndex((line) => /^\s*@startuml\b/i.test(line));
    let at = start >= 0 ? start + 1 : 0;
    while (at < lines.length && MANAGED_SETTINGS.some((setting) => setting.matches(lines[at]!))) at += 1;
    lines.splice(at, 0, ...added);
  }
  return lines.join(newline);
}
