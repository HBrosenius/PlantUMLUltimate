/**
 * The diagram review, free of any browser API: semantic change groups, the unified patch, the Markdown form of a
 * review, kind detection and version diffs. The web app and (later) the review CLI share it. This package's
 * tsconfig has no DOM library, so anything that needs a browser global fails to compile here.
 */
export * from "./c4-review";
export * from "./activity-review";
export * from "./class-review";
export * from "./diagram-capabilities";
export * from "./diagram-kind";
export * from "./diagram-kinds";
export * from "./kanban-compare";
export { hunksOf, type SourceHunk } from "./kind-review";
export * from "./display-text";
export * from "./open-link";
export * from "./plantuml-theme";
export * from "./review-markdown";
export * from "./semantic-review";
export * from "./state-review";
export * from "./tree-review";
export * from "./usecase-review";
export * from "./version-diff";
