import type { EditorView } from "@codemirror/view";
import {
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { bundledLibraryFileNames } from "./render/include-library";
import { BOOTSTRAP_CREDIT, loadBootstrapIndex } from "./render/bootstrap-library";
import { TUPADR3_SET_CREDITS, loadTupadr3Index, tupadr3Credit, tupadr3SetNames } from "./render/tupadr3-library";

/** `!include <tupadr3/` and what has been typed after it. Anchored; the two groups are short name parts. */
const ICON_INCLUDE = /^[ \t]*!\s*include\w*[ \t]+<tupadr3\/([a-z0-9_-]*)(?:\/([a-z0-9_-]*))?$/i;

/** `!include <kubernetes/` and what has been typed after it: the bundled Kubernetes sprite files. Anchored. */
const KUBERNETES_INCLUDE = /^[ \t]*!\s*include\w*[ \t]+<kubernetes\/([a-z0-9_-]*)$/i;

/** `!include <bootstrap/` (or the versioned `<bootstrap1.13.1/`) and what has been typed after it. Anchored. */
const BOOTSTRAP_INCLUDE = /^[ \t]*!\s*include\w*[ \t]+<bootstrap(?:1\.13\.1)?\/([a-z0-9_-]*)$/i;

/** The sprite reference that a Bootstrap Icons sprite name is typed after. */
const BOOTSTRAP_SPRITE_OPEN = "<$bi-";

const CLOSE = ">";

/** Inserts `text` and the closing `>` unless it is already there. */
function finish(text: string): (view: EditorView, completion: Completion, from: number, to: number) => void {
  return (view, _completion, from, to) => {
    const next = view.state.sliceDoc(to, to + 1);
    const insert = next === CLOSE ? text : text + CLOSE;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + text.length + 1 } });
  };
}

/**
 * Completion inside `!include <tupadr3/`: `common`, the bundled sets, then the icon names of a set. The
 * names come from the set's index, loaded when it is first needed. Returns null for any other position, so the
 * language's own completions apply there.
 */
export function iconIncludeCompletions(
  context: CompletionContext,
): CompletionResult | Promise<CompletionResult> | null {
  const line = context.state.doc.lineAt(context.pos);
  const before = context.state.sliceDoc(line.from, context.pos);
  const bootstrap = BOOTSTRAP_INCLUDE.exec(before);
  if (bootstrap) {
    const typed = bootstrap[1]!;
    return {
      from: context.pos - typed.length,
      validFor: /^[a-z0-9_-]*$/i,
      options: [
        {
          label: "bootstrap",
          type: "constant",
          detail: BOOTSTRAP_CREDIT,
          info: "Bootstrap Icons as sprites such as <$bi-gear> and <$bi-person-fill> (type <$bi- for the names)",
          apply: finish("bootstrap"),
        },
      ],
    };
  }
  const spriteAt = before.lastIndexOf(BOOTSTRAP_SPRITE_OPEN);
  if (spriteAt >= 0) {
    const typed = before.slice(spriteAt + BOOTSTRAP_SPRITE_OPEN.length);
    if (/^[a-z0-9-]{0,80}$/i.test(typed))
      return loadBootstrapIndex().then((index) => ({
        from: context.pos - typed.length,
        validFor: /^[a-z0-9-]*$/i,
        options: Object.keys(index).map((name): Completion => ({
          label: name,
          type: "constant",
          detail: BOOTSTRAP_CREDIT,
          info: `<$bi-${name}> (needs !include <bootstrap/bootstrap>)`,
        })),
      }));
  }
  const kubernetes = KUBERNETES_INCLUDE.exec(before);
  if (kubernetes) {
    const typed = kubernetes[1]!;
    return {
      from: context.pos - typed.length,
      validFor: /^[a-z0-9_-]*$/i,
      options: bundledLibraryFileNames
        .filter((name) => name.startsWith("kubernetes/"))
        .map((name): Completion => {
          const label = name.slice("kubernetes/".length, -".puml".length);
          return {
            label,
            type: "constant",
            detail: label === "k8s-skinparam" ? "Kubernetes, Apache 2.0" : "Kubernetes sprites, Apache 2.0",
            info:
              label === "k8s-skinparam"
                ? "Component text colour"
                : "Sprites such as <$pod>, <$svc> and <$node> (25pct, 50pct, full size; labeled or not)",
            apply: finish(label),
          };
        }),
    };
  }
  const match = ICON_INCLUDE.exec(before);
  if (!match) return null;
  const first = match[1]!;
  const second = match[2];
  if (second === undefined) {
    return {
      from: context.pos - first.length,
      validFor: /^[a-z0-9_-]*$/i,
      options: [
        { label: "common", type: "keyword", detail: "tupadr3 helper macros (include first)", apply: finish("common") },
        ...tupadr3SetNames.map((set): Completion => ({
          label: set,
          type: "namespace",
          detail: tupadr3Credit(set) ?? set,
          apply: (view, _completion, from, to) => {
            view.dispatch({
              changes: { from, to, insert: `${set}/` },
              selection: { anchor: from + set.length + 1 },
            });
            startCompletion(view);
          },
        })),
      ],
    };
  }
  const set = first.toLowerCase();
  const credit = tupadr3Credit(set);
  if (!credit) return null;
  const prefix = TUPADR3_SET_CREDITS[set]!.prefix;
  return loadTupadr3Index(set).then((index) => ({
    from: context.pos - second.length,
    validFor: /^[a-z0-9_-]*$/i,
    options: Object.keys(index).map((name): Completion => ({
      label: name,
      type: "constant",
      detail: credit,
      info: `${prefix}_${name.toUpperCase()}(alias, "label")`,
      apply: finish(name),
    })),
  }));
}

/** Tries the icon include first, then the language's own completions. */
export function withIconIncludeCompletions(
  completions: (context: CompletionContext) => CompletionResult | null,
): (context: CompletionContext) => CompletionResult | Promise<CompletionResult> | null {
  return (context) => iconIncludeCompletions(context) ?? completions(context);
}
