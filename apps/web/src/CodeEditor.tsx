import { docText, isStaleEcho } from "./doc-text";
import { focusEditorOrInspector } from "./keyboard-selection-focus";
import { colorOrFallback } from "./safe-css-color";
import { useEditorPreferences, editorPreferenceExtensions, loadEditorPreferences } from "./editor-preferences";
import { repairCategory, type RepairCategory, remainingRepairSummary } from "./remaining-repair-summary";
import { safeFixBatch } from "./safe-fix-batch";
import { nextRepairDiagnostic } from "./next-repair-diagnostic";
import { createPortal, flushSync } from "react-dom";
import { relatedDiagnosticFixes } from "./diagram-diagnostic-fixes";
import { manualErrorGuidance } from "./manual-error-guidance";
import { isCurrentFix, type FixSnapshot } from "./source-fix-snapshot";
import { errorLocations, nextErrorIndex } from "./error-navigation";
import { sourceFixPreview } from "./source-fix-preview";
import { sourceFixOutcome } from "./source-fix-outcome";
import { sourceFixDiagnosticPreview } from "./source-fix-diagnostic-preview";
import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Annotation,
  Compartment,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  Transaction,
  type Text,
} from "@codemirror/state";
import { Decoration, EditorView, keymap, tooltips, WidgetType, type DecorationSet } from "@codemirror/view";
import { gotoLine } from "@codemirror/search";
import { indentWithTab, isolateHistory } from "@codemirror/commands";
import { forceLinting, linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import { includeEditorDiagnostics, includeAtLine } from "./render/include-editor";
import { includeActions, useActiveIncludes } from "./render/include-state";
import { codeEditorSetup, EDITOR_CONTENT_ATTRIBUTES, EDITOR_HOST_PROPS } from "./code-editor-setup";
import type { DiagramKind } from "./model";
import { FormatSourceButton } from "./FormatSourceButton";
import {
  analyzeDiagram,
  createDiagramAnalyzer,
  diagnosticsForDiagram,
  quickFixesForDiagram,
  type DiagramQuickFix,
} from "./diagram-diagnostics";
import type { CollaborationParticipant } from "./collaboration";
import { languageExtensions } from "./diagram-language-extensions";
export interface SourceRepairRequest {
  documentId: string;
  kind: DiagramKind;
  source: string;
  diagnostic?: Diagnostic;
  previewFixes?: boolean;
  fix?: DiagramQuickFix;
}

interface Props {
  analyzeSource?: typeof analyzeDiagram | undefined;
  documentId?: string | undefined;
  diagramKind: DiagramKind;
  value: string;
  onChange(value: string): void;
  /** Renders a typed change that has been published but not yet rendered; see CodeEditor's capture listener. */
  onRenderPending?: ((value: string) => void) | undefined;
  onApplyFix?: (source: string, label: string) => void;
  onFormatSource?: (() => void) | undefined;
  onCursorChange(
    line: number,
    column: number,
    position: number,
    anchor: number,
    head: number,
    sourceChanged?: boolean,
  ): void;
  selectedRange?: { from: number; to: number } | undefined;
  /** Stage lens: show only the lines of this range (identity change re-anchors it); undefined shows everything. */
  visibleRange?: { from: number; to: number } | undefined;
  /** Reveal `selectedRange` without moving keyboard focus into the editor. */
  revealWithoutFocus?: boolean | undefined;
  repairRequest?: SourceRepairRequest | undefined;
  repairHost?: HTMLElement | null;
  repairWorkspaceOpen?: boolean;
  onOpenRepairWorkspace?: () => void;
  onCloseRepairWorkspace?: () => void;
  onFilterRepairCategory?: (category: RepairCategory) => void;
  repairCategoryFilter?: RepairCategory | undefined;
  onRepairRequestHandled?: (() => void) | undefined;
  symbolHighlights?: Array<{ from: number; to: number; active?: boolean }> | undefined;
  remoteParticipants?: CollaborationParticipant[] | undefined;
  remoteEditFlash?:
    { participantId: string; name: string; color: string; range: { from: number; to: number } } | undefined;
  readOnly?: boolean | undefined;
  onRenameRequest?: ((position: number) => boolean) | undefined;
  onSymbolContextMenu?: ((position: number, x: number, y: number) => boolean) | undefined;
}

const setFixHighlight = StateEffect.define<{ from: number; to: number } | undefined>();
const fixHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged || transaction.selection) value = Decoration.none;
    for (const effect of transaction.effects) {
      if (!effect.is(setFixHighlight)) continue;
      const range = effect.value;
      value = !range
        ? Decoration.none
        : Decoration.set([
            range.from === range.to
              ? Decoration.line({ class: "cm-fix-insertion-target" }).range(
                  transaction.state.doc.lineAt(range.from).from,
                )
              : Decoration.mark({ class: "cm-fix-target" }).range(range.from, range.to),
          ]);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const setSymbolHighlights = StateEffect.define<Array<{ from: number; to: number; active?: boolean }>>();
const setRemoteParticipants = StateEffect.define<CollaborationParticipant[]>();
const setRemoteEditFlash = StateEffect.define<{ name: string; color: string; from: number; to: number } | undefined>();

class RemoteEditFlashWidget extends WidgetType {
  constructor(
    private readonly name: string,
    private readonly color: string,
  ) {
    super();
  }

  eq(other: RemoteEditFlashWidget): boolean {
    return this.name === other.name && this.color === other.color;
  }

  toDOM(): HTMLElement {
    const label = document.createElement("span");
    label.className = "cm-remote-edit-label";
    label.style.backgroundColor = colorOrFallback(this.color);
    label.textContent = this.name;
    return label;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

class RemoteCursorWidget extends WidgetType {
  constructor(
    private readonly participantId: string,
    private readonly name: string,
    private readonly color: string,
  ) {
    super();
  }

  eq(other: RemoteCursorWidget): boolean {
    return this.participantId === other.participantId && this.name === other.name && this.color === other.color;
  }

  toDOM(): HTMLElement {
    const cursor = document.createElement("span");
    cursor.className = "cm-remote-cursor";
    cursor.dataset.participantId = this.participantId;
    cursor.style.borderColor = colorOrFallback(this.color);
    const label = document.createElement("span");
    label.className = "cm-remote-cursor-label";
    label.style.backgroundColor = colorOrFallback(this.color);
    label.textContent = this.name;
    cursor.append(label);
    return cursor;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const remoteParticipantField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    value = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setRemoteParticipants)) continue;
      const ranges: ReturnType<Decoration["range"]>[] = [];
      for (const participant of effect.value) {
        if (!participant.selection) continue;
        const anchor = Math.min(Math.max(0, participant.selection.anchor), transaction.state.doc.length);
        const head = Math.min(Math.max(0, participant.selection.head), transaction.state.doc.length);
        const from = Math.min(anchor, head);
        const to = Math.max(anchor, head);
        if (from !== to)
          ranges.push(
            Decoration.mark({
              class: "cm-remote-selection",
              attributes: {
                "data-participant-id": participant.id,
                style: `background-color: color-mix(in srgb, ${colorOrFallback(participant.color)} 20%, transparent)`,
              },
            }).range(from, to),
          );
        ranges.push(
          Decoration.widget({
            widget: new RemoteCursorWidget(participant.id, participant.name, participant.color),
            side: 1,
          }).range(head),
        );
      }
      return Decoration.set(ranges, true);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
const remoteEditFlashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    value = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setRemoteEditFlash)) continue;
      if (!effect.value) return Decoration.none;
      const from = Math.min(Math.max(0, effect.value.from), transaction.state.doc.length);
      const to = Math.min(Math.max(from, effect.value.to), transaction.state.doc.length);
      const ranges: ReturnType<Decoration["range"]>[] = [
        Decoration.widget({
          widget: new RemoteEditFlashWidget(effect.value.name, effect.value.color),
          side: -1,
        }).range(from),
      ];
      if (from !== to)
        ranges.push(
          Decoration.mark({
            class: "cm-remote-edit-flash",
            attributes: { style: `--remote-edit-color: ${colorOrFallback(effect.value.color)}` },
          }).range(from, to),
        );
      return Decoration.set(ranges, true);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
/**
 * Optional "lens" mode: every line outside the range is hidden with block decorations. The document, its
 * diagnostics, line numbers and edits are unchanged, so a lens edits the real source.
 */
const setVisibleRange = StateEffect.define<{ from: number; to: number } | undefined>();
/** Marks a whole-document replacement from the host, where positions must be re-found by line number. */
const externalSync = Annotation.define<boolean>();
interface VisibleRangeState {
  range: { from: number; to: number } | undefined;
  decorations: DecorationSet;
}
function hideOutside(doc: Text, range: { from: number; to: number } | undefined): DecorationSet {
  if (!range) return Decoration.none;
  const hidden = Decoration.replace({ block: true });
  const first = doc.lineAt(Math.min(range.from, doc.length));
  const last = doc.lineAt(Math.min(range.to, doc.length));
  const ranges = [];
  if (first.from > 0) ranges.push(hidden.range(0, first.from));
  if (last.to < doc.length) ranges.push(hidden.range(last.to, doc.length));
  return Decoration.set(ranges);
}
const visibleRangeField = StateField.define<VisibleRangeState>({
  create: () => ({ range: undefined, decorations: Decoration.none }),
  update(value, transaction) {
    let range = value.range;
    let explicit = false;
    for (const effect of transaction.effects) {
      if (!effect.is(setVisibleRange)) continue;
      explicit = true;
      range = effect.value
        ? {
            from: Math.min(effect.value.from, transaction.state.doc.length),
            to: Math.min(effect.value.to, transaction.state.doc.length),
          }
        : undefined;
    }
    if (!range) return value.range ? { range: undefined, decorations: Decoration.none } : value;
    if (transaction.docChanged && !explicit) {
      const before = transaction.startState.doc;
      if (transaction.annotation(externalSync)) {
        const next = transaction.newDoc;
        const firstLine = Math.min(before.lineAt(range.from).number, next.lines);
        const lastLine = Math.min(before.lineAt(range.to).number, next.lines);
        range = { from: next.line(firstLine).from, to: next.line(lastLine).to };
      } else {
        range = { from: transaction.changes.mapPos(range.from, -1), to: transaction.changes.mapPos(range.to, 1) };
      }
    } else if (!explicit && !transaction.docChanged) {
      return value;
    }
    return { range, decorations: hideOutside(transaction.newDoc, range) };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});
const symbolHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    value = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setSymbolHighlights)) continue;
      return Decoration.set(
        effect.value.map((range) =>
          Decoration.mark({
            class: range.active ? "cm-symbol-reference cm-symbol-reference-active" : "cm-symbol-reference",
          }).range(range.from, range.to),
        ),
        true,
      );
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function CodeEditor({
  analyzeSource,
  documentId,
  diagramKind,
  value,
  onChange,
  onRenderPending,
  onApplyFix,
  onFormatSource,
  onCursorChange,
  selectedRange,
  visibleRange,
  revealWithoutFocus = false,
  repairRequest,
  repairHost,
  repairWorkspaceOpen,
  onOpenRepairWorkspace,
  onCloseRepairWorkspace,
  onFilterRepairCategory,
  repairCategoryFilter,
  onRepairRequestHandled,
  symbolHighlights,
  remoteParticipants,
  remoteEditFlash,
  readOnly = false,
  onRenameRequest,
  onSymbolContextMenu,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const goToLine = () => {
      if (view.current) gotoLine(view.current);
    };
    window.addEventListener("go-to-source-line", goToLine);
    return () => window.removeEventListener("go-to-source-line", goToLine);
  }, []);
  const fixPicker = useRef<HTMLDetailsElement>(null);
  const repairTrigger = useRef<HTMLButtonElement>(null);
  const view = useRef<EditorView | null>(null);
  const explanationPanel = useRef<HTMLDivElement>(null);
  const explainErrorRef = useRef<() => boolean>(() => false);
  const previewDiagnosticRef = useRef<(diagnostic: Diagnostic, synchronous?: boolean) => void>(() => {});
  const previewTooltipFixes = useCallback((diagnostic: Diagnostic) => previewDiagnosticRef.current(diagnostic), []);
  const navigateErrorRef = useRef<(direction: 1 | -1) => boolean>(() => false);
  const onChangeRef = useRef(onChange);
  const onRenderPendingRef = useRef(onRenderPending);
  /** A typed change was published to the document but the `value` prop has not caught up with it yet. */
  const unrenderedSource = useRef(false);
  /** Sources this editor reported through `onChange` that the `value` prop has not shown yet, oldest first. */
  const emittedSources = useRef<string[]>([]);
  const onApplyFixRef = useRef(onApplyFix);
  const applyingFix = useRef<string | undefined>(undefined);
  const onCursorRef = useRef(onCursorChange);
  const onRenameRef = useRef(onRenameRequest);
  const onSymbolContextMenuRef = useRef(onSymbolContextMenu);
  const synchronizingValue = useRef(false);
  const initialValue = useRef(value);
  const initialKind = useRef(diagramKind);
  const initialReadOnly = useRef(readOnly);
  const kindRef = useRef(diagramKind);
  const ownAnalyzer = useMemo(createDiagramAnalyzer, []);
  const analysisRef = useRef(analyzeSource ?? ownAnalyzer);
  analysisRef.current = analyzeSource ?? ownAnalyzer;
  const readAnalysis = useCallback((kind: DiagramKind, source: string) => {
    return analysisRef.current(kind, source);
  }, []);
  const documentIdRef = useRef(documentId);
  // Includes of the open diagram: problems are marked on the include line, and Ctrl/Cmd-click opens one.
  const activeIncludes = useActiveIncludes(documentId);
  const includesRef = useRef(activeIncludes);
  includesRef.current = activeIncludes;
  useEffect(() => {
    if (view.current) forceLinting(view.current);
  }, [activeIncludes]);
  const sourceRevision = useRef(0);
  const preferences = useEditorPreferences();
  const preferenceCompartment = useRef(new Compartment());
  const language = useRef(new Compartment());
  const editable = useRef(new Compartment());
  // Error navigation follows the analysis a frame behind typing instead of blocking the keystroke.
  const analysisTarget = useDeferredValue(useMemo(() => ({ kind: diagramKind, value }), [diagramKind, value]));
  const errors = useMemo(
    () => errorLocations(readAnalysis(analysisTarget.kind, analysisTarget.value).diagnostics),
    [analysisTarget, readAnalysis],
  );
  const [explanation, setExplanation] = useState<{
    message: string;
    guidance: string;
    line: number;
  }>();
  const [fixFilter, setFixFilter] = useState<{ keys: string[]; line: number }>();
  const [fixPickerOpen, setFixPickerOpen] = useState(false);
  const [fixFeedback, setFixFeedback] = useState("");
  const [batchHasRemainingErrors, setBatchHasRemainingErrors] = useState(false);
  const [batchFeedbackPrefix, setBatchFeedbackPrefix] = useState("");
  const [batchPreview, setBatchPreview] = useState<FixSnapshot>();
  const openRepairWorkspace = useRef(onOpenRepairWorkspace);
  openRepairWorkspace.current = onOpenRepairWorkspace;
  useEffect(() => {
    if (explanation || (fixPickerOpen && fixPicker.current?.open) || fixFeedback) openRepairWorkspace.current?.();
  }, [explanation, fixPickerOpen, fixFeedback]);
  const previousRepairWorkspaceOpen = useRef(repairWorkspaceOpen);
  useEffect(() => {
    const wasOpen = previousRepairWorkspaceOpen.current;
    previousRepairWorkspaceOpen.current = repairWorkspaceOpen;
    if (repairWorkspaceOpen === false) {
      setExplanation(undefined);
      setBatchPreview(undefined);
      setFixFeedback("");
      setBatchHasRemainingErrors(false);
      if (fixPicker.current) fixPicker.current.open = false;
      if (wasOpen)
        requestAnimationFrame(() => {
          if (
            previousRepairWorkspaceOpen.current === false &&
            (document.activeElement === document.body || host.current?.contains(document.activeElement))
          ) {
            view.current?.contentDOM.focus();
          }
        });
    }
  }, [repairWorkspaceOpen]);
  const [diagnosticPreview, setDiagnosticPreview] = useState<{ fix: DiagramQuickFix; line: number }>();
  const diagnosticPreviewPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (diagnosticPreview) diagnosticPreviewPanel.current?.focus();
  }, [diagnosticPreview]);
  const [errorAnnouncement, setErrorAnnouncement] = useState("");
  const [cursorPosition, setCursorPosition] = useState(0);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  // Quick fixes are analyzed when first read, so recording a snapshot on a keystroke costs nothing.
  const fixSnapshotFor = useCallback(
    (
      kind: DiagramKind,
      source: string,
      snapshotDocumentId: FixSnapshot["documentId"],
      revision: number,
    ): FixSnapshot => {
      let fixes: DiagramQuickFix[] | undefined;
      return {
        source,
        kind,
        documentId: snapshotDocumentId,
        revision,
        get fixes() {
          return (fixes ??= readAnalysis(kind, source).quickFixes);
        },
      };
    },
    [readAnalysis],
  );
  const [fixSnapshot, setFixSnapshot] = useState<FixSnapshot>(() => fixSnapshotFor(diagramKind, value, documentId, 0));
  const refreshFixes = useCallback(
    (kind: DiagramKind, source: string) =>
      setFixSnapshot(fixSnapshotFor(kind, source, documentIdRef.current, sourceRevision.current)),
    [fixSnapshotFor],
  );
  onChangeRef.current = onChange;
  onRenderPendingRef.current = onRenderPending;
  onApplyFixRef.current = onApplyFix;
  onCursorRef.current = onCursorChange;
  onRenameRef.current = onRenameRequest;
  onSymbolContextMenuRef.current = onSymbolContextMenu;
  kindRef.current = diagramKind;
  documentIdRef.current = documentId;

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: initialValue.current,
        extensions: [
          codeEditorSetup,
          // The app's window shortcut handler performs undo and redo; keep the browser from acting on them.
          Prec.highest(
            keymap.of(["Mod-z", "Mod-Shift-z", "Mod-y"].map((key) => ({ key, run: () => true, preventDefault: true }))),
          ),
          Prec.highest(
            keymap.of([
              // Ctrl+M is a built-in command. CodeMirror tries unshifted
              // character bindings first, so claim the shifted event explicitly.
              {
                any: (_view, event) =>
                  event.shiftKey && !event.altKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "m"
                    ? explainErrorRef.current()
                    : false,
              },
              { key: "Mod-Shift-m", run: () => explainErrorRef.current(), preventDefault: true },
              { key: "F8", run: () => navigateErrorRef.current(1), preventDefault: true },
              { key: "Shift-F8", run: () => navigateErrorRef.current(-1), preventDefault: true },
            ]),
          ),
          keymap.of([
            indentWithTab,
            {
              key: "Mod-.",
              run: () => {
                const picker = fixPicker.current;
                if (!picker) return false;
                setFixFilter(undefined);
                picker.open = true;
                flushSync(() => openRepairWorkspace.current?.());
                picker.querySelector<HTMLButtonElement>("button[data-fix-key]")?.focus();
                return true;
              },
            },
            {
              key: "F2",
              run: (currentView) => onRenameRef.current?.(currentView.state.selection.main.head) ?? false,
            },
          ]),
          symbolHighlightField,
          fixHighlightField,
          remoteParticipantField,
          remoteEditFlashField,
          visibleRangeField,
          editable.current.of([
            EditorState.readOnly.of(initialReadOnly.current),
            EditorView.editable.of(!initialReadOnly.current),
          ]),
          language.current.of(languageExtensions(initialKind.current, previewTooltipFixes, readAnalysis)),
          lintGutter(),
          linter((current) => includeEditorDiagnostics(current.state.doc, includesRef.current, includeActions()), {
            delay: 0,
          }),
          // Escape editor scroll clipping while inheriting the app's theme variables.
          tooltips({ parent: host.current.closest<HTMLElement>(".app") ?? host.current.ownerDocument.body }),
          preferenceCompartment.current.of(editorPreferenceExtensions(loadEditorPreferences())),
          EditorView.contentAttributes.of(EDITOR_CONTENT_ATTRIBUTES),
          EditorView.domEventHandlers({
            mousedown: (event, currentView) => {
              // Ctrl/Cmd-click on an include line opens the diagram it includes.
              if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
              const position = currentView.posAtCoords({ x: event.clientX, y: event.clientY });
              if (position === null) return false;
              const line = currentView.state.doc.lineAt(position);
              const include = includeAtLine(includesRef.current, line.number, line.text);
              if (!include) return false;
              const actions = includeActions();
              event.preventDefault();
              if (include.origin === "document" && actions?.openDiagram(include.label)) return true;
              actions?.notify(
                include.origin === "library"
                  ? `${include.label} is part of the bundled C4 library.`
                  : include.origin === "document"
                    ? `${include.target} isn't in this document.`
                    : `${include.label} is read from ${include.origin === "folder" ? "the folder" : "the repository"}; open it there to edit it.`,
              );
              return true;
            },
            click: (_event, currentView) => {
              const position = currentView.state.selection.main.head;
              const line = currentView.state.doc.lineAt(position);
              const selection = currentView.state.selection.main;
              onCursorRef.current(line.number, position - line.from + 1, position, selection.anchor, selection.head);
              return false;
            },
            contextmenu: (event, currentView) => {
              const position = currentView.posAtCoords({ x: event.clientX, y: event.clientY });
              if (position === null || !onSymbolContextMenuRef.current?.(position, event.clientX, event.clientY))
                return false;
              event.preventDefault();
              return true;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              sourceRevision.current++;
              setDiagnosticPreview(undefined);
              setFixFeedback("");
              setBatchHasRemainingErrors(false);
              const picker = fixPicker.current;
              const restoreEditorFocus =
                picker?.contains(document.activeElement) || explanationPanel.current?.contains(document.activeElement);
              setExplanation(undefined);
              setFixFilter(undefined);
              if (picker) picker.open = false;
              if (restoreEditorFocus) update.view.focus();
            }
            if (synchronizingValue.current) return;
            if (update.docChanged) {
              setErrorAnnouncement("");
              const source = docText(update.state.doc);
              const kind = kindRef.current;
              emittedSources.current.push(source);
              if (emittedSources.current.length > 200) emittedSources.current.splice(0, 100);
              // Typed input reaches React at default priority; see the capture listener below for why that matters.
              if (update.transactions.some((transaction) => transaction.annotation(Transaction.userEvent)))
                unrenderedSource.current = true;
              if (applyingFix.current && onApplyFixRef.current) {
                onApplyFixRef.current(source, applyingFix.current);
                // Applying a fix moves focus to the next one, so its list must be current in the same render.
                refreshFixes(kind, source);
              } else {
                onChangeRef.current(source);
                // Render the keystroke first; the quick-fix analysis runs in the transition that follows.
                startTransition(() => refreshFixes(kind, source));
              }
            }
            if (update.selectionSet || update.docChanged) {
              const position = update.state.selection.main.head;
              setCursorPosition(position);
              const line = update.state.doc.lineAt(position);
              const selection = update.state.selection.main;
              onCursorRef.current(
                line.number,
                position - line.from + 1,
                position,
                selection.anchor,
                selection.head,
                update.docChanged,
              );
            }
          }),
        ],
      }),
    });
    view.current = editor;
    return () => editor.destroy();
  }, [previewTooltipFixes, readAnalysis, refreshFixes]);

  useEffect(() => {
    view.current?.dispatch({
      effects: preferenceCompartment.current.reconfigure(editorPreferenceExtensions(preferences)),
    });
  }, [preferences]);

  useEffect(() => {
    if (!view.current) return;
    view.current.dispatch({
      effects: language.current.reconfigure(languageExtensions(diagramKind, previewTooltipFixes, readAnalysis)),
    });
    refreshFixes(diagramKind, docText(view.current.state.doc));
  }, [diagramKind, previewTooltipFixes, readAnalysis, refreshFixes]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    if (fixPicker.current) fixPicker.current.open = false;
    editor.dispatch({ effects: setFixHighlight.of(undefined) });
    refreshFixes(kindRef.current, docText(editor.state.doc));
  }, [documentId, diagramKind, readOnly, refreshFixes]);

  useEffect(() => {
    view.current?.dispatch({
      effects: editable.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
    });
  }, [readOnly]);

  useLayoutEffect(() => {
    if (unrenderedSource.current && docText(view.current?.state.doc) === value) unrenderedSource.current = false;
  }, [value]);

  // CodeMirror reports typed input from its DOM observer, outside a discrete browser event (WebKit), so React renders
  // the new source at default priority. A control outside the editor handles a discrete event first, from the
  // previous source, and its absolute write would replace the typed text. So when such an event is about to be
  // handled (capture phase runs before React's root listener) and a typed change has not rendered yet, render it
  // first. Keystrokes themselves stay at default priority.
  useEffect(() => {
    const renderPending = (event: Event) => {
      const editor = view.current;
      if (!unrenderedSource.current || !editor) return;
      if (event.target instanceof Node && host.current?.contains(event.target)) return;
      unrenderedSource.current = false;
      const source = docText(editor.state.doc);
      flushSync(() => onRenderPendingRef.current?.(source));
    };
    const types = ["pointerdown", "mousedown", "touchstart", "keydown", "focusin", "input", "change", "click"];
    for (const type of types) window.addEventListener(type, renderPending, true);
    return () => {
      for (const type of types) window.removeEventListener(type, renderPending, true);
    };
  }, []);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    // A render of an older keystroke can commit after the editor has taken newer input (Firefox under load).
    // Writing that older source back would drop the newer text and send the cursor to the start of the document.
    // A value equal to the editor means the render has caught up, so nothing reported is still pending.
    if (docText(editor.state.doc) === value) {
      emittedSources.current.length = 0;
      return;
    }
    if (isStaleEcho(emittedSources.current, value)) return;
    synchronizingValue.current = true;
    try {
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: value },
        annotations: externalSync.of(true),
      });
    } finally {
      synchronizingValue.current = false;
    }
    // The update listener above skips synchronized changes, so recompute quick fixes here. Otherwise a kind switch
    // (which runs first, against the previous document) leaves stale fixes, e.g. "Add @startwbs" on a valid WBS.
    setErrorAnnouncement("");
    setCursorPosition(editor.state.selection.main.head);
    refreshFixes(kindRef.current, value);
  }, [value, refreshFixes]);

  useEffect(() => {
    view.current?.dispatch({ effects: setVisibleRange.of(visibleRange) });
  }, [visibleRange]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || !selectedRange) return;
    const from = Math.min(selectedRange.from, editor.state.doc.length);
    const to = Math.min(selectedRange.to, editor.state.doc.length);
    editor.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
    });
    if (!revealWithoutFocus) focusEditorOrInspector(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRange]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({ effects: setSymbolHighlights.of(symbolHighlights ?? []) });
  }, [symbolHighlights]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({ effects: setRemoteParticipants.of(remoteParticipants ?? []) });
  }, [remoteParticipants]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch({
      effects: setRemoteEditFlash.of(
        remoteEditFlash
          ? {
              name: remoteEditFlash.name,
              color: remoteEditFlash.color,
              from: remoteEditFlash.range.from,
              to: remoteEditFlash.range.to,
            }
          : undefined,
      ),
    });
  }, [remoteEditFlash]);

  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(docText(view.current?.state.doc) ?? value);
      setCopyState("copied");
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = view.current ? docText(view.current.state.doc) : value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      setCopyState(copied ? "copied" : "failed");
    }
    window.setTimeout(() => setCopyState("idle"), 1600);
  };

  const explanationOpen = explanation !== undefined;
  useEffect(() => {
    if (explanationOpen && repairWorkspaceOpen !== false) explanationPanel.current?.focus();
  }, [explanationOpen, repairWorkspaceOpen]);
  useEffect(() => {
    setExplanation(undefined);
    setFixFilter(undefined);
    setFixFeedback("");
    setBatchHasRemainingErrors(false);
    setDiagnosticPreview(undefined);
  }, [documentId, diagramKind]);

  const updateExplanation = useCallback(
    (diagnostic: Diagnostic, editor: EditorView) => {
      const source = docText(editor.state.doc);
      const fixes = quickFixesForDiagram(kindRef.current, source);
      const related = relatedDiagnosticFixes(kindRef.current, source, diagnostic, fixes);
      const guidance =
        manualErrorGuidance(kindRef.current, diagnostic, fixes) ??
        (related.length === 0
          ? "Review the highlighted source and edit it to address this diagnostic."
          : readOnly
            ? "This document is read-only. A suggested correction is available when editing is enabled."
            : "Suggested corrections are shown below. Compare the changes before applying one.");
      setExplanation({
        message: diagnostic.message,
        guidance,
        line: editor.state.doc.lineAt(diagnostic.from).number,
      });
      if (related.length && !readOnly && fixPicker.current) {
        setFixFilter({
          keys: related.map((fix) => `${fix.from}:${fix.to}:${fix.replacement}`),
          line: editor.state.doc.lineAt(diagnostic.from).number,
        });
        fixPicker.current.open = true;
      } else {
        setFixFilter(undefined);
        if (fixPicker.current) fixPicker.current.open = false;
      }
      return related;
    },
    [readOnly],
  );

  const explainError = () => {
    const editor = view.current;
    if (!editor) return false;
    const source = docText(editor.state.doc);
    const diagnostics = errorLocations(diagnosticsForDiagram(kindRef.current, source));
    const position = editor.state.selection.main.head;
    const diagnostic =
      diagnostics.find((item) => item.from <= position && item.to >= position) ??
      diagnostics.find((item) => item.from > position) ??
      diagnostics[0];
    if (!diagnostic) return false;
    if (fixPicker.current) fixPicker.current.open = false;
    editor.dispatch({
      selection: { anchor: diagnostic.from },
      effects: EditorView.scrollIntoView(diagnostic.from, { y: "nearest" }),
    });
    updateExplanation(diagnostic, editor);
    explanationPanel.current?.focus();
    return true;
  };
  explainErrorRef.current = explainError;
  useEffect(() => {
    if (!explanationPanel.current && fixPicker.current?.open)
      fixPicker.current.querySelector<HTMLButtonElement>("button[data-fix-key]")?.focus();
  }, [fixFilter]);
  const closeExplanation = () => {
    if (fixPicker.current) fixPicker.current.open = false;
    setExplanation(undefined);
    view.current?.focus();
  };
  previewDiagnosticRef.current = (diagnostic, synchronous = true) => {
    const editor = view.current;
    if (!editor || readOnly) return;
    const related = updateExplanation(diagnostic, editor);
    if (!related.length || !fixPicker.current) return;
    editor.dispatch({ selection: { anchor: diagnostic.from } });
    setExplanation(undefined);
    setFixFilter({
      keys: related.map((fix) => `${fix.from}:${fix.to}:${fix.replacement}`),
      line: editor.state.doc.lineAt(diagnostic.from).number,
    });
    fixPicker.current.open = true;
    if (synchronous) flushSync(() => openRepairWorkspace.current?.());
    else openRepairWorkspace.current?.();
    fixPicker.current.querySelector<HTMLButtonElement>("button[data-fix-key]")?.focus();
  };

  const handledRepairRequest = useRef<SourceRepairRequest | undefined>(undefined);
  useEffect(() => {
    const editor = view.current;
    if (!editor || !repairRequest || handledRepairRequest.current === repairRequest) return;
    handledRepairRequest.current = repairRequest;
    onRepairRequestHandled?.();
    if (
      repairRequest.documentId !== documentId ||
      repairRequest.kind !== diagramKind ||
      repairRequest.source !== docText(editor.state.doc)
    )
      return;
    if (repairRequest.diagnostic) {
      const diagnostic = diagnosticsForDiagram(diagramKind, repairRequest.source).find(
        (item) =>
          item.from === repairRequest.diagnostic?.from &&
          item.to === repairRequest.diagnostic.to &&
          item.message === repairRequest.diagnostic.message,
      );
      if (!diagnostic) return;
      if (repairRequest.previewFixes) {
        if (!readOnly) previewDiagnosticRef.current(diagnostic, false);
        return;
      }
      if (fixPicker.current) fixPicker.current.open = false;
      editor.dispatch({
        selection: { anchor: diagnostic.from },
        effects: EditorView.scrollIntoView(diagnostic.from, { y: "center" }),
      });
      updateExplanation(diagnostic, editor);
      explanationPanel.current?.focus();
    } else if (repairRequest.fix && !readOnly) {
      const fix = quickFixesForDiagram(diagramKind, repairRequest.source).find(
        (item) =>
          item.from === repairRequest.fix?.from &&
          item.to === repairRequest.fix.to &&
          item.replacement === repairRequest.fix.replacement,
      );
      if (!fix || !fixPicker.current) return;
      setExplanation(undefined);
      editor.dispatch({
        selection: { anchor: fix.from },
        effects: EditorView.scrollIntoView(fix.from, { y: "center" }),
      });
      setFixFilter({
        keys: [`${fix.from}:${fix.to}:${fix.replacement}`],
        line: editor.state.doc.lineAt(fix.from).number,
      });
      fixPicker.current.open = true;
    }
  }, [repairRequest, documentId, diagramKind, readOnly, onRepairRequestHandled, updateExplanation]);

  const applyQuickFix = (fix: DiagramQuickFix, batch?: readonly DiagramQuickFix[]) => {
    const editor = view.current;
    if (!editor || readOnly) return;
    if (
      !(batch ?? [fix]).every((item) =>
        isCurrentFix(
          fixSnapshot,
          {
            source: docText(editor.state.doc),
            kind: kindRef.current,
            documentId: documentIdRef.current,
            revision: sourceRevision.current,
          },
          item,
        ),
      )
    ) {
      if (fixPicker.current) fixPicker.current.open = false;
      editor.dispatch({ effects: setFixHighlight.of(undefined) });
      refreshFixes(kindRef.current, docText(editor.state.doc));
      editor.focus();
      return;
    }
    if (fixPicker.current) fixPicker.current.open = false;
    setBatchPreview(undefined);
    const line = editor.state.doc.lineAt(fix.from).number;
    applyingFix.current = fix.label ?? fix.message;
    try {
      editor.dispatch({
        annotations: isolateHistory.of("full"),
        changes: batch
          ? batch.map((item) => ({ from: item.from, to: item.to, insert: item.replacement }))
          : { from: fix.from, to: fix.to, insert: fix.replacement },
        selection: { anchor: batch ? 0 : fix.from + fix.replacement.length },
      });
    } finally {
      applyingFix.current = undefined;
    }
    const diagnostics = diagnosticsForDiagram(kindRef.current, docText(editor.state.doc));
    const remaining = diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
    const result = batch
      ? remainingRepairSummary(
          kindRef.current,
          docText(editor.state.doc),
          diagnostics,
          quickFixesForDiagram(kindRef.current, docText(editor.state.doc)),
        )
      : remaining === 0
        ? "No errors remain."
        : `${remaining} ${remaining === 1 ? "error remains" : "errors remain"}.`;
    const feedback = `Applied “${fix.label ?? fix.message}” on line ${line}. ${result} Undo: Ctrl/⌘ + Z.`;
    setBatchFeedbackPrefix(
      `Applied “${fix.label ?? fix.message}” on line ${line}. ${remaining} ${remaining === 1 ? "error remains" : "errors remain"}: `,
    );
    setFixFeedback(feedback);
    setBatchHasRemainingErrors(Boolean(batch || repairCategoryFilter) && remaining > 0);
    setErrorAnnouncement(feedback);
    if (repairHost) {
      const next = nextRepairDiagnostic(
        repairCategoryFilter
          ? diagnostics.filter(
              (item) =>
                repairCategory(
                  kindRef.current,
                  docText(editor.state.doc),
                  item,
                  quickFixesForDiagram(kindRef.current, docText(editor.state.doc)),
                ) === repairCategoryFilter,
            )
          : diagnostics,
        fix.from,
      );
      if (next) {
        editor.dispatch({
          selection: { anchor: next.from },
          effects: EditorView.scrollIntoView(next.from, { y: "nearest" }),
        });
        let related: DiagramQuickFix[] = [];
        flushSync(() => {
          related = updateExplanation(next, editor);
          if (related.length)
            setFixFilter({
              keys: related.map((item) => `${item.from}:${item.to}:${item.replacement}`),
              line: editor.state.doc.lineAt(next.from).number,
            });
        });
        if (related.length && fixPicker.current) {
          fixPicker.current.open = true;
          fixPicker.current.querySelector<HTMLButtonElement>("button[data-fix-key]")?.focus();
        } else explanationPanel.current?.focus();
        return;
      }
    }
    editor.focus();
  };

  const goToNextRepair = () => {
    const editor = view.current;
    if (!editor) return;
    const source = docText(editor.state.doc);
    const fixes = quickFixesForDiagram(kindRef.current, source);
    const candidates = diagnosticsForDiagram(kindRef.current, source).filter(
      (item) =>
        item.severity === "error" &&
        (!repairCategoryFilter || repairCategory(kindRef.current, source, item, fixes) === repairCategoryFilter),
    );
    const locations = errorLocations(candidates);
    const next = locations[nextErrorIndex(locations, editor.state.selection.main.head, 1)];
    if (!next) return;
    editor.dispatch({
      selection: { anchor: next.from },
      effects: EditorView.scrollIntoView(next.from, { y: "nearest" }),
    });
    flushSync(() => updateExplanation(next, editor));
    explanationPanel.current?.focus();
  };

  const navigateError = (direction: 1 | -1) => {
    const editor = view.current;
    if (!editor) return false;
    const currentErrors = errorLocations(diagnosticsForDiagram(kindRef.current, docText(editor.state.doc)));
    const index = nextErrorIndex(currentErrors, editor.state.selection.main.head, direction);
    const error = currentErrors[index];
    if (!error) return false;
    if (fixPicker.current) fixPicker.current.open = false;
    editor.dispatch({
      selection: { anchor: error.from },
      effects: [setFixHighlight.of(undefined), EditorView.scrollIntoView(error.from, { y: "center" })],
    });
    if (explanationOpen) updateExplanation(error, editor);
    if (!explanationPanel.current?.contains(document.activeElement)) editor.focus();
    setErrorAnnouncement(
      `Error ${index + 1} of ${currentErrors.length}, line ${editor.state.doc.lineAt(error.from).number}: ${error.message}`,
    );
    return true;
  };
  navigateErrorRef.current = navigateError;

  const quickFixes =
    fixSnapshot.kind === diagramKind &&
    fixSnapshot.documentId === documentId &&
    fixSnapshot.source === (docText(view.current?.state.doc) ?? value) &&
    fixSnapshot.revision === sourceRevision.current
      ? fixSnapshot.fixes
      : [];
  const safeBatch = useMemo(
    () =>
      repairHost && repairWorkspaceOpen && !readOnly
        ? safeFixBatch(fixSnapshot.kind, fixSnapshot.source, fixSnapshot.fixes)
        : { fixes: [], source: fixSnapshot.source },
    [fixSnapshot, repairHost, repairWorkspaceOpen, readOnly],
  );
  const repairCounts = useMemo(() => {
    const counts = { choice: 0, review: 0, manual: 0 };
    if (batchHasRemainingErrors)
      for (const item of diagnosticsForDiagram(fixSnapshot.kind, fixSnapshot.source)) {
        const category = repairCategory(fixSnapshot.kind, fixSnapshot.source, item, fixSnapshot.fixes);
        if (category) counts[category]++;
      }
    return counts;
  }, [fixSnapshot, batchHasRemainingErrors]);
  const batchCurrent = batchPreview === fixSnapshot && quickFixes.length > 0;
  const batchPanel = useRef<HTMLDivElement>(null);
  const batchTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (batchCurrent) batchPanel.current?.focus();
  }, [batchCurrent]);
  const relationshipRepair = quickFixes.length === 1 && quickFixes[0]?.message.startsWith("Repair ");
  const previewSource = view.current ? docText(view.current.state.doc) : value;
  const fixOutcomes = useMemo(() => {
    if (!fixPickerOpen) return new Map<DiagramQuickFix, ReturnType<typeof sourceFixOutcome>>();
    const before = diagnosticsForDiagram(fixSnapshot.kind, fixSnapshot.source);
    return new Map(
      fixSnapshot.fixes.map((fix) => {
        const candidate = fixSnapshot.source.slice(0, fix.from) + fix.replacement + fixSnapshot.source.slice(fix.to);
        return [
          fix,
          sourceFixOutcome(fixSnapshot.source, fix, before, diagnosticsForDiagram(fixSnapshot.kind, candidate)),
        ];
      }),
    );
  }, [fixSnapshot, fixPickerOpen]);
  const fixGroups = new Map<string, DiagramQuickFix[]>();
  for (const fix of quickFixes) {
    const key = fix.choiceGroup ?? `${fix.from}:${fix.to}:${fix.message}`;
    const group = fixGroups.get(key) ?? [];
    group.push(fix);
    fixGroups.set(key, group);
  }

  const cursorLine = view.current?.state.doc.lineAt(Math.min(cursorPosition, previewSource.length));
  const onCursorLine = (fix: DiagramQuickFix) => cursorLine && fix.from <= cursorLine.to && fix.to >= cursorLine.from;
  const visibleGroups = [...fixGroups.values()].filter(
    (group) => !fixFilter || group.some((fix) => fixFilter.keys.includes(`${fix.from}:${fix.to}:${fix.replacement}`)),
  );
  const visibleFixCount = visibleGroups.reduce((count, group) => count + group.length, 0);
  const orderedGroups = visibleGroups.sort(
    (left, right) => Number(right.some(onCursorLine)) - Number(left.some(onCursorLine)),
  );
  const highlightFix = (fix?: DiagramQuickFix) => {
    const editor = view.current;
    if (!editor) return;
    if (
      fix &&
      !isCurrentFix(
        fixSnapshot,
        {
          source: docText(editor.state.doc),
          kind: kindRef.current,
          documentId: documentIdRef.current,
          revision: sourceRevision.current,
        },
        fix,
      )
    )
      return;
    editor.dispatch({ effects: setFixHighlight.of(fix && { from: fix.from, to: fix.to }) });
    if (fix) editor.dispatch({ effects: EditorView.scrollIntoView(fix.from, { y: "nearest" }) });
  };

  const renderRepair = (content: React.ReactNode) => (repairHost ? createPortal(content, repairHost) : content);
  const fixPickerContent = (
    <details
      className="source-fixes"
      ref={fixPicker}
      onToggle={(event) => {
        setFixPickerOpen(event.currentTarget.open);
        if (!event.currentTarget.open) {
          setDiagnosticPreview(undefined);
          highlightFix();
          setFixFilter(undefined);
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) highlightFix();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = false;
          highlightFix();
          if (repairHost && onCloseRepairWorkspace) onCloseRepairWorkspace();
          else view.current?.focus();
          return;
        }
        if (event.key === "Tab") {
          const target = event.target as HTMLElement;
          const row = target.closest("li");
          const preview = row?.querySelector<HTMLElement>(".source-fix-full-preview summary");
          const apply = row?.querySelector<HTMLButtonElement>("button");
          if ((!event.shiftKey && target === apply && preview) || (event.shiftKey && target === preview)) {
            event.preventDefault();
            (event.shiftKey ? apply : preview)?.focus();
          }
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-fix-key]")];
        const index = buttons.indexOf(event.target as HTMLButtonElement);
        if (index < 0) return;
        event.preventDefault();
        event.stopPropagation();
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      }}
    >
      <summary
        aria-label={repairHost ? "Suggested fixes" : "Show source fix suggestions"}
        title="Ctrl/⌘ + . opens fixes; arrows choose, Enter applies, Tab reaches previews, Escape closes"
      >
        {relationshipRepair
          ? "Repair relationships"
          : `Fix issue${fixFilter ? ` (${visibleFixCount} of ${quickFixes.length})` : quickFixes.length > 1 ? ` (${quickFixes.length})` : ""}`}
      </summary>
      <ul aria-label="Source fix suggestions">
        {fixFilter && (
          <li>
            <p>Fixes for line {fixFilter.line}</p>
            <button
              type="button"
              onClick={() => {
                flushSync(() => setFixFilter(undefined));
                fixPicker.current?.querySelector<HTMLButtonElement>("button[data-fix-key]")?.focus();
              }}
            >
              Show all fixes ({quickFixes.length})
            </button>
          </li>
        )}
        {orderedGroups.flatMap((group) =>
          group.map((fix, index) => {
            const preview = sourceFixPreview(previewSource, fix);
            const outcome = fixOutcomes.get(fix);
            return (
              <li
                key={`${fix.choiceGroup ?? fix.message}:${fix.from}:${fix.to}:${fix.replacement}:${index}`}
                onFocus={() => highlightFix(fix)}
                onMouseEnter={() => highlightFix(fix)}
                onMouseLeave={(event) => {
                  if (!event.currentTarget.contains(document.activeElement)) highlightFix();
                }}
              >
                {group.length > 1 && index === 0 && (
                  <p role="note">Choose one of {group.length} alternatives. Compare the changes before applying.</p>
                )}
                <p className="source-fix-title">
                  Line {preview.line}: {fix.label ?? fix.message}
                  {onCursorLine(fix) ? " (current line)" : ""}
                </p>
                <button
                  type="button"
                  data-fix-key={`${fix.from}:${fix.to}:${fix.replacement}`}
                  aria-label={`Apply fix · Line ${preview.line}: ${fix.label ?? fix.message}${onCursorLine(fix) ? " (current line)" : ""}`}
                  onClick={() => applyQuickFix(fix)}
                >
                  <span className="source-fix-apply">Apply</span>
                  <span className="source-fix-detail">
                    {" "}
                    fix · Line {preview.line}: {fix.label ?? fix.message}
                    {onCursorLine(fix) ? " (current line)" : ""}
                  </span>
                </button>
                <div className="source-fix-change-preview">
                  {(group.length > 1 || preview.expandable) && (
                    <span>
                      Before: <del>{preview.compactBefore.trim() || "(empty line)"}</del>
                    </span>
                  )}
                  {(group.length > 1 || preview.expandable) && <span>After:</span>}
                  <code>{preview.compactAfter.trim() || "Remove this text"}</code>
                  {outcome && (
                    <span className={outcome.needsReview ? "source-fix-outcome needs-review" : "source-fix-outcome"}>
                      Expected result: {outcome.message}
                    </span>
                  )}
                </div>
                {outcome?.introducedDetails.map((item, index) => (
                  <button
                    type="button"
                    className="source-fix-new-diagnostic"
                    key={index}
                    onClick={() => setDiagnosticPreview({ fix, line: item.line })}
                  >
                    New {item.severity} on line {item.line}: {item.message}
                  </button>
                ))}
                {diagnosticPreview?.fix === fix && (
                  <div
                    className="source-fix-diagnostic-preview"
                    role="region"
                    aria-label={`Proposed source for diagnostic on line ${diagnosticPreview.line}`}
                    tabIndex={-1}
                    ref={diagnosticPreviewPanel}
                  >
                    <strong>Proposed source · line {diagnosticPreview.line}</strong>
                    <pre>
                      {sourceFixDiagnosticPreview(previewSource, fix, diagnosticPreview.line).map((line) =>
                        line.highlighted ? (
                          <mark key={line.number}>
                            {line.number}: {line.text || " "}
                            {"\n"}
                          </mark>
                        ) : (
                          <span key={line.number}>
                            {line.number}: {line.text}
                            {"\n"}
                          </span>
                        ),
                      )}
                    </pre>
                  </div>
                )}
                {preview.expandable && (
                  <details className="source-fix-full-preview">
                    <summary>Show full change</summary>
                    <strong>Before</strong>
                    <pre>{preview.before || "(empty line)"}</pre>
                    <strong>After</strong>
                    <pre>{preview.after || "(removed)"}</pre>
                  </details>
                )}
              </li>
            );
          }),
        )}
      </ul>
    </details>
  );

  const batchContent =
    repairHost && !readOnly && quickFixes.length > 0 && safeBatch.fixes.length > 1
      ? renderRepair(
          <div className="source-safe-fixes">
            {!batchCurrent ? (
              <button type="button" ref={batchTrigger} onClick={() => setBatchPreview(fixSnapshot)}>
                Apply safe fixes ({safeBatch.fixes.length})
              </button>
            ) : (
              <div role="region" aria-label="Safe fixes preview" tabIndex={-1} ref={batchPanel}>
                <strong>Review {safeBatch.fixes.length} safe fixes</strong>
                <p>Alternatives and overlapping edits are excluded. One Undo restores the original source.</p>
                {safeBatch.fixes.map((fix) => {
                  const preview = sourceFixPreview(previewSource, fix);
                  return (
                    <div key={`${fix.from}:${fix.to}`}>
                      <strong>
                        Line {preview.line}: {fix.label ?? fix.message}
                      </strong>
                      <pre>
                        Before: {preview.compactBefore}
                        {"\n"}After: {preview.compactAfter}
                      </pre>
                    </div>
                  );
                })}
                <details>
                  <summary>Combined proposed source</summary>
                  <pre>{safeBatch.source}</pre>
                </details>
                <button
                  type="button"
                  onClick={() =>
                    applyQuickFix(
                      {
                        from: 0,
                        to: previewSource.length,
                        replacement: safeBatch.source,
                        message: `Apply ${safeBatch.fixes.length} safe fixes`,
                      },
                      safeBatch.fixes,
                    )
                  }
                >
                  Apply {safeBatch.fixes.length} safe fixes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    flushSync(() => setBatchPreview(undefined));
                    batchTrigger.current?.focus();
                  }}
                >
                  Cancel safe fixes
                </button>
              </div>
            )}
          </div>,
        )
      : null;

  return (
    <section id="editor" className="editor-pane" aria-label="Code editor section">
      {batchContent}
      <div className="editor-actions">
        {/* Error navigation only appears while the source has errors; the status bar covers the no-issues state. */}
        {errors.length > 0 && (
          <>
            <button
              type="button"
              aria-label="Previous error"
              title="Previous error (Shift+F8)"
              onClick={() => navigateError(-1)}
            >
              ↑
            </button>
            <button type="button" aria-label="Next error" title="Next error (F8)" onClick={() => navigateError(1)}>
              ↓
            </button>
            <button
              type="button"
              aria-label="Explain error"
              title="Explain error (Ctrl/⌘ + Shift + M)"
              onClick={explainError}
            >
              ?
            </button>
          </>
        )}
        <span className="source-error-announcement" role="status">
          {errorAnnouncement}
        </span>
        {quickFixes.length > 0 && !readOnly && repairHost && (
          <button
            type="button"
            aria-label="Show source fix suggestions"
            ref={repairTrigger}
            onClick={() => {
              setFixFilter(undefined);
              flushSync(() => openRepairWorkspace.current?.());
              if (fixPicker.current) {
                fixPicker.current.open = true;
                fixPicker.current.querySelector<HTMLButtonElement>("button[data-fix-key]")?.focus();
              }
            }}
          >
            Fix issue{quickFixes.length > 1 ? ` (${quickFixes.length})` : ""}
          </button>
        )}
        {quickFixes.length > 0 && !readOnly && renderRepair(fixPickerContent)}
        {onFormatSource && <FormatSourceButton kind={diagramKind} readOnly={!!readOnly} onClick={onFormatSource} />}
        <button type="button" onClick={() => void copySource()}>
          {copyState === "copied" ? "Copied!" : copyState === "failed" ? "Copy failed" : "Copy code"}
        </button>
      </div>
      <div className="editor-host" ref={host} {...EDITOR_HOST_PROPS} data-inspector-trigger />
      {fixFeedback &&
        renderRepair(
          <div className="source-fix-feedback">
            {batchHasRemainingErrors && onFilterRepairCategory ? (
              <p role="group" aria-label="Filter remaining errors">
                {batchFeedbackPrefix}
                {(["choice", "review", "manual"] as const)
                  .filter((category) => repairCounts[category] > 0)
                  .map((category, index) => (
                    <span key={category}>
                      {index > 0 && ", "}
                      <button
                        type="button"
                        onClick={() => {
                          setExplanation(undefined);
                          if (fixPicker.current) fixPicker.current.open = false;
                          onFilterRepairCategory(category);
                        }}
                      >
                        {repairCounts[category]} {repairCounts[category] === 1 ? "needs" : "need"}{" "}
                        {category === "choice" ? "a choice" : category === "manual" ? "manual editing" : "review"}
                      </button>
                    </span>
                  ))}
                . Undo: Ctrl/⌘ + Z.
              </p>
            ) : (
              <p>{fixFeedback}</p>
            )}
            {batchHasRemainingErrors && repairCategoryFilter && repairCounts[repairCategoryFilter] === 0 && (
              <p role="status">No errors remain in this group. Choose another group above.</p>
            )}
            {batchHasRemainingErrors &&
              errors.length > 0 &&
              repairHost &&
              (!repairCategoryFilter || repairCounts[repairCategoryFilter] > 0) && (
                <button type="button" onClick={goToNextRepair}>
                  Go to next error
                </button>
              )}
          </div>,
        )}
      {explanation &&
        renderRepair(
          <div
            className="source-error-explanation"
            role="region"
            aria-label="Error explanation"
            tabIndex={-1}
            ref={explanationPanel}
            onKeyDown={(event) => {
              if (event.key === "F8") {
                event.preventDefault();
                event.stopPropagation();
                navigateError(event.shiftKey ? -1 : 1);
                return;
              }
              if (event.key === "Tab" && event.target === event.currentTarget && !event.shiftKey) {
                event.preventDefault();
                (fixPicker.current?.open
                  ? fixPicker.current.querySelector<HTMLButtonElement>("button[data-fix-key]")
                  : event.currentTarget.querySelector<HTMLButtonElement>("button")
                )?.focus();
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                if (repairHost && onCloseRepairWorkspace) {
                  if (fixPicker.current) fixPicker.current.open = false;
                  setExplanation(undefined);
                  onCloseRepairWorkspace();
                } else closeExplanation();
              }
            }}
          >
            <button type="button" aria-label="Close error explanation" onClick={closeExplanation}>
              ×
            </button>
            <strong>
              Line {explanation.line}: {explanation.message}
            </strong>
            <p>{explanation.guidance}</p>
          </div>,
        )}
    </section>
  );
}
