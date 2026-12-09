import { parseSequence, type SequenceMessage, type SequenceParticipant } from "@plantuml-studio/diagram-sequence";
import { lineAt, type KindReviewerFactory } from "./kind-review";
import type { ReviewGroup, ReviewTarget } from "./semantic-review";

export type SequenceItem =
  | { kind: "participant"; line: number; value: SequenceParticipant }
  | { kind: "message"; line: number; value: SequenceMessage };

function sequenceItems(source: string): SequenceItem[] {
  const parsed = parseSequence(source);
  return [
    ...parsed.participants.map((value) => ({
      kind: "participant" as const,
      line: lineAt(source, value.sourceRange.from),
      value,
    })),
    ...parsed.messages.map((value) => ({
      kind: "message" as const,
      line: lineAt(source, value.sourceRange.from),
      value,
    })),
  ];
}

function hasCompleteMatching<T>(before: readonly T[], after: readonly T[], compatible: (left: T, right: T) => boolean) {
  if (before.length !== after.length) return false;
  const matchedBefore = new Array<number>(after.length).fill(-1);
  const assign = (beforeIndex: number, visited: Set<number>): boolean => {
    for (let afterIndex = 0; afterIndex < after.length; afterIndex += 1) {
      if (visited.has(afterIndex) || !compatible(before[beforeIndex]!, after[afterIndex]!)) continue;
      visited.add(afterIndex);
      if (matchedBefore[afterIndex] === -1 || assign(matchedBefore[afterIndex]!, visited)) {
        matchedBefore[afterIndex] = beforeIndex;
        return true;
      }
    }
    return false;
  };
  return before.every((_, index) => assign(index, new Set()));
}

function describeCompoundSequenceChange(
  removed: SequenceItem[],
  added: SequenceItem[],
): Pick<ReviewGroup, "title" | "detail" | "confidence" | "rename"> | undefined {
  if (removed.length < 2 || removed.length !== added.length) return undefined;
  const removedParticipants = removed.filter(
    (item): item is Extract<SequenceItem, { kind: "participant" }> => item.kind === "participant",
  );
  const addedParticipants = added.filter(
    (item): item is Extract<SequenceItem, { kind: "participant" }> => item.kind === "participant",
  );
  const removedMessages = removed.filter(
    (item): item is Extract<SequenceItem, { kind: "message" }> => item.kind === "message",
  );
  const addedMessages = added.filter(
    (item): item is Extract<SequenceItem, { kind: "message" }> => item.kind === "message",
  );
  const participantsMatch = hasCompleteMatching(removedParticipants, addedParticipants, (before, after) => {
    const stableAlias = before.value.alias && before.value.alias === after.value.alias;
    return Boolean(stableAlias || before.value.label === after.value.label);
  });
  const messagesMatch = hasCompleteMatching(
    removedMessages,
    addedMessages,
    (before, after) => before.value.from === after.value.from && before.value.to === after.value.to,
  );
  if (!participantsMatch || !messagesMatch) return undefined;
  const parts = [
    removedParticipants.length
      ? `${removedParticipants.length} participant${removedParticipants.length === 1 ? "" : "s"}`
      : "",
    removedMessages.length ? `${removedMessages.length} message${removedMessages.length === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  return {
    title: `Update ${parts.join(" and ")}`,
    detail:
      "Every declaration and relationship has a stable identity, so this contiguous edit is one atomic transaction.",
    confidence: "confirmed",
  };
}

function sequenceTargets(items: readonly SequenceItem[]): ReviewTarget[] {
  const targets: ReviewTarget[] = [];
  for (const item of items) {
    if (item.kind === "participant")
      targets.push({
        kind: "sequence-participant",
        id: item.value.id,
        label: item.value.label,
        ...(item.value.alias ? { alias: item.value.alias } : {}),
      });
    else if (item.value.label) targets.push({ kind: "sequence-message", id: item.value.id, label: item.value.label });
  }
  return targets;
}

export function describeSequenceChange(
  removed: SequenceItem[],
  added: SequenceItem[],
): Pick<ReviewGroup, "title" | "detail" | "confidence" | "rename"> {
  const compound = describeCompoundSequenceChange(removed, added);
  if (compound) return compound;
  if (removed.length === 1 && added.length === 1 && removed[0]!.kind === added[0]!.kind) {
    const before = removed[0]!;
    const after = added[0]!;
    if (before.kind === "participant" && after.kind === "participant") {
      const stableAlias = before.value.alias && before.value.alias === after.value.alias;
      const stableLabel = before.value.label === after.value.label;
      if (stableAlias || stableLabel) {
        const renamed = before.value.label !== after.value.label;
        return {
          title: renamed
            ? `Rename participant ${before.value.label} to ${after.value.label}`
            : `Modify participant ${after.value.label}`,
          detail: `A conservative match based on the unchanged ${stableAlias ? "alias" : "label"}.`,
          confidence: "confirmed",
        };
      }
      if (before.value.kind === after.value.kind)
        return {
          title: `Possible participant rename: ${before.value.label} → ${after.value.label}`,
          detail: "The declaration position and kind match, but no stable alias or label confirms identity.",
          confidence: "probable",
          rename: true,
        };
    }
    if (before.kind === "message" && after.kind === "message") {
      if (before.value.from === after.value.from && before.value.to === after.value.to) {
        return {
          title: `Change message ${after.value.from} → ${after.value.to}`,
          detail: `${before.value.label || "Unlabelled message"} → ${after.value.label || "unlabelled message"}`,
          confidence: "confirmed",
        };
      }
    }
  }
  if (!removed.length && added.length && added.every((item) => item.kind === "participant"))
    return {
      title: `Add participant${added.length === 1 ? ` ${added[0]!.value.label}` : `s (${added.length})`}`,
      detail: "All changed lines are recognized participant declarations.",
      confidence: "confirmed",
    };
  if (!added.length && removed.length && removed.every((item) => item.kind === "participant"))
    return {
      title: `Remove participant${removed.length === 1 ? ` ${removed[0]!.value.label}` : `s (${removed.length})`}`,
      detail: "All changed lines are recognized participant declarations.",
      confidence: "confirmed",
    };
  if (!removed.length && added.length && added.every((item) => item.kind === "message"))
    return {
      title: `Add message${added.length === 1 ? ` ${added[0]!.value.from} → ${added[0]!.value.to}` : `s (${added.length})`}`,
      detail: "All changed lines are recognized sequence messages.",
      confidence: "confirmed",
    };
  if (!added.length && removed.length && removed.every((item) => item.kind === "message"))
    return {
      title: `Remove message${removed.length === 1 ? ` ${removed[0]!.value.from} → ${removed[0]!.value.to}` : `s (${removed.length})`}`,
      detail: "All changed lines are recognized sequence messages.",
      confidence: "confirmed",
    };
  return {
    title: "Unclassified source change",
    detail: "Review the source lines directly. This change is not eligible for partial semantic acceptance.",
    confidence: "unclassified",
  };
}

/** Sequence review: participants and messages are matched by the parser's ids, line by line. */
export const sequenceReviewer: KindReviewerFactory = ({ leftSource, rightSource }) => {
  let leftItems: SequenceItem[] = [];
  let rightItems: SequenceItem[] = [];
  try {
    leftItems = sequenceItems(leftSource);
    rightItems = sequenceItems(rightSource);
  } catch {
    // Oversized or otherwise unparseable input still receives a bounded raw-source review.
  }
  return {
    describeHunk: (hunk) => {
      const removed = leftItems.filter(
        (item) => item.line >= hunk.startLeft && item.line < hunk.startLeft + hunk.deleteCount,
      );
      const added = rightItems.filter(
        (item) => item.line >= hunk.startRight && item.line < hunk.startRight + hunk.replacement.length,
      );
      return {
        describe: () => describeSequenceChange(removed, added),
        leftTargets: sequenceTargets(removed),
        rightTargets: sequenceTargets(added),
      };
    },
  };
};
