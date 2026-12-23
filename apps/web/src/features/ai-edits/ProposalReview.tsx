import { applyReviewGroups } from "@plantuml-studio/review-core";
import { useEffect, useMemo, useRef } from "react";
import { validateGeneratedSource } from "../../generated-source-validation";
import type { DiagramKind } from "../../model";
import { ReviewPanel } from "../../ReviewPanel";
import { linkWarningsByGroup } from "./added-links";
import type { AiEditOutcome } from "./ai-edit-session";
import type { AiSelection } from "./prompt";
import { reviewProposal } from "./proposal-checks";
import { useProposalRenderCheck } from "./use-proposal-render-check";

/** The checked proposal: before and after, the change groups, and the two Apply buttons. */
export function ProposalReview({
  kind,
  outcome,
  current,
  selection,
  selectedGroups,
  onSelectedGroupsChange,
  onInitialSelection,
  applying,
  applyError,
  readOnly,
  confirmed,
  onConfirmedChange,
  onRenderFailed,
  onApply,
}: {
  kind: DiagramKind;
  outcome: Extract<AiEditOutcome, { type: "proposal" }>;
  current: string;
  selection: AiSelection | undefined;
  selectedGroups: Set<string>;
  onSelectedGroupsChange(next: Set<string>): void;
  onInitialSelection(initial: Set<string>): void;
  applying: boolean;
  applyError: string;
  readOnly: boolean;
  confirmed: boolean;
  onConfirmedChange(value: boolean): void;
  onRenderFailed(message: string): void;
  onApply(reviewedSource: string): void;
}) {
  // After a rebase the selection no longer lines up with the current document, so nothing is marked outside.
  const review = useMemo(
    () => reviewProposal(kind, current, outcome.source, outcome.rebased ? undefined : selection),
    [kind, current, outcome.source, outcome.rebased, selection],
  );
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    onInitialSelection(review.initiallySelected);
  });
  const after = useProposalRenderCheck(outcome.source, kind);
  const before = useProposalRenderCheck(current, kind);
  useEffect(() => {
    if (after.state === "failed") onRenderFailed(after.message);
  }, [after, onRenderFailed]);
  const reviewed = useMemo(
    () => applyReviewGroups(current, review.groups, selectedGroups),
    [current, review.groups, selectedGroups],
  );
  const validation = useMemo(() => validateGeneratedSource(kind, current, reviewed), [kind, current, reviewed]);
  const linkWarnings = useMemo(
    () => linkWarningsByGroup(current, review.groups, outcome.source),
    [current, review.groups, outcome.source],
  );
  const hasOutside = review.outsideGroupIds.size > 0 || Boolean(outcome.rewrite);
  const selectsOutside = Boolean(outcome.rewrite) || [...selectedGroups].some((id) => review.outsideGroupIds.has(id));
  const ready = !applying && !readOnly && after.state === "ok";
  return (
    <section aria-label="Proposal review">
      <p className="ai-edit-summary">{outcome.summary}</p>
      {outcome.rebased && (
        <p role="status">The document changed while the assistant worked; the proposal was moved onto your edits.</p>
      )}
      {outcome.retried && <p role="status">Passed the checks on the second attempt.</p>}
      {outcome.notices?.map((notice) => (
        <p key={notice} role="status">
          {notice}
        </p>
      ))}
      {linkWarnings.get("*") && <p role="alert">{linkWarnings.get("*")}</p>}
      {outcome.warnings.length > 0 && (
        <p role="status">
          Adds {outcome.warnings.length} warning{outcome.warnings.length === 1 ? "" : "s"}: {outcome.warnings[0]}
        </p>
      )}
      <div className="ai-edit-previews">
        <figure aria-label="Before">
          <figcaption>Before</figcaption>
          {before.state === "ok" ? (
            <div className="ai-edit-preview" dangerouslySetInnerHTML={{ __html: before.svg }} />
          ) : (
            <p role="status">{before.state === "failed" ? before.message : "Rendering…"}</p>
          )}
        </figure>
        <figure aria-label="After (proposal)">
          <figcaption>After (proposal)</figcaption>
          {after.state === "ok" ? (
            <div className="ai-edit-preview" dangerouslySetInnerHTML={{ __html: after.svg }} />
          ) : (
            <p role="status">{after.state === "failed" ? after.message : "Rendering…"}</p>
          )}
        </figure>
      </div>
      <ReviewPanel
        groups={review.groups}
        diagramKind={kind}
        before={current}
        selectedGroups={selectedGroups}
        onSelectedGroupsChange={onSelectedGroupsChange}
        activeGroupId={undefined}
        visibleGroupIds={new Set()}
        outsideGroupIds={review.outsideGroupIds}
        groupWarnings={linkWarnings}
        heading="Proposed changes"
        description="Apply all changes, or select groups. Groups outside your selection start unchecked; unclassified changes can only be applied together with Apply all changes."
        emptyText="The proposal has no changes."
      >
        {!!selectedGroups.size && !validation.valid && (
          <p role="alert">{validation.message} Select related groups together.</p>
        )}
        {hasOutside && (
          <label className="version-import-warning">
            <input type="checkbox" checked={confirmed} onChange={(event) => onConfirmedChange(event.target.checked)} />I
            have reviewed the changes outside my selection.
          </label>
        )}
        {applyError && <p role="alert">{applyError}</p>}
        <div className="semantic-review-actions">
          <button type="button" disabled={!ready || (hasOutside && !confirmed)} onClick={() => onApply(outcome.source)}>
            {applying ? "Applying…" : "Apply all changes"}
          </button>
          <button
            type="button"
            disabled={!ready || !selectedGroups.size || !validation.valid || (selectsOutside && !confirmed)}
            onClick={() => onApply(reviewed)}
          >
            {`Apply selected (${selectedGroups.size})`}
          </button>
        </div>
      </ReviewPanel>
    </section>
  );
}
