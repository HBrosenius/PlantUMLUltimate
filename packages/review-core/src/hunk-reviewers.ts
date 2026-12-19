import { buildC4Review, describeC4Hunk } from "./c4-review";
import { buildMindmapReview, buildWbsReview, describeTreeHunk } from "./tree-review";
import { buildClassReview, describeClassHunk } from "./class-review";
import { buildComponentReview, describeComponentHunk } from "./component-review";
import { buildUseCaseReview, describeUseCaseHunk } from "./usecase-review";
import { buildActivityReview, describeActivityHunk } from "./activity-review";
import { buildStateReview, describeStateHunk } from "./state-review";
import type { HunkDescription, KindReviewer, KindReviewerFactory, ReviewHunk } from "./kind-review";
import { describeSequenceChange } from "./sequence-review";
import type { ReviewTarget } from "./semantic-review";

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

export const wbsReviewer: KindReviewerFactory = ({ leftSource, rightSource }) =>
  reviewerFromModel(buildWbsReview(leftSource, rightSource), (model, hunk) =>
    describeTreeHunk(model, hunk.startLeft, hunk.deleteCount, hunk.startRight, hunk.replacement.length),
  );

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
