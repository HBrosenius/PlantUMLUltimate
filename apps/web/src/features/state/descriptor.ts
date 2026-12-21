import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { stateWiring } from "./kind-wiring";
import { stateAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../StateDiagramPreview").StateDiagramPreview>;

/** UI descriptor for the state kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const stateDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../StateDiagramPreview").then((module) => ({ default: module.StateDiagramPreview })),
    "the state preview",
  ),
  dialogs: {
    panels: featureSlot<ComponentProps<typeof import("./StatePanels").StatePanels>>(
      () => import("./StatePanels").then((module) => ({ default: module.StatePanels })),
      "the state editor",
    ),
  },
  inspector: "with-dialogs" as const,
  ...stateWiring,
  analysis: stateAnalysis,
  menus: kindMenus({
    add: ({ stateHasComposite }) => [
      { id: "stateState", label: "State…", dialog: { kind: "add-state-node", nodeKind: "state" } },
      { id: "stateComposite", label: "Composite state…", dialog: { kind: "add-state-node", nodeKind: "composite" } },
      { id: "stateInitial", label: "Initial state", dialog: { kind: "add-state-transition", from: "[*]" } },
      { id: "stateFinal", label: "Final state", dialog: { kind: "add-state-transition", to: "[*]" } },
      { id: "stateChoice", label: "Choice…", dialog: { kind: "add-state-node", nodeKind: "choice" } },
      { id: "stateForkJoin", label: "Fork/Join…", dialog: { kind: "add-state-node", nodeKind: "fork" } },
      { id: "stateTransition", label: "Transition…", dialog: { kind: "add-state-transition" } },
      { id: "stateNote", label: "Note…", dialog: { kind: "add-state-note" } },
      // History and the border points belong to a composite, so they are offered only when the diagram has one.
      ...(stateHasComposite
        ? ([
            { id: "stateHistory", label: "History…", dialog: { kind: "add-state-history" } },
            { id: "stateDeepHistory", label: "Deep history…", dialog: { kind: "add-state-history", deep: true } },
            {
              id: "stateEntryPoint",
              label: "Entry point…",
              dialog: { kind: "add-state-node", nodeKind: "entryPoint" },
            },
            { id: "stateExitPoint", label: "Exit point…", dialog: { kind: "add-state-node", nodeKind: "exitPoint" } },
          ] as const)
        : []),
    ],
    commands: {
      lead: [],
      plan: [],
      creation: [
        {
          id: "edit.add-state-state",
          label: "Add state…",
          category: "Edit",
          dialog: { kind: "add-state-node", nodeKind: "state" },
        },
        {
          id: "edit.add-state-composite",
          label: "Add composite state…",
          category: "Edit",
          dialog: { kind: "add-state-node", nodeKind: "composite" },
        },
        {
          id: "edit.add-state-initial",
          label: "Add initial state…",
          category: "Edit",
          dialog: { kind: "add-state-transition", from: "[*]" },
        },
        {
          id: "edit.add-state-final",
          label: "Add final state…",
          category: "Edit",
          dialog: { kind: "add-state-transition", to: "[*]" },
        },
        {
          id: "edit.add-state-choice",
          label: "Add choice…",
          category: "Edit",
          dialog: { kind: "add-state-node", nodeKind: "choice" },
        },
        {
          id: "edit.add-state-forkjoin",
          label: "Add fork or join…",
          category: "Edit",
          dialog: { kind: "add-state-node", nodeKind: "fork" },
        },
        {
          id: "edit.add-state-transition",
          label: "Add transition…",
          category: "Edit",
          dialog: { kind: "add-state-transition" },
        },
        { id: "edit.add-state-note", label: "Add state note…", category: "Edit", dialog: { kind: "add-state-note" } },
        {
          id: "edit.add-state-history",
          label: "Add history…",
          category: "Edit",
          dialog: { kind: "add-state-history" },
        },
        {
          id: "edit.add-state-deephistory",
          label: "Add deep history…",
          category: "Edit",
          dialog: { kind: "add-state-history", deep: true },
        },
        {
          id: "edit.add-state-entrypoint",
          label: "Add entry point…",
          category: "Edit",
          dialog: { kind: "add-state-node", nodeKind: "entryPoint" },
        },
        {
          id: "edit.add-state-exitpoint",
          label: "Add exit point…",
          category: "Edit",
          dialog: { kind: "add-state-node", nodeKind: "exitPoint" },
        },
      ],
    },
    stageAdd: [
      { id: "state", label: "State", dialog: { kind: "add-state-node", nodeKind: "state" } },
      { id: "composite", label: "Composite", dialog: { kind: "add-state-node", nodeKind: "composite" } },
      { id: "choice", label: "Choice", dialog: { kind: "add-state-node", nodeKind: "choice" } },
      { id: "transition", label: "Transition", dialog: { kind: "add-state-transition" } },
      { id: "note", label: "Note", dialog: { kind: "add-state-note" } },
    ],
    // A selected state starts the transition from itself.
    stageRelate: ({ selection }) => {
      const from = selection?.kind === "state-node" ? selection.id.slice("state:".length) : undefined;
      return { kind: "add-state-transition", ...(from ? { from } : {}) };
    },
    settings: { ribbon: "state-settings", command: "state-settings" },
  }),
};
