// Sequence syntax checks as a pure function of the source text (no editor types), shared by the app and the CLI.
import { parseSequence } from "./index";

/** A Sequence problem. Structurally a CodeMirror diagnostic, without the dependency. */
export interface SequenceDiagnostic {
  from: number;
  to: number;
  severity: "error" | "warning" | "info";
  message: string;
  source: string;
}

function sequenceKeywordCorrection(word: string): string | undefined {
  const lower = word.toLowerCase();
  const keywords = [
    "participant",
    "skinparam",
    "boundary",
    "control",
    "entity",
    "database",
    "collections",
    "queue",
    "activate",
    "deactivate",
    "autonumber",
  ];
  if (keywords.includes(lower)) return undefined;
  const candidates = keywords.filter((keyword) => {
    if (Math.abs(lower.length - keyword.length) > 1) return false;
    if (lower.length === keyword.length) {
      const different = [...lower]
        .map((letter, index) => (letter === keyword[index] ? -1 : index))
        .filter((index) => index >= 0);
      return (
        different.length === 1 ||
        (different.length === 2 &&
          different[1] === different[0]! + 1 &&
          lower[different[0]!] === keyword[different[1]!] &&
          lower[different[1]!] === keyword[different[0]!])
      );
    }
    const shorter = lower.length < keyword.length ? lower : keyword;
    const longer = lower.length < keyword.length ? keyword : lower;
    return [...longer].some((_, index) => longer.slice(0, index) + longer.slice(index + 1) === shorter);
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

/**
 * A stable code for a Sequence diagnostic, for tools that report codes (the CLI). Derived from the message, so the
 * diagnostics the editor shows stay exactly as they are.
 */
export function sequenceDiagnosticCode(message: string): string {
  if (message.startsWith("Unknown Sequence keyword")) return "sequence-unknown-keyword";
  if (message === "Sequence message arrow is missing an arrowhead") return "sequence-missing-arrowhead";
  if (message.startsWith("Unexpected")) return "sequence-unexpected-end";
  if (message.startsWith("Unclosed")) return "sequence-unclosed-block";
  if (message.startsWith("Duplicate participant")) return "sequence-duplicate-participant";
  if (message.startsWith("Unknown Sequence participant")) return "sequence-unknown-participant";
  if (message.startsWith("Unknown Sequence anchor")) return "sequence-unknown-anchor";
  if (message.startsWith("Invalid duration arrow")) return "sequence-invalid-duration-arrow";
  return "sequence-syntax";
}

const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;

/** True when no ":" follows before the end of the line (what `(?!.*:)` meant), without a scan per candidate. */
function noColonOnLine(rest: string): boolean {
  const colon = rest.indexOf(":");
  if (colon < 0) return true;
  const terminator = rest.search(LINE_TERMINATOR);
  return terminator >= 0 && terminator < colon;
}

const FRAGMENT_START = /^(alt|opt|loop|par|break|critical|group|partition|box)\b/i;
const NOTE_START = /^(\/?\s*(?:note|hnote|rnote))\s+(?:left|right|over|across)\b/i;
const REF_START = /^ref(?:\s+#[\w]+)?\s+over\b/i;

/**
 * Whether a line opens a fragment, a multi-line note or a multi-line ref. Leading whitespace is trimmed once and each
 * form is tested with its own anchored pattern; a note or ref with a ":" on the line is a one-line form and opens nothing.
 */
export function blockStart(line: string): { keyword?: string; note?: string } | undefined {
  const text = line.trimStart();
  const fragment = FRAGMENT_START.exec(text);
  if (fragment) return { keyword: fragment[1]! };
  const note = NOTE_START.exec(text);
  if (note && noColonOnLine(text.slice(note[0].length))) return { note: note[1]! };
  const ref = REF_START.exec(text);
  if (ref && noColonOnLine(text.slice(ref[0].length))) return {};
  return undefined;
}

export function sequenceDiagnostics(source: string): SequenceDiagnostic[] {
  const stack: Array<{ kind: string; closer: string; from: number; to: number }> = [];
  const diagnostics: SequenceDiagnostic[] = [];
  let offset = 0;
  let blockComment = false;
  let textBlock: string | undefined;
  let opaqueDepth = 0;
  for (const line of source.split("\n")) {
    const text = line.trim();
    const freeText = ["note", "ref"].includes(stack.at(-1)?.kind ?? "");
    if (!freeText && (blockComment || text.startsWith("/'") || text.startsWith("'"))) {
      if (text.startsWith("/'")) blockComment = !text.includes("'/", 2);
      else if (blockComment && text.includes("'/")) blockComment = false;
      offset += line.length + 1;
      continue;
    }
    const closer = stack.at(-1)?.kind === "note" ? `(?:${stack.at(-1)!.closer}|end\\s+note)` : stack.at(-1)?.closer;
    if (freeText && !new RegExp(`^${closer}\\s*(?:'[^\n]*)?$`, "i").test(text)) {
      offset += line.length + 1;
      continue;
    }
    if (textBlock) {
      if (new RegExp(`^end${textBlock === "title" ? "title" : ` ${textBlock}`}\\s*$`, "i").test(text))
        textBlock = undefined;
      offset += line.length + 1;
      continue;
    }
    if (/^(?:title|legend|header|footer)\s*$/i.test(text)) {
      textBlock = text.toLowerCase();
      offset += line.length + 1;
      continue;
    }
    if (opaqueDepth || /^\s*(?:skinparam\b.*\{|<style>)/i.test(line)) {
      if (/<style>/i.test(line)) opaqueDepth = 1;
      else if (/<\/style>/i.test(line)) opaqueDepth = 0;
      else opaqueDepth += (line.match(/\{/g)?.length ?? 0) - (line.match(/\}/g)?.length ?? 0);
      offset += line.length + 1;
      continue;
    }
    const keywordLike = line.match(/^\s*([a-z]+)\s+(\S.*)$/i);
    const messageEndpoints = keywordLike?.[2]?.split(":")[0] ?? "";
    // These are PlantUML arrow characters, not an HTML tag/comment filter.
    let backwardArrow = false;
    for (let index = 0; index + 1 < messageEndpoints.length; index++) {
      if (messageEndpoints[index] === "<" && /[-.=]/.test(messageEndpoints[index + 1]!)) {
        backwardArrow = true;
        break;
      }
    }
    if (keywordLike && !backwardArrow && !/(?:[-.=][>\\/]|\s-{1,2}\s)/.test(messageEndpoints)) {
      const correction = sequenceKeywordCorrection(keywordLike[1]!);
      if (correction) {
        const from = offset + line.indexOf(keywordLike[1]!);
        diagnostics.push({
          from,
          to: from + keywordLike[1]!.length,
          severity: "error",
          message: `Unknown Sequence keyword "${keywordLike[1]}"; did you mean "${correction}"?`,
          source: "PlantUML Sequence",
        });
      }
    }
    // A bare dash between two endpoints is a likely message with a missing arrowhead.
    // Restrict this to message-shaped lines so prose and directives remain untouched.
    const missingHead = line.match(/^\s*("[^"]+"|[\p{L}\p{N}_.$]+)\s*(-{1,2})\s*("[^"]+"|[\p{L}\p{N}_.$]+)\s*:/u);
    if (missingHead) {
      const arrowAt = offset + line.indexOf(missingHead[2]!, line.indexOf(missingHead[1]!) + missingHead[1]!.length);
      diagnostics.push({
        from: arrowAt,
        to: arrowAt + missingHead[2]!.length,
        severity: "error",
        message: "Sequence message arrow is missing an arrowhead",
        source: "PlantUML Sequence",
      });
    }
    const start = blockStart(line);
    const end = line.match(/^\s*end(?:\s+(box|note|ref)|([hr])note)?\s*(?:'[^\n]*)?$/i);
    if (start) {
      const kind = start.keyword?.toLowerCase() ?? (start.note ? "note" : "ref");
      stack.push({
        kind,
        closer:
          kind === "box"
            ? "end box"
            : kind === "note"
              ? /^[hr]note/i.test(start.note?.trim() ?? "")
                ? `end${start.note!.trim().slice(0, 1).toLowerCase()}note`
                : "end note"
              : kind === "ref"
                ? "end ref"
                : "end",
        from: offset,
        to: offset + line.length,
      });
    } else if (end) {
      const expected = end[1]?.toLowerCase() ?? (end[2] ? "note" : "fragment");
      const open = stack.at(-1);
      const matches =
        open && (expected === "fragment" ? !["box", "note", "ref"].includes(open.kind) : open.kind === expected);
      if (!matches)
        diagnostics.push({
          from: offset,
          to: offset + line.length,
          severity: "error",
          message: `Unexpected ${end[1] ? `end ${end[1].toLowerCase()}` : "end"}`,
          source: "PlantUML Sequence",
        });
      else stack.pop();
    }
    offset += line.length + 1;
  }
  for (const open of stack)
    diagnostics.push({
      from: open.from,
      to: open.to,
      severity: "error",
      message: `Unclosed ${open.kind} block`,
      source: "PlantUML Sequence",
    });
  const document = parseSequence(source);
  const identities = new Map<string, { from: number; to: number }>();
  for (const item of [
    ...document.participants.map((participant) => ({
      name: participant.alias ?? participant.label,
      range: participant.sourceRange,
    })),
    ...document.creations.map((creation) => ({ name: creation.participant, range: creation.sourceRange })),
  ]) {
    const key = item.name.toLocaleLowerCase();
    if (identities.has(key))
      diagnostics.push({
        ...item.range,
        severity: "error",
        message: `Duplicate participant name ${item.name}`,
        source: "PlantUML Sequence",
      });
    else identities.set(key, item.range);
  }
  const knownParticipants = new Set([
    ...identities.keys(),
    ...document.messages.flatMap((message) => [message.from, message.to]).map((name) => name.toLocaleLowerCase()),
  ]);
  for (const item of [
    ...document.activations.map((activation) => ({ names: [activation.participant], range: activation.sourceRange })),
    ...document.notes.map((note) => ({ names: note.participants, range: note.sourceRange })),
    ...document.references.map((reference) => ({ names: reference.participants, range: reference.sourceRange })),
  ])
    for (const name of item.names)
      if (!knownParticipants.has(name.toLocaleLowerCase()))
        diagnostics.push({
          ...item.range,
          severity: "error",
          message: `Unknown Sequence participant ${name}`,
          source: "PlantUML Sequence",
        });
  const anchors = new Set(document.messages.flatMap((message) => (message.anchor ? [message.anchor] : [])));
  for (const duration of document.durations)
    for (const anchor of [duration.fromAnchor, duration.toAnchor])
      if (!anchors.has(anchor))
        diagnostics.push({
          ...duration.sourceRange,
          severity: "error",
          message: `Unknown Sequence anchor ${anchor}`,
          source: "PlantUML Sequence",
        });
  offset = 0;
  for (const line of source.split("\n")) {
    const durationLike = line.match(/^\s*\{[^}]+\}\s+(\S+)\s+\{[^}]+\}/);
    if (durationLike && !/^(?:<[-.]+>|<->|<-->)$/.test(durationLike[1]!))
      diagnostics.push({
        from: offset,
        to: offset + line.length,
        severity: "error",
        message: `Invalid duration arrow ${durationLike[1]}`,
        source: "PlantUML Sequence",
      });
    offset += line.length + 1;
  }
  return diagnostics;
}
