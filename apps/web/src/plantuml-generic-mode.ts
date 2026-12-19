import { HighlightStyle, type StreamParser, type StringStream } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";

/** Highlighting for PlantUML documents that have no dedicated kind (Timing, Object, Deployment, ER, JSON, Salt...). */
interface GenericModeState {
  blockComment: boolean;
}

const KEYWORDS =
  /^(?:as|of|is|on|note|end|left|right|top|bottom|title|caption|header|footer|legend|skinparam|hide|show|scale|direction|newpage|package|node|cloud|database|entity|object|map|artifact|rectangle|component|interface|class|enum|robust|concise|clock|binary|analog|participant|actor|state|usecase|file|folder|frame|storage|queue|stack|card|agent|label|together|namespace|json|yaml)(?![\w])/i;

export const plantUmlGenericMode: StreamParser<GenericModeState> = {
  name: "plantuml-generic",
  startState: () => ({ blockComment: false }),
  token(stream: StringStream, state): string | null {
    if (state.blockComment) {
      if (stream.match(/^.*?'\//)) state.blockComment = false;
      else stream.skipToEnd();
      return "comment";
    }
    if (stream.eatSpace()) return null;
    if (stream.match(/^\/'/)) {
      state.blockComment = !stream.match(/^.*?'\//);
      if (state.blockComment) stream.skipToEnd();
      return "comment";
    }
    if (stream.peek() === "'" && stream.string.slice(0, stream.pos).trim() === "") {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^@(?:start|end)[a-z]+\b/i) || stream.match(/^@[\w:.+-]+/) || stream.match(/^![a-z]+\b/i))
      return "meta";
    if (stream.match(/^"(?:[^"\\]|\\.)*"/)) return "string";
    if (stream.match(/^#[0-9a-f]{3,8}\b/i) || stream.match(/^#[a-z][\w-]*/i)) return "string";
    if (stream.match(/^<<(?:[^>]|>(?!>))*>>/)) return "typeName";
    if (stream.match(/^\d+(?:\.\d+)?/)) return "number";
    if (stream.match(/^(?:<\|)?[-.=]{2,}(?:left|right|up|down)?[-.=]*[|>]?/i)) return "operator";
    if (stream.match(KEYWORDS)) return "keyword";
    if (stream.match(/^[A-Za-z_$][\w.$-]*/)) return "variableName";
    if (stream.match(/^[{}()[\],:/]/)) return "punctuation";
    stream.next();
    return null;
  },
};

export const plantUmlGenericHighlightStyle = HighlightStyle.define([
  { tag: tags.meta, color: "var(--syntax-directive)", fontWeight: "700" },
  { tag: tags.variableName, color: "var(--syntax-task)", fontWeight: "500" },
  { tag: tags.keyword, color: "var(--syntax-keyword)", fontWeight: "650" },
  { tag: tags.typeName, color: "var(--syntax-type)", fontStyle: "italic" },
  { tag: tags.number, color: "var(--syntax-anchor)" },
  { tag: tags.string, color: "var(--syntax-color)" },
  { tag: tags.comment, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: tags.operator, color: "var(--syntax-operator)", fontWeight: "650" },
]);

/** No kind knowledge to complete from: the generic kind offers no suggestions. */
export const plantUmlGenericCompletions = (_context: CompletionContext): CompletionResult | null => null;
