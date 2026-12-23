import { buildC4Review, describeC4Hunk } from "./c4-review";
import { buildKanbanReview, describeKanbanHunk, type KanbanReviewModel } from "./kanban-review";
import { buildMindmapReview, buildWbsReview, describeTreeHunk } from "./tree-review";
import { buildClassReview, describeClassHunk } from "./class-review";
import { buildComponentReview, describeComponentHunk } from "./component-review";
import { buildUseCaseReview, describeUseCaseHunk } from "./usecase-review";
import { buildActivityReview, describeActivityHunk } from "./activity-review";
import { buildStateReview, describeStateHunk } from "./state-review";
import type { HunkDescription, KindReviewContext, KindReviewer, KindReviewerFactory, ReviewHunk } from "./kind-review";
import { describeSequenceChange } from "./sequence-review";
import type { ReviewGroup, ReviewTarget } from "./semantic-review";
import { breakdownStartKind } from "./diagram-kind";

type DescribedHunk = HunkDescription & { leftTargets: ReviewTarget[]; rightTargets: ReviewTarget[] };

/**
 * Wraps a kind whose review model names the changes itself. When the model is undefined (either source cannot be
 * compared by meaning: unparseable, includes, mostly preprocessor code) or has nothing to say about a hunk, the
 * hunk gets the generic "Unclassified source change" line review.
 */
function reviewerFromModel<Model>(
  model: Model | undefined,
  describe: (model: Model, hunk: ReviewHunk) => DescribedHunk | undefined,
): KindReviewer {
  return {
    describeHunk: (hunk) => {
      const found = model ? describe(model, hunk) : undefined;
      return {
        describe: () => found ?? describeSequenceChange([], []),
        leftTargets: found?.leftTargets ?? [],
        rightTargets: found?.rightTargets ?? [],
      };
    },
  };
}

/** The generic PlantUML kind has no model: every hunk is a line-level change. */
export const lineReviewer: KindReviewerFactory = () => reviewerFromModel<never>(undefined, () => undefined);

export const c4Reviewer: KindReviewerFactory = ({ leftSource, rightSource }) =>
  reviewerFromModel(buildC4Review(leftSource, rightSource), (model, hunk) =>
    describeC4Hunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

export const stateReviewer: KindReviewerFactory = ({ leftSource, rightSource }) =>
  reviewerFromModel(buildStateReview(leftSource, rightSource), (model, hunk) =>
    describeStateHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

export const mindmapReviewer: KindReviewerFactory = ({ leftSource, rightSource }) =>
  reviewerFromModel(buildMindmapReview(leftSource, rightSource), (model, hunk) =>
    describeTreeHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

const treeReviewer: KindReviewerFactory = ({ leftSource, rightSource }) =>
  reviewerFromModel(buildWbsReview(leftSource, rightSource), (model, hunk) =>
    describeTreeHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

/** A WBS compared with a board (one turned into the other) is described as a board. */
export const wbsReviewer: KindReviewerFactory = (context) => {
  const from = breakdownStartKind(context.leftSource);
  const to = breakdownStartKind(context.rightSource);
  return from && to && from !== to ? kanbanReviewer(context) : treeReviewer(context);
};

export const classReviewer: KindReviewerFactory = ({ leftSource, rightSource, diff }) =>
  reviewerFromModel(buildClassReview(leftSource, rightSource, diff), (model, hunk) =>
    describeClassHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

/** The Component editor reads the same declarations as Class, plus the [Name] and () Name shorthands. */
export const componentReviewer: KindReviewerFactory = ({ leftSource, rightSource, diff }) =>
  reviewerFromModel(buildComponentReview(leftSource, rightSource, diff), (model, hunk) =>
    describeComponentHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

export const usecaseReviewer: KindReviewerFactory = ({ leftSource, rightSource, diff }) =>
  reviewerFromModel(buildUseCaseReview(leftSource, rightSource, diff), (model, hunk) =>
    describeUseCaseHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

export const activityReviewer: KindReviewerFactory = ({ leftSource, rightSource, diff }) =>
  reviewerFromModel(buildActivityReview(leftSource, rightSource, diff), (model, hunk) =>
    describeActivityHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

/**
 * Boards, in board words. A move is two changes of the line diff; `joinSplitChanges` puts them back together so that
 * it reads, and applies, as one. A board that cannot be read as one gets the WBS review.
 */
export const kanbanReviewer: KindReviewerFactory = (context) => {
  const model = buildKanbanReview(context.leftSource, context.rightSource, context.diff);
  if (!model) return treeReviewer(context);
  return {
    ...reviewerFromModel(model, (found, hunk) =>
      describeKanbanHunk(found, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
    ),
    refine: (groups) => joinSplitChanges(model, context, groups),
  };
};

const APART = "Lines of one item are in this change and in another one, so apply them together.";

/** The changes and tied items of the model (by number) that have lines in a group. */
function itemsIn(model: KanbanReviewModel, group: ReviewGroup): number[] {
  const within = (lines: Set<number>, start: number, count: number) =>
    [...lines].some((line) => line >= start && line < start + count);
  return [...model.changes, ...model.ties].flatMap((item, index) =>
    within(item.leftLines, group.startLeft, group.deleteCount) ||
    within(item.rightLines, group.startRight, group.replacement.length)
      ? [index]
      : [],
  );
}

/**
 * Joins neighbouring groups that hold parts of the same items into one, unchanged lines between them included. A
 * group with only other items is never taken in: the parts then stay apart, and none of them can be ticked alone.
 */
function joinSplitChanges(model: KanbanReviewModel, context: KindReviewContext, groups: ReviewGroup[]): ReviewGroup[] {
  const touched = groups.map((group) => itemsIn(model, group));
  const first = new Map<number, number>();
  const last = new Map<number, number>();
  touched.forEach((items, at) => {
    for (const item of items) {
      if (!first.has(item)) first.set(item, at);
      last.set(item, at);
    }
  });
  const split = (item: number) => first.get(item)! < last.get(item)!;
  const rightLines = context.rightSource.split("\n");
  const joined: ReviewGroup[] = [];
  for (let at = 0; at < groups.length;) {
    let end = at;
    for (let next = at; next <= end; next += 1) for (const item of touched[next]!) end = Math.max(end, last.get(item)!);
    if (end > at && touched.slice(at, end + 1).every((items) => items.some(split))) {
      const from = groups[at]!;
      const to = groups[end]!;
      const whole = context.createGroup(from.id, {
        startLeft: from.startLeft,
        startRight: from.startRight,
        deleteCount: to.startLeft + to.deleteCount - from.startLeft,
        replacement: rightLines.slice(from.startRight, to.startRight + to.replacement.length),
      });
      if (whole.confidence !== "unclassified") {
        joined.push(whole);
        at = end + 1;
        continue;
      }
    }
    for (; at <= end; at += 1) {
      const group = groups[at]!;
      if (group.confidence !== "confirmed" && !group.rename) joined.push(group);
      else if (!touched[at]!.some(split)) joined.push(group);
      else {
        const { rename: _rename, ...rest } = group;
        joined.push({ ...rest, confidence: "probable", detail: `${group.detail} ${APART}` });
      }
    }
  }
  return joined.map((group, index) => ({ ...group, id: `change-${index + 1}` }));
}
