import { buildOpenLink } from "@plantuml-studio/review-core";
import type { OpenInApp } from "./args";
import type { ReviewedFile } from "./model";

/** The label of the link, in the Markdown comment and in the HTML report. */
export const OPEN_LINK_LABEL = "Open in PlantUML Ultimate";

/**
 * The link that opens a changed file, on the branch the review was made for, in the web app. Deleted files have
 * nothing to open. A path the app would refuse (an odd character) gets no link rather than a broken one.
 */
export function openLinkFor(
  openInApp: OpenInApp | undefined,
  file: Pick<ReviewedFile, "path" | "status">,
): string | undefined {
  if (openInApp === undefined || file.status === "deleted") return undefined;
  return buildOpenLink(openInApp.appUrl, {
    provider: openInApp.provider,
    repo: openInApp.repo,
    ref: openInApp.ref,
    path: file.path,
    host: openInApp.host,
  });
}
