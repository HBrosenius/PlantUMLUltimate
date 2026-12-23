import { validateGeneratedSource } from "./generated-source-validation";
import { ReviewPanel } from "./ReviewPanel";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { DocumentVersion } from "./workspace-storage";
import { useDialogFocus } from "./use-dialog-focus";
import { useRenderer } from "./render/use-renderer";
import { sanitizeSvg } from "./render/sanitize-svg";
import type { DiagramKind } from "./model";
import {
  applyReviewGroups,
  buildReviewGroups,
  createReviewReport,
  detectDiagramKind,
  redetectDiagramKind,
  diffVersionSources,
  hunksOf,
  createUnifiedPatch,
  hasSemanticReview,
  isSelectableGroup,
  type ReviewTarget,
} from "@plantuml-studio/review-core";
import { findRelationshipShapes } from "./review-relationship-highlight";
import { useDiagramNavigation } from "./useDiagramNavigation";
import { findTextRun } from "./tree-preview/find-text-run";
import { findBoardItem } from "./features/kanban/find-board-item";
import { addCanonicalGanttOverlay } from "./render/canonical-gantt-overlay";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { colorOrFallback } from "./safe-css-color";

const MAX_REVIEW_IMPORT_BYTES = 5 * 1024 * 1024;

type ReviewHighlight = {
  target: ReviewTarget;
  state: "added" | "removed" | "modified";
};

function download(content: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function versionTitle(version: DocumentVersion): string {
  if (!version.label?.trim() && version.reason === "collaboration" && version.author)
    return `Changes by ${version.author.name} · ${new Date(version.createdAt).toLocaleString()}`;
  return (
    version.label?.trim() || `${version.reason.replaceAll("-", " ")} · ${new Date(version.createdAt).toLocaleString()}`
  );
}

export function VersionHistoryDialog({
  versions,
  currentSource,
  onCreate,
  onRestore,
  onUpdate,
  onDelete,
  baselineVersionId,
  onSetBaseline,
  diagramKind,
  fileName,
  onApplyReview,
  readOnly = false,
  onClose,
}: {
  versions: readonly DocumentVersion[];
  currentSource: string;
  onCreate(label: string): Promise<DocumentVersion>;
  onRestore(version: DocumentVersion): Promise<void>;
  onUpdate(version: DocumentVersion, patch: { label?: string; pinned?: boolean }): Promise<void>;
  onDelete(version: DocumentVersion): Promise<void>;
  baselineVersionId?: string | undefined;
  onSetBaseline(version?: DocumentVersion): Promise<void>;
  diagramKind: DiagramKind;
  fileName: string;
  readOnly?: boolean;
  onApplyReview(source: string, expectedSource: string): Promise<boolean>;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const diffElement = useRef<HTMLDivElement>(null);
  const baseImportInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const hiddenGroupIds = useRef<Set<string>>(new Set());
  useDialogFocus(dialog, onClose);
  const [selectedId, setSelectedId] = useState(versions[0]?.id ?? "");
  const [compareId, setCompareId] = useState("current");
  const [label, setLabel] = useState("");
  const [editLabel, setEditLabel] = useState("");
  const [changesOnly, setChangesOnly] = useState(false);
  const [changeIndex, setChangeIndex] = useState(0);
  const [comparisonView, setComparisonView] = useState<"semantic" | "source" | "rendered">(
    hasSemanticReview(diagramKind) ? "semantic" : "source",
  );
  const [creating, setCreating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set());
  const [activeGroupId, setActiveGroupId] = useState<string>();
  const [visibleGroupIds, setVisibleGroupIds] = useState<Set<string>>(new Set());
  const [importedBase, setImportedBase] = useState<{ name: string; source: string }>();
  const [importedComparison, setImportedComparison] = useState<{ name: string; source: string }>();
  const [importError, setImportError] = useState("");
  const selected = versions.find((version) => version.id === selectedId) ?? versions[0];
  const compare = versions.find((version) => version.id === compareId);
  // A fresh document has one automatic "Initial version" that equals the working copy: nothing to compare, rename,
  // pin or delete yet. Importing a file brings the comparison back.
  const onlyInitialVersion =
    versions.length === 1 &&
    versions[0]!.reason === "opened" &&
    versions[0]!.source === currentSource &&
    !importedBase &&
    !importedComparison;
  const rightSource =
    compareId === "imported" ? (importedComparison?.source ?? currentSource) : (compare?.source ?? currentSource);
  const leftSource =
    importedBase?.source ?? (compareId === "imported" ? currentSource : (selected?.source ?? currentSource));
  const canApplyReview =
    !readOnly && (leftSource === currentSource || (!importedBase && rightSource === currentSource));
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [applyError, setApplyError] = useState("");
  const layoutEngine =
    /^\s*@startgantt\b/im.test(leftSource) && /^\s*@startgantt\b/im.test(rightSource) ? "native" : "graphviz";
  const leftRendered = useRenderer(leftSource, comparisonView === "rendered", layoutEngine);
  const rightRendered = useRenderer(rightSource, comparisonView === "rendered", layoutEngine);
  const diff = useMemo(() => diffVersionSources(leftSource, rightSource), [leftSource, rightSource]);
  const reviewGroups = useMemo(
    () => buildReviewGroups(leftSource, rightSource, diagramKind),
    [diagramKind, leftSource, rightSource],
  );
  const reviewedSource = useMemo(
    () => applyReviewGroups(leftSource, reviewGroups, selectedGroups),
    [leftSource, reviewGroups, selectedGroups],
  );
  const selectionValidation = useMemo(
    () => validateGeneratedSource(diagramKind, currentSource, reviewedSource),
    [diagramKind, currentSource, reviewedSource],
  );
  const requiresReplacement = leftSource !== currentSource && reviewedSource !== currentSource;
  const visibleDiff = useMemo(
    () => (changesOnly ? diff.filter((line) => line.kind !== "equal") : diff),
    [changesOnly, diff],
  );
  const rowChangeIndices = useMemo(() => {
    let next = 0;
    return visibleDiff.map((line) => (line.kind === "equal" ? undefined : next++));
  }, [visibleDiff]);
  const changeCount = rowChangeIndices.filter((index) => index !== undefined).length;
  const diffGroupIds = useMemo(() => {
    const leftGroups = new Map<number, string>();
    const rightGroups = new Map<number, string>();
    for (const group of reviewGroups)
      for (const hunk of hunksOf(group)) {
        for (let line = hunk.startLeft; line < hunk.startLeft + hunk.deleteCount; line += 1)
          leftGroups.set(line, group.id);
        for (let line = hunk.startRight; line < hunk.startRight + hunk.replacement.length; line += 1)
          rightGroups.set(line, group.id);
      }
    return visibleDiff.map((line) => {
      if (line.kind === "removed" && line.leftNumber !== undefined) return leftGroups.get(line.leftNumber - 1);
      if (line.kind === "added" && line.rightNumber !== undefined) return rightGroups.get(line.rightNumber - 1);
      return undefined;
    });
  }, [reviewGroups, visibleDiff]);
  useEffect(() => {
    setEditLabel(selected?.label ?? "");
    setChangeIndex(0);
    setSelectedGroups(new Set());
    setReplaceConfirmed(false);
    setApplyError("");
    setVisibleGroupIds(new Set());
    hiddenGroupIds.current = new Set();
    setActiveGroupId(reviewGroups[0]?.id);
  }, [compareId, importedBase?.source, importedComparison?.source, reviewGroups, selected?.id, selected?.label]);
  const scrollToReviewGroup = (groupId: string) => {
    window.setTimeout(() => {
      diffElement.current
        ?.querySelector<HTMLElement>(`[data-review-group-id="${groupId}"]`)
        ?.scrollIntoView({ block: "center" });
    });
  };
  const showReviewGroupInSource = (groupId: string) => {
    setActiveGroupId(groupId);
    setComparisonView("source");
    scrollToReviewGroup(groupId);
  };
  const showReviewGroupInDiagram = (groupId: string) => {
    setActiveGroupId(groupId);
    setVisibleGroupIds((current) => {
      if (current.has(groupId) && current.size > 1) return new Set([groupId]);
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
    setComparisonView("rendered");
  };
  const visibleReviewGroups = reviewGroups.filter((group) => visibleGroupIds.has(group.id));
  const showAllReviewGroupsInDiagram = () => {
    const next = new Set(reviewGroups.filter(isSelectableGroup).map((group) => group.id));
    hiddenGroupIds.current = next;
    setVisibleGroupIds(next);
    setComparisonView("rendered");
  };
  const toggleRenderedHighlights = () => {
    if (visibleGroupIds.size) {
      hiddenGroupIds.current = new Set(visibleGroupIds);
      setVisibleGroupIds(new Set());
      return;
    }
    setVisibleGroupIds(new Set(hiddenGroupIds.current));
  };
  const moveToReviewGroup = (direction: -1 | 1) => {
    if (!reviewGroups.length) return;
    const currentIndex = reviewGroups.findIndex((group) => group.id === activeGroupId);
    const nextIndex = (Math.max(currentIndex, 0) + direction + reviewGroups.length) % reviewGroups.length;
    const nextId = reviewGroups[nextIndex]!.id;
    setActiveGroupId(nextId);
    scrollToReviewGroup(nextId);
  };
  const moveToChange = (direction: -1 | 1) => {
    if (!changeCount) return;
    const next = (changeIndex + direction + changeCount) % changeCount;
    setChangeIndex(next);
    window.setTimeout(() => {
      diffElement.current
        ?.querySelector<HTMLElement>(`[data-change-index="${next}"]`)
        ?.scrollIntoView({ block: "center" });
    });
  };
  const readReviewImport = async (file: File) => {
    setImportError("");
    if (file.size > MAX_REVIEW_IMPORT_BYTES) {
      setImportError("Choose a PlantUML file smaller than 5 MB.");
      return undefined;
    }
    try {
      const source = await file.text();
      const importedKind = detectDiagramKind(source) && redetectDiagramKind(diagramKind, source);
      if (!importedKind) {
        setImportError("This file does not contain a recognized PlantUML diagram.");
        return undefined;
      }
      if (importedKind !== diagramKind) {
        setImportError(`This ${importedKind} diagram cannot be reviewed against the current ${diagramKind} diagram.`);
        return undefined;
      }
      return { name: file.name, source };
    } catch {
      setImportError("The selected file could not be read.");
      return undefined;
    }
  };
  const importBase = async (file: File) => {
    const imported = await readReviewImport(file);
    if (imported) setImportedBase(imported);
  };
  const importComparison = async (file: File) => {
    const imported = await readReviewImport(file);
    if (imported) {
      setImportedComparison(imported);
      setCompareId("imported");
    }
  };

  return (
    <div className="modal-backdrop version-history-backdrop" role="presentation">
      <div ref={dialog} className="version-history-dialog" role="dialog" aria-modal="true" aria-label="Version history">
        <header>
          <div className="version-history-title">
            <h2>Version history</h2>
            <p>Compare, review, and restore saved checkpoints.</p>
          </div>
          <button
            type="button"
            className="version-history-close"
            onClick={onClose}
            aria-label="Close version history"
            disabled={creating}
          >
            ×
          </button>
        </header>
        <div className="version-history-body">
          <aside aria-label="Versions">
            <div className="version-sidebar-header">
              <strong>Saved versions</strong>
              <span>{versions.length}</span>
            </div>
            <div className="version-create">
              <input
                aria-label="New version name"
                placeholder="Version name (optional)"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
              />
              <button
                type="button"
                aria-label="Create version"
                disabled={creating}
                onClick={() => {
                  setCreating(true);
                  void onCreate(label)
                    .then((version) => {
                      setSelectedId(version.id);
                      setLabel("");
                    })
                    .finally(() => setCreating(false));
                }}
              >
                {creating ? "Saving…" : "Save checkpoint"}
              </button>
            </div>
            <div className="version-list">
              {versions.length ? (
                versions.map((version) => (
                  <div
                    className={`version-list-item${version.id === selected?.id ? " selected" : ""}`}
                    key={version.id}
                  >
                    <button
                      type="button"
                      aria-label={`Select version ${versionTitle(version)}`}
                      onClick={() => {
                        setImportedBase(undefined);
                        setSelectedId(version.id);
                      }}
                    >
                      <strong>{versionTitle(version)}</strong>
                      <span>
                        {version.source.split("\n").length} lines
                        {version.author ? ` · by ${version.author.name}` : ""}
                        {version.id === baselineVersionId ? " · baseline" : version.pinned ? " · pinned" : ""}
                      </span>
                    </button>
                    {!onlyInitialVersion && (
                      <button
                        type="button"
                        className="version-pin"
                        aria-label={`${version.pinned ? "Unpin" : "Pin"} ${versionTitle(version)}`}
                        title={version.pinned ? "Unpin version" : "Pin version"}
                        disabled={version.id === baselineVersionId}
                        onClick={() => void onUpdate(version, { pinned: !version.pinned })}
                      >
                        {version.pinned ? "★" : "☆"}
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <p className="version-list-empty">No checkpoints yet.</p>
              )}
            </div>
          </aside>
          <section className="version-compare" aria-label="Version comparison">
            <div className="version-compare-controls">
              <div className="version-comparison-picker">
                <span className="version-comparison-side">
                  <small>Base</small>
                  <strong>
                    {importedBase
                      ? `Imported: ${importedBase.name}`
                      : selected
                        ? versionTitle(selected)
                        : "Current working copy"}
                  </strong>
                </span>
                <span className="version-comparison-arrow" aria-hidden="true">
                  →
                </span>
                <label className="version-comparison-side">
                  <small>Compare with</small>
                  <select
                    aria-label="Compare with"
                    value={compareId}
                    onChange={(event) => setCompareId(event.target.value)}
                  >
                    <option value="current">Current working copy</option>
                    {importedComparison ? <option value="imported">Imported: {importedComparison.name}</option> : null}
                    {versions
                      .filter((version) => version.id !== selected?.id)
                      .map((version) => (
                        <option key={version.id} value={version.id}>
                          {versionTitle(version)}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <input
                ref={baseImportInput}
                type="file"
                accept=".puml,.plantuml,text/plain"
                hidden
                aria-label="PlantUML base file"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void importBase(file);
                }}
              />
              <div className="version-import-actions">
                <button type="button" aria-label="Import base…" onClick={() => baseImportInput.current?.click()}>
                  Import base
                </button>
                <input
                  ref={importInput}
                  type="file"
                  accept=".puml,.plantuml,text/plain"
                  hidden
                  aria-label="PlantUML comparison file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void importComparison(file);
                  }}
                />
                <button type="button" aria-label="Import comparison…" onClick={() => importInput.current?.click()}>
                  Import comparison
                </button>
              </div>
              {!onlyInitialVersion && (
                <div className="version-view-switch" role="group" aria-label="Comparison view">
                  <button
                    type="button"
                    aria-pressed={comparisonView === "semantic"}
                    onClick={() => setComparisonView("semantic")}
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    aria-pressed={comparisonView === "source"}
                    onClick={() => setComparisonView("source")}
                  >
                    Source
                  </button>
                  <button
                    type="button"
                    aria-pressed={comparisonView === "rendered"}
                    onClick={() => setComparisonView("rendered")}
                  >
                    Rendered
                  </button>
                </div>
              )}
            </div>
            {importError ? (
              <p className="version-import-error" role="alert">
                {importError}
              </p>
            ) : null}
            {selected && !importedBase && !onlyInitialVersion && (
              <div className="version-edit-controls">
                {selected.author && (
                  <span
                    className="version-author"
                    style={{ "--version-author-color": colorOrFallback(selected.author.color) } as CSSProperties}
                  >
                    Changes by {selected.author.name}
                  </span>
                )}
                <input
                  aria-label="Selected version name"
                  value={editLabel}
                  onChange={(event) => setEditLabel(event.target.value)}
                  placeholder="Version name"
                />
                <button
                  type="button"
                  aria-label="Save name"
                  onClick={() => void onUpdate(selected, { label: editLabel })}
                >
                  Rename
                </button>
                <span className="version-edit-divider" aria-hidden="true" />
                <button type="button" onClick={() => void onUpdate(selected, { pinned: !selected.pinned })}>
                  {selected.pinned ? "Unpin" : "Pin"}
                </button>
                <button
                  type="button"
                  onClick={() => void onSetBaseline(selected.id === baselineVersionId ? undefined : selected)}
                  disabled={creating}
                >
                  {selected.id === baselineVersionId ? "Clear baseline" : "Set as baseline"}
                </button>
                <button type="button" className="danger" onClick={() => void onDelete(selected)}>
                  Delete
                </button>
              </div>
            )}
            {onlyInitialVersion && (
              <div className="version-single-empty" role="status">
                <strong>Only the initial version is saved</strong>
                <p>
                  It matches your current diagram, so there is nothing to compare yet. Edit the diagram, then choose
                  Save checkpoint to keep a named version you can compare, review and restore later. You can also import
                  a PlantUML file above to use as the base or comparison.
                </p>
              </div>
            )}
            {!onlyInitialVersion && comparisonView === "source" && (
              <div className="version-diff-navigation">
                <label>
                  <input
                    type="checkbox"
                    checked={changesOnly}
                    onChange={(event) => setChangesOnly(event.target.checked)}
                  />{" "}
                  Changes only
                </label>
                <span>
                  {changeCount} changed line{changeCount === 1 ? "" : "s"}
                </span>
                <button type="button" disabled={!changeCount} onClick={() => moveToChange(-1)}>
                  Previous change
                </button>
                <button type="button" disabled={!changeCount} onClick={() => moveToChange(1)}>
                  Next change
                </button>
                <button type="button" disabled={!reviewGroups.length} onClick={() => moveToReviewGroup(-1)}>
                  Previous group
                </button>
                <button type="button" disabled={!reviewGroups.length} onClick={() => moveToReviewGroup(1)}>
                  Next group
                </button>
                <span className="version-active-review-group" aria-live="polite">
                  {reviewGroups.find((group) => group.id === activeGroupId)?.title ?? "No active group"}
                </span>
              </div>
            )}
            {onlyInitialVersion ? null : comparisonView === "semantic" ? (
              <ReviewPanel
                groups={reviewGroups}
                diagramKind={diagramKind}
                before={leftSource}
                selectedGroups={selectedGroups}
                onSelectedGroupsChange={setSelectedGroups}
                activeGroupId={activeGroupId}
                visibleGroupIds={visibleGroupIds}
                onShowInDiagram={showReviewGroupInDiagram}
                onShowInSource={showReviewGroupInSource}
              >
                <div className="semantic-review-actions">
                  <button
                    type="button"
                    disabled={!reviewGroups.some(isSelectableGroup)}
                    onClick={showAllReviewGroupsInDiagram}
                  >
                    Show all in diagram
                  </button>
                  <button
                    type="button"
                    disabled={!selectedGroups.size}
                    onClick={() =>
                      download(
                        createUnifiedPatch(fileName, leftSource, reviewedSource),
                        `${fileName}.patch`,
                        "text/x-diff",
                      )
                    }
                  >
                    Export selected patch
                  </button>
                  <button
                    type="button"
                    disabled={!reviewGroups.length}
                    onClick={() =>
                      download(
                        createReviewReport(fileName, leftSource, rightSource, reviewGroups),
                        `${fileName}-review.html`,
                        "text/html;charset=utf-8",
                      )
                    }
                  >
                    Export review report
                  </button>
                  <button
                    type="button"
                    disabled={
                      !selectedGroups.size ||
                      applying ||
                      !canApplyReview ||
                      !selectionValidation.valid ||
                      (requiresReplacement && !replaceConfirmed)
                    }
                    onClick={() => {
                      if (!canApplyReview || !selectionValidation.valid || (requiresReplacement && !replaceConfirmed))
                        return;
                      setApplying(true);
                      setApplyError("");
                      void onApplyReview(reviewedSource, currentSource)
                        .then((applied) => {
                          if (!applied)
                            setApplyError(
                              "The selection was not applied. The working copy or editing access may have changed; review again.",
                            );
                        })
                        .catch(() => setApplyError("Could not apply the selection. Your working copy was kept."))
                        .finally(() => setApplying(false));
                    }}
                  >
                    {applying ? "Applying…" : `Apply selected (${selectedGroups.size})`}
                  </button>
                </div>
                {!!selectedGroups.size && requiresReplacement && canApplyReview && (
                  <label className="version-import-warning">
                    <input
                      type="checkbox"
                      checked={replaceConfirmed}
                      onChange={(event) => setReplaceConfirmed(event.target.checked)}
                    />
                    Replace the working copy with this selection from the review base; unselected differences will be
                    removed.
                  </label>
                )}
                {!!selectedGroups.size && !selectionValidation.valid && (
                  <p role="alert">{selectionValidation.message} Select related groups together or use Source review.</p>
                )}
                {applyError && <p role="alert">{applyError}</p>}
                {!canApplyReview ? (
                  <p className="version-import-warning" role="status">
                    Applying is disabled because editing access or the working copy does not match the imported base or
                    either reviewed revision. You can still export the selected patch.
                  </p>
                ) : null}
              </ReviewPanel>
            ) : comparisonView === "source" ? (
              <div ref={diffElement} className="version-diff" role="table" aria-label="Source differences">
                {visibleDiff.map((line, index) => {
                  const rowChangeIndex = rowChangeIndices[index];
                  const reviewGroupId = diffGroupIds[index];
                  return (
                    <div
                      className={`version-diff-line ${line.kind}${rowChangeIndex === changeIndex ? " current-change" : ""}${reviewGroupId === activeGroupId ? " active-review-group" : ""}`}
                      role="row"
                      key={`${index}-${line.kind}`}
                      {...(rowChangeIndex === undefined ? {} : { "data-change-index": rowChangeIndex })}
                      {...(reviewGroupId === undefined ? {} : { "data-review-group-id": reviewGroupId })}
                    >
                      <span>{line.leftNumber ?? ""}</span>
                      <code>{line.left ?? ""}</code>
                      <span>{line.rightNumber ?? ""}</span>
                      <code>{line.right ?? ""}</code>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="version-render-highlight-controls">
                  <div className="version-render-legend" role="group" aria-label="Change highlight legend">
                    <span className="removed">Removed</span>
                    <span className="modified">Modified</span>
                    <span className="added">Added</span>
                  </div>
                  <span className="version-render-highlight-count">
                    {visibleReviewGroups.length} change{visibleReviewGroups.length === 1 ? "" : "s"} highlighted
                  </span>
                  <button
                    type="button"
                    disabled={!visibleReviewGroups.length && !hiddenGroupIds.current.size}
                    aria-pressed={visibleReviewGroups.length > 0}
                    onClick={toggleRenderedHighlights}
                  >
                    {visibleReviewGroups.length ? "Clear highlights" : "Show highlights"}
                  </button>
                </div>
                <div className="version-rendered-comparison" role="group" aria-label="Rendered differences">
                  <RenderedVersion
                    title={
                      importedBase
                        ? `Imported: ${importedBase.name}`
                        : selected
                          ? versionTitle(selected)
                          : "Current working copy"
                    }
                    status={leftRendered.status}
                    svg={leftRendered.result?.svg}
                    error={leftRendered.result?.error}
                    highlights={visibleReviewGroups.flatMap((group) =>
                      group.leftTargets.map((target) => ({ target, state: group.changeKind })),
                    )}
                    source={leftSource}
                    diagramKind={diagramKind}
                  />
                  <RenderedVersion
                    title={
                      compareId === "imported" && importedComparison
                        ? `Imported: ${importedComparison.name}`
                        : compare
                          ? versionTitle(compare)
                          : "Current working copy"
                    }
                    status={rightRendered.status}
                    svg={rightRendered.result?.svg}
                    error={rightRendered.result?.error}
                    highlights={visibleReviewGroups.flatMap((group) =>
                      group.rightTargets.map((target) => ({ target, state: group.changeKind })),
                    )}
                    source={rightSource}
                    diagramKind={diagramKind}
                  />
                </div>
              </>
            )}
            <div className="dialog-actions">
              {!onlyInitialVersion && (
                <button type="button" disabled={!selected} onClick={() => selected && void onRestore(selected)}>
                  Restore this version
                </button>
              )}
              <button type="button" onClick={onClose} disabled={creating}>
                Close
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function RenderedVersion({
  title,
  status,
  svg,
  error,
  highlights,
  source,
  diagramKind,
}: {
  title: string;
  status: "idle" | "rendering" | "error";
  svg: string | undefined;
  error: string | undefined;
  highlights: readonly ReviewHighlight[];
  source: string;
  diagramKind: DiagramKind;
}) {
  const [zoom, setZoom] = useState(1);
  const navigation = useDiagramNavigation(zoom, setZoom);
  const diagram = useRef<HTMLDivElement>(null);
  const highlightedSvg = useMemo(() => {
    if (!svg) return undefined;
    let rendered = svg;
    if (diagramKind === "gantt") {
      const document = parseGantt(source).document;
      rendered = addCanonicalGanttOverlay(rendered, document.tasks, document.dependencies);
    }
    return highlightReviewSvg(sanitizeSvg(rendered), highlights);
  }, [diagramKind, highlights, source, svg]);
  useLayoutEffect(() => {
    const root = diagram.current;
    if (!root) return;
    root.querySelector<SVGElement>(".semantic-render-highlight")?.scrollIntoView({ block: "center", inline: "center" });
  }, [highlightedSvg]);
  return (
    <section className="version-render-panel" aria-label={title}>
      <header className="version-render-header">
        <strong>{title}</strong>
        <button type="button" aria-label={`Reset zoom for ${title}`} onClick={() => setZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
      </header>
      <div
        ref={(element) => {
          diagram.current = element;
          navigation.viewportRef.current = element;
        }}
        className="version-render-canvas"
        role="group"
        aria-label={`${title} rendered diagram`}
        onPointerDown={navigation.onPointerDown}
        onAuxClick={navigation.onAuxClick}
      >
        {status === "rendering" && !svg ? <p>Rendering…</p> : null}
        {error ? <p className="version-render-error">{error}</p> : null}
        {highlightedSvg && highlights.length > 0 && !highlightedSvg.includes("semantic-render-highlight") ? (
          <p className="version-render-fallback" role="status">
            No unambiguous rendered match. Use the source highlight for this side.
          </p>
        ) : null}
        {highlightedSvg ? (
          <div style={{ width: `${zoom * 100}%` }} dangerouslySetInnerHTML={{ __html: highlightedSvg }} />
        ) : null}
      </div>
    </section>
  );
}

function highlightReviewSvg(svg: string, highlights: readonly ReviewHighlight[]): string {
  if (typeof DOMParser === "undefined" || !highlights.length) return svg;
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (document.querySelector("parsererror")) return svg;
  const root = document.documentElement;
  const highlighted = new Set<SVGElement>();
  const mark = (element: SVGElement | null | undefined, state: ReviewHighlight["state"]) => {
    if (!element) return;
    element.classList.add("semantic-render-highlight", `semantic-render-highlight-${state}`);
    highlighted.add(element);
  };
  for (const { target, state } of highlights) {
    if (target.kind === "gantt-task") {
      const taskGeometry = [...root.querySelectorAll<SVGElement>("[data-visual-task-id]")].filter(
        (element) => element.getAttribute("data-visual-task-id")?.toLowerCase() === target.id.toLowerCase(),
      );
      taskGeometry.forEach((element) => mark(element, state));
      continue;
    }
    if (target.kind === "gantt-dependency") {
      const dependency = [
        ...root.querySelectorAll<SVGElement>("[data-predecessor-task-id][data-successor-task-id]"),
      ].find(
        (element) =>
          element.getAttribute("data-predecessor-task-id")?.toLowerCase() === target.predecessorId.toLowerCase() &&
          element.getAttribute("data-successor-task-id")?.toLowerCase() === target.successorId.toLowerCase(),
      );
      mark(dependency, state);
      continue;
    }
    const item = target.kind === "tree-node" ? findBoardItem(root, target.id) : undefined;
    if (item) {
      item.forEach((element) => mark(element, state));
      continue;
    }
    const text = [...root.querySelectorAll<SVGTextElement>("text")];
    if (target.kind === "sequence-participant") {
      const labels = new Set([target.label.trim(), target.alias?.trim()].filter(Boolean));
      const matches = text.filter((element) => labels.has(element.textContent?.trim() ?? ""));
      if (matches.length > 0 && matches.length <= 2) matches.forEach((element) => mark(element, state));
      continue;
    }
    if (
      target.kind === "class-entity" ||
      target.kind === "class-package" ||
      target.kind === "c4-element" ||
      target.kind === "state-node" ||
      target.kind === "tree-node" ||
      target.kind === "usecase-element" ||
      target.kind === "usecase-package" ||
      target.kind === "activity-node"
    ) {
      const labels = new Set([target.label.trim(), target.alias?.trim()].filter(Boolean));
      const matches = text.filter((element) => labels.has(element.textContent?.trim() ?? ""));
      if (matches.length === 1) mark(matches[0], state);
      // A tree drawing writes a label of several words as several elements.
      else if (target.kind === "tree-node") findTextRun(root, target.label).forEach((word) => mark(word, state));
      continue;
    }
    if (
      target.kind === "class-relationship" ||
      target.kind === "c4-relationship" ||
      target.kind === "state-transition" ||
      target.kind === "usecase-relationship"
    ) {
      if (target.kind !== "state-transition") {
        const shapes = findRelationshipShapes(root, target);
        if (shapes.ends.length || shapes.link) {
          shapes.ends.forEach((end) => mark(end as SVGElement, state));
          mark(shapes.link as SVGElement | undefined, state);
          continue;
        }
      }
      if (!target.label) continue;
      const matches = text.filter((element) => element.textContent?.trim() === target.label);
      if (matches.length === 1) mark(matches[0], state);
      continue;
    }
    const matches = text.filter((element) => {
      const content = element.textContent?.trim() ?? "";
      return content === target.label || content.endsWith(target.label);
    });
    if (matches.length === 1) mark(matches[0], state);
  }
  return highlighted.size ? new XMLSerializer().serializeToString(root) : svg;
}
