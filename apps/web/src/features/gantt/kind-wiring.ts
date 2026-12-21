import type { DiagramOutlineEntry } from "../../diagram-outline";
import { findTaskAt } from "@plantuml-studio/diagram-gantt";
import { cssEscape as escape, rangeOf, unionRange as union } from "../../stage/stage-shape";
import { kindWiring, type KindMultiSelect } from "../../kind-wiring-types";

/** Gantt has no multi-select: its tasks are selected one at a time on the timeline. */
const MULTI_SELECT: KindMultiSelect = {
  enabled: false,
  shiftDragReorders: false,
  enterNeedsCtrl: false,
  branchStyle: false,
};

export const ganttWiring = kindWiring({
  outline: {
    extras: ({ parseResult, entry, named }) => {
      const extras: DiagramOutlineEntry[] = [];
      parseResult.document.dependencies.forEach((item, index) =>
        extras.push(
          entry(
            `dependency:${index}`,
            "gantt-dependency",
            "Dependency",
            `${named(item.predecessorTaskId)} → ${named(item.successorTaskId)}`,
            item.sourceRange,
            { type: "gantt-dependency", index },
            "Dependencies",
          ),
        ),
      );
      parseResult.document.dividers.forEach((item, index) =>
        extras.push(
          entry(`divider:${index}`, "gantt-divider", "Divider", item.label, item.sourceRange, {
            type: "gantt-divider",
            index,
          }),
        ),
      );
      parseResult.document.verticalSeparators.forEach((item, index) =>
        extras.push(
          entry(
            `separator:${index}`,
            "gantt-separator",
            "Separator",
            `${item.taskLabel} ${item.anchor} ${item.direction} ${Math.abs(item.offset)} day${Math.abs(item.offset) === 1 ? "" : "s"}`,
            item.sourceRange,
            { type: "gantt-separator", index },
          ),
        ),
      );
      return extras;
    },
  },
  editor: {
    onCursor: (c) => {
      const occurrence = c.symbolAt(c.position);
      c.trackSymbol(occurrence);
      c.setSourceHighlightedTaskId(
        occurrence?.kind === "task" ? occurrence.key : findTaskAt(c.parseResult.document, c.position)?.id,
      );
    },
  },
  selection: {
    describe: (input) => {
      if (input.task) {
        const { task } = input;
        return {
          kind: task.milestone ? "gantt-milestone" : "gantt-task",
          id: task.id,
          label: task.label,
          range: union([rangeOf(task), ...task.declarations.map(rangeOf)]),
          anchor: `[data-task-id="${escape(task.id)}"]`,
          neighbours: "[data-task-id]",
        };
      }
      if (input.dependency && input.dependencyIndex !== undefined) {
        const { dependency } = input;
        return {
          kind: "gantt-dependency",
          id: String(input.dependencyIndex),
          label: `${dependency.predecessorTaskId} → ${dependency.successorTaskId}`,
          range: union([rangeOf(dependency)]),
          anchor: `[data-dependency-index="${input.dependencyIndex}"]`,
          neighbours: "[data-task-id]",
        };
      }
      if (input.dividerIndex !== undefined) {
        return {
          kind: "gantt-divider",
          id: String(input.dividerIndex),
          label: "Divider",
          range: union([rangeOf(input.divider), input.selectionRange]),
        };
      }
      const separator = input.items?.["gantt-separator"];
      if (separator)
        return {
          kind: "gantt-separator",
          id: separator.id ?? "separator",
          label: "Separator",
          range: union([rangeOf(separator), input.selectionRange]),
        };
      return undefined;
    },
    restore: (c, position) => {
      const task = findTaskAt(c.parseResult.document, position);
      if (task) c.selectTask(task.id);
    },
  },
  multiSelect: MULTI_SELECT,
});
