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
import { tieDependencies } from "./kanban-depends";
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
    ...reviewerFromModel(model, (found, hunk) => describeKanbanHunk(found, hunk)),
    refine: (groups) => joinSplitChanges(model, context, groups),
  };
};

const APART = "Lines of one item are in this change and in another one, so apply them together.";

/**
 * The changes and tied items of the model (by number) that have lines in a group. It reads one region only, as it
 * runs on the groups of the line diff, before any are joined.
 */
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
 * Joins the groups that cannot be applied alone into one: those that hold parts of the same item (the two places of
 * a moved card), and those without which another would put an item in the wrong place. Changes between them stay
 * their own groups. If the joined change cannot be described, its parts are kept and none of them can be ticked.
 */
function joinSplitChanges(model: KanbanReviewModel, context: KindReviewContext, groups: ReviewGroup[]): ReviewGroup[] {
  const parent = groups.map((_, index) => index);
  const find = (at: number): number => (parent[at] === at ? at : (parent[at] = find(parent[at]!)));
  const union = (members: readonly number[]) => {
    for (const member of members) parent[find(member)] = find(members[0]!);
  };
  const holders = new Map<number, number[]>();
  groups.forEach((group, at) => {
    for (const item of itemsIn(model, group)) holders.set(item, [...(holders.get(item) ?? []), at]);
  });
  for (const members of holders.values()) union(members);
  tieDependencies(context.diff, groups, model.board, find, union);
  const sets = new Map<number, ReviewGroup[]>();
  groups.forEach((group, at) => sets.set(find(at), [...(sets.get(find(at)) ?? []), group]));
  const joined = [...sets.values()].flatMap((members): ReviewGroup[] => {
    const [first, ...rest] = members as [ReviewGroup, ...ReviewGroup[]];
    if (!rest.length) return [first];
    const hunk = ({ startLeft, startRight, deleteCount, replacement }: ReviewGroup) => ({
      startLeft,
      startRight,
      deleteCount,
      replacement,
    });
    const whole = context.createGroup(first.id, { ...hunk(first), more: rest.map(hunk) });
    if (whole.confidence !== "unclassified") return [whole];
    return members.map((group) => {
      if (group.confidence !== "confirmed" && !group.rename) return group;
      const { rename: _rename, ...kept } = group;
      return { ...kept, confidence: "probable", detail: `${group.detail} ${APART}` };
    });
  });
  return joined
    .sort((a, b) => a.startLeft - b.startLeft || a.startRight - b.startRight)
    .map((group, index) => ({ ...group, id: `change-${index + 1}` }));
}
