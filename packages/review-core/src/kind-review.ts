import type { ReviewGroup, ReviewTarget } from "./semantic-review";
import type { VersionDiffLine } from "./version-diff";

/** One changed region of the source: the lines removed from the left and the lines that replace them. */
export interface SourceHunk {
  startLeft: number;
  startRight: number;
  deleteCount: number;
  replacement: string[];
}

export interface ReviewHunk extends SourceHunk {
  /** Further regions that belong to the same change, after the first one and apart from it. */
  more?: SourceHunk[];
}

/** Every region a change covers, in the order of the source. */
export const hunksOf = (hunk: ReviewHunk): SourceHunk[] => [hunk, ...(hunk.more ?? [])];

export type HunkDescription = Pick<ReviewGroup, "title" | "detail" | "confidence" | "rename">;

/** What one kind says about one hunk. `describe` is lazy: a theme-only hunk never asks for it. */
export interface HunkReview {
  describe: () => HunkDescription;
  leftTargets: ReviewTarget[];
  rightTargets: ReviewTarget[];
}

/** What a kind's reviewer is given: both sources, their line diff, and a way to build a group for a hunk. */
export interface KindReviewContext {
  leftSource: string;
  rightSource: string;
  diff: VersionDiffLine[];
  /** Builds a group for a hunk the reviewer carved out itself (used when it merges or splits hunks). */
  createGroup: (id: string, hunk: ReviewHunk) => ReviewGroup;
}

/**
 * The shape every diagram kind implements. `buildReviewGroups` walks the line diff once, asks the reviewer to
 * describe each hunk, then lets it rewrite the finished list (Gantt pairs a removed start with an added
 * dependency, for example). A kind that cannot compare the two sources by meaning returns the line review.
 */
export interface KindReviewer {
  describeHunk: (hunk: ReviewHunk) => HunkReview;
  refine?: (groups: ReviewGroup[]) => ReviewGroup[];
}

export type KindReviewerFactory = (context: KindReviewContext) => KindReviewer;

export const lineAt = (source: string, offset: number) => source.slice(0, offset).split("\n").length - 1;
