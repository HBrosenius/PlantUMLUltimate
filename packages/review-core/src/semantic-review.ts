import {
  activityReviewer,
  c4Reviewer,
  classReviewer,
  componentReviewer,
  kanbanReviewer,
  lineReviewer,
  mindmapReviewer,
  stateReviewer,
  usecaseReviewer,
  wbsReviewer,
} from "./hunk-reviewers";
import { ganttReviewer } from "./gantt-review";
import { sequenceReviewer } from "./sequence-review";
import type { KindReviewContext, KindReviewer, ReviewHunk } from "./kind-review";
import type { C4ReviewTarget } from "./c4-review";
import type { TreeReviewTarget } from "./tree-review";
import type { UseCaseReviewTarget } from "./usecase-review";
import type { ActivityReviewTarget } from "./activity-review";
import type { StateReviewTarget } from "./state-review";
import type { DiagramKind } from "./diagram-kind";
import { diffVersionSources, type VersionDiffLine } from "./version-diff";
import { plantUmlTheme } from "./plantuml-theme";

export interface ReviewGroup {
  id: string;
  title: string;
  detail: string;
  changeKind: "added" | "removed" | "modified";
  confidence: "confirmed" | "probable" | "unclassified";
  /** A probable group that is exactly one in-place rename with nothing else in it (see `isSelectableGroup`). */
  rename?: true;
  startLeft: number;
  startRight: number;
  deleteCount: number;
  replacement: string[];
  leftTargets: ReviewTarget[];
  rightTargets: ReviewTarget[];
}

export type ReviewTarget =
  | { kind: "sequence-participant"; id: string; label: string; alias?: string }
  | { kind: "sequence-message"; id: string; label: string }
  | { kind: "gantt-task"; id: string; label: string }
  | { kind: "gantt-dependency"; predecessorId: string; successorId: string }
  | { kind: "class-entity"; id: string; label: string; alias?: string }
  | { kind: "class-package"; id: string; label: string; alias?: string }
  | { kind: "class-relationship"; from: string; to: string; label?: string }
  | C4ReviewTarget
  | StateReviewTarget
  | TreeReviewTarget
  | UseCaseReviewTarget
  | ActivityReviewTarget;

/** One reviewer per kind, behind one exhaustive switch: a new `DiagramKind` fails to compile until it has one. */
function reviewerFor(kind: DiagramKind, context: KindReviewContext): KindReviewer {
  switch (kind) {
    case "sequence":
      return sequenceReviewer(context);
    case "gantt":
      return ganttReviewer(context);
    case "c4":
      return c4Reviewer(context);
    case "state":
      return stateReviewer(context);
    case "mindmap":
      return mindmapReviewer(context);
    case "wbs":
      return wbsReviewer(context);
    case "kanban":
      return kanbanReviewer(context);
    case "class":
      return classReviewer(context);
    case "component":
      return componentReviewer(context);
    case "usecase":
      return usecaseReviewer(context);
    case "activity":
      return activityReviewer(context);
    case "plantuml":
      return lineReviewer(context);
  }
}

/**
 * Whether a group can be ticked and applied on its own: a confirmed group that names what it changes, or a probable
 * one that is a single in-place rename with the old and the new element identified (the rename policy in
 * docs/semantic-review.md). Other probable groups (split, scoped, ambiguous) and unclassified ones are not.
 */
export function isSelectableGroup(
  group: Pick<ReviewGroup, "confidence" | "rename" | "leftTargets" | "rightTargets">,
): boolean {
  if (group.confidence === "confirmed") return group.leftTargets.length > 0 || group.rightTargets.length > 0;
  return (
    group.confidence === "probable" &&
    group.rename === true &&
    group.leftTargets.length > 0 &&
    group.rightTargets.length > 0
  );
}

export function buildReviewGroups(leftSource: string, rightSource: string, kind: DiagramKind): ReviewGroup[] {
  const diff = diffVersionSources(leftSource, rightSource);
  const groups: ReviewGroup[] = [];
  const beforeTheme = plantUmlTheme(leftSource);
  const afterTheme = plantUmlTheme(rightSource);
  const createGroup = (id: string, hunk: ReviewHunk): ReviewGroup => {
    const { startLeft, startRight, deleteCount, replacement } = hunk;
    const review = reviewer.describeHunk(hunk);
    const changedLeftLines = leftSource.split("\n").slice(startLeft, startLeft + deleteCount);
    const themeOnly = [...changedLeftLines, ...replacement]
      .filter((line) => line.trim())
      .every((line) => /^\s*!theme\b/i.test(line));
    const description =
      themeOnly && beforeTheme !== afterTheme
        ? {
            title: beforeTheme
              ? afterTheme
                ? `Change diagram theme from ${beforeTheme} to ${afterTheme}`
                : `Remove diagram theme ${beforeTheme}`
              : `Set diagram theme to ${afterTheme}`,
            detail: "The changed source is a native PlantUML theme directive.",
            confidence: "confirmed" as const,
          }
        : review.describe();
    return {
      id,
      ...description,
      changeKind: deleteCount === 0 ? "added" : replacement.length === 0 ? "removed" : "modified",
      startLeft,
      startRight,
      deleteCount,
      replacement,
      leftTargets: review.leftTargets,
      rightTargets: review.rightTargets,
    };
  };
  const reviewer = reviewerFor(kind, { leftSource, rightSource, diff, createGroup });
  let leftCursor = 0;
  let rightCursor = 0;
  let index = 0;
  while (index < diff.length) {
    const line = diff[index]!;
    if (line.kind === "equal") {
      leftCursor += 1;
      rightCursor += 1;
      index += 1;
      continue;
    }
    const startLeft = leftCursor;
    const startRight = rightCursor;
    let deleteCount = 0;
    const replacement: string[] = [];
    while (index < diff.length && diff[index]!.kind !== "equal") {
      const changed = diff[index]!;
      if (changed.kind === "removed") {
        deleteCount += 1;
        leftCursor += 1;
      } else {
        replacement.push(changed.right ?? "");
        rightCursor += 1;
      }
      index += 1;
    }
    groups.push(createGroup(`change-${groups.length + 1}`, { startLeft, startRight, deleteCount, replacement }));
  }
  return reviewer.refine ? reviewer.refine(groups) : groups;
}

export function applyReviewGroups(
  leftSource: string,
  groups: readonly ReviewGroup[],
  selectedIds: ReadonlySet<string>,
): string {
  const lines = leftSource.split("\n");
  for (const group of [...groups].reverse()) {
    if (selectedIds.has(group.id)) lines.splice(group.startLeft, group.deleteCount, ...group.replacement);
  }
  return lines.join("\n");
}

export function createUnifiedPatch(fileName: string, leftSource: string, rightSource: string): string {
  const diff = diffVersionSources(leftSource, rightSource);
  const leftCount = leftSource.split("\n").length;
  const rightCount = rightSource.split("\n").length;
  const body: string[] = [];
  let index = 0;
  while (index < diff.length) {
    if (diff[index]!.kind === "equal") {
      body.push(` ${diff[index]!.left ?? ""}`);
      index += 1;
      continue;
    }
    const changed: VersionDiffLine[] = [];
    while (index < diff.length && diff[index]!.kind !== "equal") changed.push(diff[index++]!);
    body.push(
      ...changed.filter((line) => line.kind === "removed").map((line) => `-${line.left ?? ""}`),
      ...changed.filter((line) => line.kind === "added").map((line) => `+${line.right ?? ""}`),
    );
  }
  const safeName = fileName.replace(/[\r\n]/g, "_");
  return [`--- a/${safeName}`, `+++ b/${safeName}`, `@@ -1,${leftCount} +1,${rightCount} @@`, ...body, ""].join("\n");
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export function createReviewReport(
  fileName: string,
  leftSource: string,
  rightSource: string,
  groups: readonly ReviewGroup[],
): string {
  const rows = groups
    .map(
      (group) =>
        `<li data-confidence="${group.confidence}"><strong>${escapeHtml(group.title)}</strong> — ${group.confidence}<br>${escapeHtml(group.detail)}</li>`,
    )
    .join("");
  return [
    "<!doctype html>",
    '<meta charset="utf-8">',
    '<meta name="referrer" content="no-referrer">',
    `<title>${escapeHtml(fileName)} review</title>`,
    `<h1>${escapeHtml(fileName)} review</h1>`,
    `<p>Generated locally. ${groups.length} change group${groups.length === 1 ? "" : "s"}.</p>`,
    `<ol>${rows}</ol>`,
    "<h2>Source patch</h2>",
    `<pre>${escapeHtml(createUnifiedPatch(fileName, leftSource, rightSource))}</pre>`,
  ].join("\n");
}
