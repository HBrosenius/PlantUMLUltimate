import { diagramTagSuffix } from "./diagram-tags";
import { kindUi } from "./diagram-kinds";
import type { KindFormat, KindFormatUnavailable } from "./kind-analysis-types";
import type { DiagramKind } from "./model";
import { diagnosticsForDiagram } from "./diagram-diagnostics";
import { validateGeneratedSource } from "./generated-source-validation";

type Rules = KindFormat | KindFormatUnavailable;
type TrackedRules = Promise<Rules> & { status?: "fulfilled"; value?: Rules };
const loaded: Partial<Record<DiagramKind, TrackedRules>> = {};

/**
 * The kind's formatter rules from the registry. The promise is cached and records its result the way React's
 * `use()` reads it, so a component that suspends on it renders without waiting once the rules have loaded.
 */
export function formatRulesFor(kind: DiagramKind): Promise<Rules> {
  return (loaded[kind] ??= (() => {
    const slot = kindUi(kind).analysis.format;
    const promise: TrackedRules =
      "unavailable" in slot
        ? Promise.resolve(slot)
        : slot.hooks
          ? slot.hooks().then((hooks) => ({ ...slot, ...hooks }))
          : Promise.resolve(slot);
    void promise.then((value) => {
      promise.status = "fulfilled";
      promise.value = value;
    });
    return promise;
  })());
}

export interface FormatChange {
  line: number;
  before: string;
  after: string;
}
export interface FormatResult {
  source: string;
  changes: FormatChange[];
  reason?: string;
}
const MEMBER_MODIFIERS = /\{(?:static|abstract|field|method)\}\s*/gi;
/** A member, a mandatory `*` one, or a separator line of a body. */
const MEMBER_LINE = /^(?:(?:\*\s*)?[+\-#~]?[\w][^{}]*|(?:--|\.\.|==|__)[^{}]*)$/;
/** A crow's-foot relationship, whose ends hold braces. */
const CROWS_FOOT_LINE =
  /^(?:[\w.]+|"[^"]*")(?:\s+"[^"]*")?\s+(?:\|\||\|o|\}o|\}\|)(?:[-.]|left|right|up|down|\[[^\]]*\])+(?:\|\||o\||o\{|\|\{)(?:\s+"[^"]*")?\s+(?:[\w.]+|"[^"]*")(?:\s*:.*)?$/;

/** Normalizes indentation and recognized Gantt task separators; label/text whitespace stays authored. */
export function formatSource(kind: DiagramKind, source: string, given?: Rules): FormatResult {
  const rules = given ?? loaded[kind]?.value;
  if (!rules) throw new Error(`The ${kind} formatter rules are not loaded. Await formatRulesFor(kind) first.`);
  const unchanged = (reason: string): FormatResult => ({ source, changes: [], reason });
  if (source.length > 500_000) return unchanged("Source is too large for this formatter. Nothing was changed.");
  if (/\r(?!\n)/.test(source)) return unchanged("Standalone CR line endings are not supported. Nothing was changed.");
  if ("unavailable" in rules)
    return unchanged(`${rules.unavailable} formatting is not supported yet. Nothing was changed.`);
  const parts = source.split(/(\r\n|\r|\n)/);
  if (parts.length > 10_001) return unchanged("Formatting is limited to 5,000 lines. Nothing was changed.");
  const stack: Array<{ type: string; members?: boolean }> = [];
  let protectedEnd: RegExp | undefined;
  let blockComment = false;
  let opened = false,
    closed = false;
  const changes: FormatChange[] = [];
  const suffix = diagramTagSuffix(kind);
  const opening = `@start${suffix}`;
  const ending = `@end${suffix}`;
  for (let index = 0; index < parts.length; index += 2) {
    const line = parts[index]!,
      text = line.trim();
    const fail = (what: string) => unchanged(`${what} on line ${index / 2 + 1}. Nothing was changed.`);
    if (blockComment) {
      if (text.includes("'/")) blockComment = false;
      continue;
    }
    if (text.startsWith("/'")) {
      blockComment = !text.slice(2).includes("'/");
      continue;
    }
    if (!text || text.startsWith("'")) continue;
    if (/^!/.test(text) && !/^!theme [\w-]+$/.test(text)) return fail("Preprocessor syntax is not formatted");
    if (protectedEnd) {
      if (protectedEnd.test(text)) protectedEnd = undefined;
      continue;
    }
    if (/^!theme [\w-]+$/.test(text)) continue;
    // Multiline text is copied byte-for-byte, including its opening/closing lines.
    if (/^(?:note|hnote|rnote)\b/i.test(text)) {
      if (!text.includes(":")) protectedEnd = /^end\s+(?:note|hnote|rnote)$/i;
      continue;
    }
    if (/^(?:title|header|footer|legend|caption)$/i.test(text) || /^legend\s+(?:left|right|center)$/i.test(text)) {
      const name = text.split(/\s/)[0]!;
      protectedEnd = new RegExp(`^end\\s+${name}$`, "i");
      continue;
    }
    if (/^(?:title|header|footer|caption)\s+\S/i.test(text)) continue;
    if (text === opening) {
      if (opened || closed) return fail("Multiple diagram envelopes are not formatted");
      opened = true;
    } else if (text === ending) {
      if (!opened || stack.length) return fail("Unbalanced blocks are not formatted");
      closed = true;
    } else {
      if (!opened || closed) return fail("Content outside the diagram is not formatted");
      if (/\\$/.test(text)) return fail("Continued lines are not formatted");
      // Quotes must close on this line. Multiline strings require manual review.
      const withoutStrings = text.replace(/"(?:[^"\\]|\\.)*"/g, '""');
      if (withoutStrings.includes('"') && withoutStrings.replaceAll('""', "").includes('"'))
        return fail("Multiline or unbalanced quoted text is not formatted");
      if (/\$[\w]+\s*\(/.test(withoutStrings)) return fail("Macro calls are not formatted");
      const braceDeclaration =
        /^(?:(?:(?:abstract|static)\s+)?class|interface|enum|annotation|entity|struct|record|exception|protocol|dataclass|metaclass|stereotype|package|namespace|rectangle|frame|folder|cloud|node|artifact|component|database|queue|storage)\s+(?:"[^"]+"|[\w.]+)(?:\s+as\s+(?:"[^"]+"|[\w.]+))?(?:\s*<<[^<>{}]*>>)?\s*\{\s*$/.test(
          text,
        );
      const ownStatement = rules.statement?.(text);
      const sequenceOpen = rules.controlBlocks && /^(?:alt|opt|loop|par|break|critical|group|box)\b/.test(text);
      const sequenceBranch = rules.controlBlocks && /^(?:else|and)\b/.test(text);
      const sequenceClose = rules.controlBlocks && /^(?:end|end box)$/.test(text);
      if (text === "}") {
        if (stack.at(-1)?.type !== "brace") return fail("Unbalanced braces are not formatted");
        stack.pop();
      } else if (sequenceClose) {
        const top = stack.at(-1)?.type;
        if (!top || top === "brace" || (text === "end box") !== (top === "box"))
          return fail("Unbalanced sequence blocks are not formatted");
        stack.pop();
      } else if (sequenceBranch) {
        if (!stack.length || !["alt", "par"].includes(stack.at(-1)!.type)) return fail("Unsupported sequence branch");
      } else if (braceDeclaration) {
        if (!rules.braceBlocks || (withoutStrings.match(/[{}]/g)?.length ?? 0) !== 1)
          return fail("Unsupported brace block");
      } else if (sequenceOpen) {
        // Indentation only; control-flow text and arrow spelling stay authored.
      } else if (
        /[{}]/.test(stack.at(-1)?.members ? withoutStrings.replace(MEMBER_MODIFIERS, "") : withoutStrings) &&
        !rules.looseBraces &&
        !(rules.declarations && CROWS_FOOT_LINE.test(text))
      ) {
        return fail("Inline or unknown brace syntax is not formatted");
      } else if (ownStatement === "keep") {
        continue;
      } else if (ownStatement === "indent") {
        // The kind's own single-line statements: only their leading whitespace changes.
      } else if (
        /^(?:skinparam\s+[\w]+\s+[^{}]+|(?:left to right|top to bottom) direction|hide\s+[\w ]+|show\s+[\w ]+|autonumber(?:\s+\d+(?:\s+\d+)?)?)$/.test(
          text,
        )
      ) {
        // Simple display directives; multiline skinparam/style blocks are not handled.
      } else if (
        rules.declarations &&
        /^(?:participant|actor|boundary|control|entity|database|collections|queue|component|interface|usecase|class|abstract class|static class|enum|annotation|struct|record|exception|protocol|dataclass|metaclass|stereotype|rectangle|node|artifact)\s+(?:"[^"]+"|[\w.]+)(?:\s+as\s+[\w.]+)?(?:\s+<<[^>]+>>)?(?:\s+#[\w]+)?$/.test(
          text,
        )
      ) {
        // Single-line declarations.
      } else if (stack.at(-1)?.members && MEMBER_LINE.test(text.replace(MEMBER_MODIFIERS, ""))) {
        // Class members are single-line text; visibility, types and spacing are preserved.
      } else if (
        (rules.declarations &&
          /^(?:[\w.]+|"[^"]+"|\[[^\]]+\]|\([^)]*\))(?:\s+"[^"]*")?\s+(?:<\||\|>|[<>*o])?[-.]{1,3}(?:<\||\|>|[<>*o])?(?:\s+"[^"]*")?\s+(?:[\w.]+|"[^"]+"|\[[^\]]+\]|\([^)]*\))(?:\s*:\s*.*)?$/.test(
            text,
          )) ||
        (rules.declarations && CROWS_FOOT_LINE.test(text))
      ) {
        // Relationships: leading indentation only, never arrow normalization.
      } else return fail("Formatter does not yet support this syntax");
      const depth = stack.length - (sequenceBranch ? 1 : 0);
      let after = "  ".repeat(Math.max(0, depth)) + line.replace(/^[ \t]*/, "");
      if (rules.tidy) after = rules.tidy(after);
      if (after !== line) changes.push({ line: index / 2 + 1, before: line, after });
      parts[index] = after;
      if (braceDeclaration)
        stack.push({
          type: "brace",
          members:
            /^(?:(?:(?:abstract|static)\s+)?class|interface|enum|annotation|entity|struct|record|exception|protocol|dataclass|metaclass|stereotype)\b/.test(
              text,
            ),
        });
      if (sequenceOpen) stack.push({ type: text.split(/\s/)[0]! });
      continue;
    }
    const after = text; // Envelope whitespace carries no label text.
    if (after !== line) changes.push({ line: index / 2 + 1, before: line, after });
    parts[index] = after;
  }
  if (!opened || !closed || protectedEnd || blockComment || stack.length)
    return unchanged("Unclosed diagram or text block. Nothing was changed.");
  if (diagnosticsForDiagram(kind, source).some((d) => d.severity === "error"))
    return unchanged("Resolve source errors before formatting. Nothing was changed.");
  const formatted = parts.join("");
  const validation = validateGeneratedSource(kind, source, formatted);
  if (!validation.valid) return unchanged(`Formatting was withheld: ${validation.message}`);
  return {
    source: formatted,
    changes,
    ...(!changes.length ? { reason: "No supported whitespace changes are needed." } : {}),
  };
}
