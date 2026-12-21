import { kindMenus } from "../../kind-ui-types";
import { ganttWiring } from "./kind-wiring";
import { ganttAnalysis } from "./kind-analysis";

/** UI descriptor for the gantt kind. Its preview, dialogs and inspectors are the default view, so they ship in the main chunk. */
export const ganttDescriptor = {
  preview: "eager",
  dialogs: "eager",
  inspector: "eager",
  ...ganttWiring,
  analysis: ganttAnalysis,
  menus: kindMenus({
    add: () => [
      { id: "task", label: "Task…", key: "T", dialog: { kind: "add-task" } },
      { id: "milestone", label: "Milestone…", key: "M", dialog: { kind: "add-milestone" } },
      { id: "divider", label: "Divider…", key: "D", dialog: { kind: "add-divider" } },
      { id: "closedDay", label: "Closed day…", action: "closed-day" },
    ],
    commands: {
      lead: [
        { id: "edit.add-task", label: "Add task…", category: "Edit", key: "T", dialog: { kind: "add-task" } },
        {
          id: "edit.add-dependency",
          label: "Add dependency…",
          category: "Insert",
          enabled: ({ readOnly, taskCount }) => !readOnly && taskCount >= 2,
          dialog: { kind: "add-dependency" },
        },
        {
          id: "edit.add-milestone",
          label: "Add milestone…",
          category: "Edit",
          key: "M",
          dialog: { kind: "add-milestone" },
        },
        { id: "edit.add-divider", label: "Add divider…", category: "Edit", key: "D", dialog: { kind: "add-divider" } },
        { id: "edit.project-calendar", label: "Calendar & schedule…", category: "Edit", action: "project-inspector" },
        { id: "edit.legend", label: "Legend labels…", category: "Edit", action: "legend-inspector" },
        { id: "view.reports", label: "Reports…", category: "View", action: "reports" },
        { id: "view.resource-workload", label: "Resource workload…", category: "View", action: "resource-panel" },
        {
          id: "view.delivery-scenario",
          label: "What-if scenario…",
          category: "View",
          dialog: { kind: "delivery-scenario" },
        },
      ],
      plan: [{ id: "plan.jira", label: "Jira…", category: "Plan", action: "jira" }],
      creation: [],
    },
    stageAdd: [
      { id: "task", label: "Task", dialog: { kind: "add-task" } },
      { id: "milestone", label: "Milestone", dialog: { kind: "add-milestone" } },
      { id: "divider", label: "Divider", dialog: { kind: "add-divider" } },
      {
        id: "dependency",
        label: "Dependency",
        dialog: { kind: "add-dependency" },
        when: ({ taskCount }) => taskCount >= 2,
      },
    ],
    stageRelate: "none",
    settings: {},
  }),
} as const;
