import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap } from "@codemirror/commands";
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language";
import { lintKeymap } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
} from "@codemirror/view";

/**
 * CodeMirror's basicSetup without its undo history. The app keeps one history for source and visual
 * edits; a second CodeMirror history would compete for Mod-z and for Safari's native undo events.
 */
export const codeEditorSetup: Extension = [
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  foldGutter(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
  bracketMatching(),
  closeBrackets(),
  autocompletion(),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  keymap.of([
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...foldKeymap,
    ...completionKeymap,
    ...lintKeymap,
  ]),
];

/** The editor's keyboard-trap hint (Tab indents, so Escape must come first). */
export const EDITOR_ESCAPE_HINT = "Tab indents. Esc then Tab leaves the editor.";

/** Attributes on the CodeMirror content element. */
export const EDITOR_CONTENT_ATTRIBUTES = {
  "aria-label": "PlantUML source editor",
  "aria-description": EDITOR_ESCAPE_HINT,
};

/** Props for the editor host: a tooltip carrying the hint. The content element, not this plain div, carries the name. */
export const EDITOR_HOST_PROPS = { title: EDITOR_ESCAPE_HINT } as const;
