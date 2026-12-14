import { parseGantt, type GanttDependency, type GanttTask } from "@plantuml-studio/diagram-gantt";
import { lineAt, type KindReviewerFactory } from "./kind-review";
import type { ReviewGroup, ReviewTarget } from "./semantic-review";

export type GanttItem = {
  kind: "task";
  line: number;
  declarationKind: GanttTask["declarations"][number]["kind"];
  value: GanttTask;
};
type GanttDependencyItem = { line: number; value: GanttDependency };

function ganttItems(source: string): GanttItem[] {
  return parseGantt(source).document.tasks.flatMap((value) =>
    value.declarations.map((declaration) => ({
      kind: "task" as const,
      line: lineAt(source, declaration.range.from),
      declarationKind: declaration.kind,
      value,
    })),
  );
}

function ganttDependencyItems(source: string): GanttDependencyItem[] {
  return parseGantt(source).document.dependencies.map((value) => ({
    line: lineAt(source, value.sourceRange.from),
    value,
  }));
}

function ganttTargets(items: readonly GanttItem[], dependencies: readonly GanttDependencyItem[]): ReviewTarget[] {
  const dependencyLines = new Set(dependencies.map((item) => item.line));
  const tasks = new Map(
    items.filter((item) => !dependencyLines.has(item.line)).map((item) => [item.value.id, item.value]),
  );
  return [
    ...[...tasks.values()].map((task) => ({ kind: "gantt-task" as const, id: task.id, label: task.label })),
    ...dependencies.map(({ value }) => ({
      kind: "gantt-dependency" as const,
      predecessorId: value.predecessorTaskId,
      successorId: value.successorTaskId,
    })),
  ];
}

function resourceNames(resources: GanttTask["resources"]): string[] {
  return (resources ?? []).map((resource) =>
    resource.allocation != null ? `${resource.value} (${resource.allocation}%)` : resource.value,
  );
}

function completionLabel(label: string, value: number): string {
  return value >= 100 ? `Mark ${label} as complete` : `Set ${label} to ${value}% complete`;
}

function describeGanttChange(
  removed: GanttItem[],
  added: GanttItem[],
  removedDependencies: GanttDependencyItem[],
  addedDependencies: GanttDependencyItem[],
  leftItems: GanttItem[] = [],
  rightItems: GanttItem[] = [],
  rightDependencies: GanttDependencyItem[] = [],
): Pick<ReviewGroup, "title" | "detail" | "confidence" | "rename"> {
  if (!removedDependencies.length && addedDependencies.length === 1) {
    const dependency = addedDependencies[0]!.value;
    return {
      title: `Add dependency ${dependency.predecessor.value} → ${dependency.successor.value}`,
      detail: "The added source is recognized as a Gantt dependency, not a new task.",
      confidence: "confirmed",
    };
  }
  if (removedDependencies.length === 1 && !addedDependencies.length) {
    const dependency = removedDependencies[0]!.value;
    return {
      title: `Remove dependency ${dependency.predecessor.value} → ${dependency.successor.value}`,
      detail: "The removed source is a recognized Gantt dependency.",
      confidence: "confirmed",
    };
  }
  if (removedDependencies.length === 1 && addedDependencies.length === 1) {
    const before = removedDependencies[0]!.value;
    const after = addedDependencies[0]!.value;
    if (before.predecessorTaskId === after.predecessorTaskId && before.successorTaskId === after.successorTaskId) {
      const signedOffset = (dependency: GanttDependency) =>
        (dependency.direction === "before" ? -1 : 1) * (dependency.offset?.value ?? 0);
      const beforeOffset = signedOffset(before);
      const afterOffset = signedOffset(after);
      if (before.relation === after.relation && beforeOffset !== afterOffset)
        return {
          title: `Move task ${after.successor.value} relative to ${after.predecessor.value}`,
          detail: `The dependency offset changes from ${beforeOffset} to ${afterOffset} days.`,
          confidence: "confirmed",
        };
      return {
        title: `Change dependency ${after.predecessor.value} → ${after.successor.value}`,
        detail: "Both dependency endpoints retain their parsed task identities.",
        confidence: "confirmed",
      };
    }
    return {
      title: `Reconnect dependency ${before.predecessor.value} → ${before.successor.value} as ${after.predecessor.value} → ${after.successor.value}`,
      detail: "One recognized dependency is replaced by another.",
      confidence: "confirmed",
    };
  }
  if (
    removed.length > 1 &&
    removed.length === added.length &&
    removed.every((item) => item.value.id === removed[0]!.value.id) &&
    added.every((item) => item.value.id === removed[0]!.value.id)
  )
    return {
      title: `Change schedule for ${added[0]!.value.label}`,
      detail: `A single transaction updates ${[...new Set(removed.map((item) => item.declarationKind))].join(" and ")}.`,
      confidence: "confirmed",
    };
  if (removed.length === 1 && added.length === 1) {
    const before = removed[0]!.value;
    const after = added[0]!.value;
    if (before.id === after.id) {
      if (before.label !== after.label && before.alias?.value === after.alias?.value)
        return {
          title: `Rename task ${before.label} to ${after.label}`,
          detail: "The unchanged task alias confirms identity; source review includes any other changed fields.",
          confidence: "confirmed",
        };
      if (
        removed[0]!.declarationKind === "duration" &&
        before.duration &&
        after.duration &&
        before.duration.value !== after.duration.value
      )
        return {
          title: `Change ${after.label} duration from ${before.duration.value} to ${after.duration.value} days`,
          detail: "The task identity is unchanged and both duration declarations are recognized.",
          confidence: "confirmed",
        };
      if (
        removed[0]!.declarationKind === "start" &&
        before.start &&
        after.start &&
        before.start.value !== after.start.value
      )
        return {
          title: `Move ${after.label} start from ${before.start.value} to ${after.start.value}`,
          detail: "The task identity is unchanged and both start declarations are recognized.",
          confidence: "confirmed",
        };
      if (removed[0]!.declarationKind === "end" && before.end && after.end && before.end.value !== after.end.value)
        return {
          title: `Change ${after.label} end from ${before.end.value} to ${after.end.value}`,
          detail: "The task identity is unchanged and both end declarations are recognized.",
          confidence: "confirmed",
        };
      if (
        removed[0]!.declarationKind === "completion" &&
        before.completion &&
        after.completion &&
        before.completion.value !== after.completion.value
      )
        return {
          title:
            after.completion.value >= 100
              ? `Mark ${after.label} as complete`
              : `Change ${after.label} completion from ${before.completion.value}% to ${after.completion.value}%`,
          detail: "The task identity is unchanged and both completion declarations are recognized.",
          confidence: "confirmed",
        };
      // Resource assignments are written inline on the same source line as the task's
      // duration/start/end declaration (see setTaskResources in operations.ts), so a resource
      // change is not tied to a distinct "resource" declarationKind — it can show up on a hunk
      // whose declarationKind is "duration", "start", "end", or anything else. Check it
      // independently of declarationKind rather than gating on removed[0].declarationKind.
      {
        const beforeNames = resourceNames(before.resources);
        const afterNames = resourceNames(after.resources);
        if (beforeNames.join(",") !== afterNames.join(",")) {
          if (!beforeNames.length && afterNames.length)
            return {
              title: `Assign ${after.label} to ${afterNames.join(", ")}`,
              detail: "The task identity is unchanged and a resource assignment was added.",
              confidence: "confirmed",
            };
          if (beforeNames.length && !afterNames.length)
            return {
              title: `Unassign ${after.label} from ${beforeNames.join(", ")}`,
              detail: "The task identity is unchanged and its resource assignment was removed.",
              confidence: "confirmed",
            };
          return {
            title: `Reassign ${after.label} from ${beforeNames.join(", ")} to ${afterNames.join(", ")}`,
            detail: "The task identity is unchanged and both resource assignments are recognized.",
            confidence: "confirmed",
          };
        }
      }
      return {
        title: `Modify task ${after.label}`,
        detail: "The declaration belongs to the same parsed task.",
        confidence: "confirmed",
      };
    }
    if (before.alias?.value && before.alias.value === after.alias?.value)
      return {
        title: `Rename task ${before.label} to ${after.label}`,
        detail: "A stable task alias confirms identity.",
        confidence: "confirmed",
      };
    if (removed[0]!.declarationKind === added[0]!.declarationKind)
      return {
        title: `Possible task rename: ${before.label} → ${after.label}`,
        detail: "The declaration stays in place with the same kind, but there is no stable alias to prove identity.",
        confidence: "probable",
        rename: true,
      };
  }
  if (!removed.length && added.length && added.every((item) => item.declarationKind === "milestone"))
    return {
      title: added.length === 1 ? `Add milestone ${added[0]!.value.label}` : `Add milestones (${added.length})`,
      detail:
        added.length === 1
          ? "The added declaration is recognized as a milestone."
          : "All added declarations are recognized as milestones.",
      confidence: "confirmed",
    };
  if (!removed.length && added.length === 1) {
    const addedItem = added[0]!;
    const existedBefore = leftItems.some((item) => item.value.id === addedItem.value.id);
    if (existedBefore) {
      const after = addedItem.value;
      if (addedItem.declarationKind === "completion" && after.completion)
        return {
          title: completionLabel(after.label, after.completion.value),
          detail: "The task already existed; a completion declaration was added to it.",
          confidence: "confirmed",
        };
      if (after.resources?.length)
        return {
          title: `Assign ${after.label} to ${resourceNames(after.resources).join(", ")}`,
          detail: "The task already existed; a resource assignment was added to it.",
          confidence: "confirmed",
        };
      return {
        title: `Modify task ${after.label}`,
        detail: "The task already existed; a new declaration was added to it.",
        confidence: "confirmed",
      };
    }
    return {
      title: `Add task ${addedItem.value.label}`,
      detail: "The added declaration is recognized.",
      confidence: "confirmed",
    };
  }
  if (!removed.length && added.length > 1) {
    const tasks = new Map(added.map((item) => [item.value.id, item.value]));
    const preExisting = [...tasks.values()].every((task) => leftItems.some((item) => item.value.id === task.id));
    return {
      title: preExisting ? `Modify tasks (${tasks.size})` : `Add tasks (${tasks.size})`,
      detail: preExisting
        ? "All changed declarations belong to tasks that already existed."
        : "All added declarations belong to recognized Gantt tasks.",
      confidence: "confirmed",
    };
  }
  if (removed.length && !added.length) {
    const tasks = new Map(removed.map((item) => [item.value.id, item.value]));
    const survivors = [...tasks.values()].filter((task) => rightItems.some((item) => item.value.id === task.id));
    if (survivors.length === tasks.size) {
      if (tasks.size === 1) {
        const task = survivors[0]!;
        const kinds = [...new Set(removed.map((item) => item.declarationKind))];
        const replacedByDependency =
          kinds.length === 1 &&
          kinds[0] === "start" &&
          rightDependencies.find((item) => item.value.successorTaskId === task.id)?.value;
        if (replacedByDependency)
          return {
            title: `Add dependency ${replacedByDependency.predecessor.value} → ${replacedByDependency.successor.value}`,
            detail: `${task.label}'s explicit start is removed here; the dependency that replaces it is added in another change.`,
            confidence: "confirmed",
          };
        const knownKinds = kinds.filter((kind) => kind !== "unknown");
        return {
          title: `Modify task ${task.label}`,
          detail: knownKinds.length
            ? `The task still exists; its ${knownKinds.join(" and ")} declaration was removed.`
            : "The task still exists; one of its declarations was removed.",
          confidence: "confirmed",
        };
      }
      return {
        title: `Modify tasks (${tasks.size})`,
        detail: "All removed declarations belong to tasks that still exist.",
        confidence: "confirmed",
      };
    }
    return {
      title: tasks.size === 1 ? `Remove task ${[...tasks.values()][0]!.label}` : `Remove tasks (${tasks.size})`,
      detail: "All removed declarations belong to recognized Gantt tasks.",
      confidence: "confirmed",
    };
  }
  return {
    title: "Unclassified source change",
    detail: "Review the source lines directly. This change is not eligible for partial semantic acceptance.",
    confidence: "unclassified",
  };
}

/**
 * Gantt review: tasks and dependencies are matched by id. A hunk whose lines are not all recognized task or
 * dependency declarations is left unclassified, and `refine` pairs hunks that are really one move, rename or
 * "start replaced by a dependency".
 */
export const ganttReviewer: KindReviewerFactory = ({ leftSource, rightSource, createGroup }) => {
  const leftGanttItems = ganttItems(leftSource);
  const rightGanttItems = ganttItems(rightSource);
  const leftGanttDependencies = ganttDependencyItems(leftSource);
  const rightGanttDependencies = ganttDependencyItems(rightSource);
  const createGroupAt = (
    id: string,
    startLeft: number,
    startRight: number,
    deleteCount: number,
    replacement: string[],
  ) => createGroup(id, { startLeft, startRight, deleteCount, replacement });
  return {
    describeHunk: (hunk) => {
      const { startLeft, startRight, deleteCount, replacement } = hunk;
      const removedGantt = leftGanttItems.filter(
        (item) => item.line >= startLeft && item.line < startLeft + deleteCount,
      );
      const addedGantt = rightGanttItems.filter(
        (item) => item.line >= startRight && item.line < startRight + replacement.length,
      );
      const removedGanttDependencies = leftGanttDependencies.filter(
        (item) => item.line >= startLeft && item.line < startLeft + deleteCount,
      );
      const addedGanttDependencies = rightGanttDependencies.filter(
        (item) => item.line >= startRight && item.line < startRight + replacement.length,
      );
      const changedLeftLines = leftSource.split("\n").slice(startLeft, startLeft + deleteCount);
      const covered = (lines: string[], first: number, items: GanttItem[], dependencies: GanttDependencyItem[]) =>
        lines.every(
          (line, offset) =>
            !line.trim() ||
            items.some((item) => item.line === first + offset && item.declarationKind !== "unknown") ||
            dependencies.some((item) => item.line === first + offset),
        );
      const ganttFullyCovered =
        covered(changedLeftLines, startLeft, removedGantt, removedGanttDependencies) &&
        covered(replacement, startRight, addedGantt, addedGanttDependencies);
      return {
        describe: () =>
          !ganttFullyCovered
            ? {
                title: "Unclassified source change",
                detail:
                  "This group includes source outside recognized task or dependency declarations. Review every changed line in Source.",
                confidence: "unclassified" as const,
              }
            : describeGanttChange(
                removedGantt,
                addedGantt,
                removedGanttDependencies,
                addedGanttDependencies,
                leftGanttItems,
                rightGanttItems,
                rightGanttDependencies,
              ),
        leftTargets: ganttTargets(removedGantt, removedGanttDependencies),
        rightTargets: ganttTargets(addedGantt, addedGanttDependencies),
      };
    },
    refine: (groups) => {
      {
        const beforeTasks = new Map(leftGanttItems.map((item) => [item.value.id, item.value]));
        const afterTasks = new Map(rightGanttItems.map((item) => [item.value.id, item.value]));
        const removedTasks = [...beforeTasks.values()].filter((task) => !afterTasks.has(task.id));
        const addedTasks = [...afterTasks.values()].filter((task) => !beforeTasks.has(task.id));
        if (groups.length > 1 && removedTasks.length === 1 && addedTasks.length === 1) {
          const before = removedTasks[0]!,
            after = addedTasks[0]!;
          for (const group of groups) {
            if (group.confidence === "unclassified") continue;
            if (
              [...group.leftTargets, ...group.rightTargets].some(
                (target) => target.kind === "gantt-task" && (target.id === before.id || target.id === after.id),
              )
            ) {
              group.title = `Possible task rename or replacement: ${before.label} → ${after.label}`;
              group.detail =
                "No stable identity confirms whether this is a rename or replacement. Review both source regions together; partial semantic acceptance is disabled.";
              group.confidence = "probable";
              delete group.rename;
            }
          }
        }
      }
      if (groups.some((group) => group.confidence === "unclassified")) return groups;
      const rightLines = rightSource.split("\n");
      if (groups.length === 2) {
        const removalIndex = groups.findIndex(
          (group) => group.deleteCount > 0 && group.replacement.every((line) => !line.trim()),
        );
        const additionIndex = groups.findIndex(
          (group) => group.deleteCount === 0 && group.replacement.some((line) => line.trim()),
        );
        const removal = groups[removalIndex];
        const addition = groups[additionIndex];
        const removedTasks = removal?.leftTargets.filter((target) => target.kind === "gantt-task") ?? [];
        const addedTasks = addition?.rightTargets.filter((target) => target.kind === "gantt-task") ?? [];
        const movedTaskId = removedTasks[0]?.id;
        const leftTask = leftGanttItems.find((item) => item.value.id === movedTaskId)?.value;
        const rightTask = rightGanttItems.find((item) => item.value.id === movedTaskId)?.value;
        const declarations = (source: string, task: GanttTask | undefined) =>
          task?.declarations
            .map((declaration) => source.slice(declaration.range.from, declaration.range.to))
            .join("\n");
        if (
          removal &&
          addition &&
          removedTasks.length === 1 &&
          addedTasks.length === 1 &&
          removedTasks[0]!.id === addedTasks[0]!.id &&
          declarations(leftSource, leftTask) === declarations(rightSource, rightTask)
        ) {
          const startLeft = Math.min(removal.startLeft, addition.startLeft);
          const endLeft = Math.max(removal.startLeft + removal.deleteCount, addition.startLeft + addition.deleteCount);
          const startRight = Math.min(removal.startRight, addition.startRight);
          const endRight = Math.max(
            removal.startRight + removal.replacement.length,
            addition.startRight + addition.replacement.length,
          );
          return [
            {
              id: groups[0]!.id,
              title: `Move task ${addedTasks[0]!.label}`,
              detail: "The task declarations are unchanged and moved together to a new position.",
              changeKind: "modified",
              confidence: "confirmed",
              startLeft,
              startRight,
              deleteCount: endLeft - startLeft,
              replacement: rightLines.slice(startRight, endRight),
              leftTargets: removedTasks,
              rightTargets: addedTasks,
            },
          ];
        }
      }
      const startReplacements = groups.map((group) => {
        const starts = leftGanttItems.filter(
          (item) =>
            item.declarationKind === "start" &&
            item.line >= group.startLeft &&
            item.line < group.startLeft + group.deleteCount,
        );
        return group.deleteCount === 1 && group.replacement.every((line) => !line.trim()) && starts.length === 1
          ? starts[0]
          : undefined;
      });
      const dependencyGroups = groups.map((group) =>
        rightGanttDependencies.filter(
          (item) => item.line >= group.startRight && item.line < group.startRight + group.replacement.length,
        ),
      );
      const dependencyGroupIndex = dependencyGroups.findIndex((items) => items.length > 1);
      if (
        dependencyGroupIndex >= 0 &&
        dependencyGroupIndex === groups.length - 1 &&
        startReplacements.slice(0, dependencyGroupIndex).every(Boolean) &&
        dependencyGroups.slice(0, dependencyGroupIndex).every((items) => items.length === 0)
      ) {
        const starts = startReplacements.slice(0, dependencyGroupIndex).filter(Boolean) as GanttItem[];
        const dependencies = dependencyGroups[dependencyGroupIndex]!;
        if (
          starts.length === dependencies.length &&
          dependencies.every((dependency) =>
            starts.some((start) => start.value.id === dependency.value.successorTaskId),
          )
        ) {
          const first = groups[0]!;
          const last = groups[dependencyGroupIndex]!;
          return [
            {
              id: first.id,
              title: `Add dependencies (${dependencies.length})`,
              detail: `${dependencies.length} explicit task starts are replaced by recognized dependencies. The source regions apply together.`,
              changeKind: "modified",
              confidence: "confirmed",
              startLeft: first.startLeft,
              startRight: first.startRight,
              deleteCount: last.startLeft + last.deleteCount - first.startLeft,
              replacement: rightLines.slice(first.startRight, last.startRight + last.replacement.length),
              leftTargets: groups.slice(0, dependencyGroupIndex).flatMap((group) => group.leftTargets),
              rightTargets: last.rightTargets,
            },
          ];
        }
      }
      const merged: ReviewGroup[] = [];
      for (let index = 0; index < groups.length; index += 1) {
        const removal = groups[index]!;
        const addition = groups[index + 1];
        const removedStarts = leftGanttItems.filter(
          (item) =>
            item.declarationKind === "start" &&
            item.line >= removal.startLeft &&
            item.line < removal.startLeft + removal.deleteCount,
        );
        const replacesOnlyStart =
          removal.deleteCount === 1 && removal.replacement.every((line) => !line.trim()) && removedStarts.length === 1;
        const matchingDependencies =
          addition && addition.deleteCount === 0 && replacesOnlyStart
            ? rightGanttDependencies.filter(
                (item) =>
                  item.line >= addition.startRight &&
                  item.line < addition.startRight + addition.replacement.length &&
                  item.value.successorTaskId === removedStarts[0]!.value.id,
              )
            : [];
        const dependencyItem = matchingDependencies.length === 1 ? matchingDependencies[0] : undefined;
        // The addition hunk may carry other changes besides the dependency that replaces the removed
        // start (for example a task added in a later revision). Carve the dependency line, plus any
        // blank lines around it, out of the hunk so the pairing is reviewed as one "Add dependency"
        // change and the remaining lines keep their own semantic description.
        const isBlank = (line: string) => !line.trim();
        let before = dependencyItem ? addition!.replacement.slice(0, dependencyItem.line - addition!.startRight) : [];
        let after = dependencyItem ? addition!.replacement.slice(dependencyItem.line - addition!.startRight + 1) : [];
        let leadingBlanks: string[] = [];
        let trailingBlanks: string[] = [];
        while (before.length && isBlank(before[before.length - 1]!)) leadingBlanks = [before.pop()!, ...leadingBlanks];
        while (after.length && isBlank(after[0]!)) trailingBlanks.push(after.shift()!);
        if (before.every(isBlank)) {
          leadingBlanks = [...before, ...leadingBlanks];
          before = [];
        }
        if (after.every(isBlank)) {
          trailingBlanks = [...trailingBlanks, ...after];
          after = [];
        }
        // When lines precede the dependency inside the hunk they must be applied as a separate group
        // that lands before the merged one, which only works when the removal preserves line count.
        const canSplit = !before.length || removal.deleteCount === removal.replacement.length;
        if (addition && dependencyItem && canSplit) {
          const dependency = dependencyItem.value;
          const dependencyLine = rightLines[dependencyItem.line]!;
          const dependencyTarget = ganttTargets([], [dependencyItem]);
          if (before.length)
            merged.push(createGroupAt(addition.id, addition.startLeft, addition.startRight, 0, [...before]));
          merged.push({
            id: removal.id,
            title: `Add dependency ${dependency.predecessor.value} → ${dependency.successor.value}`,
            detail: `${dependency.successor.value}'s explicit start is replaced by a dependency on ${dependency.predecessor.value}. Both source regions apply together.`,
            changeKind: "modified",
            confidence: "confirmed",
            startLeft: removal.startLeft,
            startRight: removal.startRight,
            deleteCount: addition.startLeft - removal.startLeft,
            replacement: [
              ...rightLines.slice(removal.startRight, addition.startRight),
              ...leadingBlanks,
              dependencyLine,
              ...trailingBlanks,
            ],
            leftTargets: removal.leftTargets,
            rightTargets: dependencyTarget,
          });
          if (after.length)
            merged.push(
              createGroupAt(
                `${addition.id}${before.length ? "-b" : ""}`,
                addition.startLeft,
                addition.startRight + addition.replacement.length - after.length,
                0,
                [...after],
              ),
            );
          index += 1;
          continue;
        }
        merged.push(removal);
      }
      return merged;
    },
  };
};
