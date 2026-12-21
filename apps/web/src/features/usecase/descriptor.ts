import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { usecaseWiring } from "./kind-wiring";
import { usecaseAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../UseCaseDiagramPreview").UseCaseDiagramPreview>;

/** UI descriptor for the usecase kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const usecaseDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../UseCaseDiagramPreview").then((module) => ({ default: module.UseCaseDiagramPreview })),
    "the use case preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./UseCaseDialogs").UseCaseDialogs>>(
      () => import("./UseCaseDialogs").then((module) => ({ default: module.UseCaseDialogs })),
      "use case forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./UseCaseInspectors").UseCaseInspectors>>(
      () => import("./UseCaseInspectors").then((module) => ({ default: module.UseCaseInspectors })),
      "use case inspectors",
      { silent: true },
    ),
  },
  ...usecaseWiring,
  analysis: usecaseAnalysis,
  menus: kindMenus({
    add: () => [
      { id: "useCaseActor", label: "Actor…", key: "A", dialog: { kind: "add-usecase-element", elementKind: "actor" } },
      { id: "useCase", label: "Use case…", key: "U", dialog: { kind: "add-usecase-element", elementKind: "usecase" } },
      { id: "useCaseRelationship", label: "Relationship…", dialog: { kind: "add-usecase-relationship" } },
      { id: "useCasePackage", label: "Package or boundary…", dialog: { kind: "add-usecase-package" } },
      { id: "useCaseNote", label: "Note…", dialog: { kind: "add-usecase-note" } },
    ],
    commands: {
      lead: [],
      plan: [],
      creation: [
        {
          id: "edit.add-usecase-actor",
          label: "Add actor…",
          category: "Edit",
          dialog: { kind: "add-usecase-element", elementKind: "actor" },
        },
        {
          id: "edit.add-usecase",
          label: "Add use case…",
          category: "Edit",
          dialog: { kind: "add-usecase-element", elementKind: "usecase" },
        },
        {
          id: "edit.add-usecase-relationship",
          label: "Add relationship…",
          category: "Edit",
          dialog: { kind: "add-usecase-relationship" },
        },
        {
          id: "edit.add-usecase-package",
          label: "Add package…",
          category: "Edit",
          dialog: { kind: "add-usecase-package" },
        },
        { id: "edit.add-usecase-note", label: "Add note…", category: "Edit", dialog: { kind: "add-usecase-note" } },
      ],
    },
    stageAdd: [
      { id: "actor", label: "Actor", dialog: { kind: "add-usecase-element", elementKind: "actor" } },
      { id: "usecase", label: "Use case", dialog: { kind: "add-usecase-element", elementKind: "usecase" } },
      { id: "relationship", label: "Relationship", dialog: { kind: "add-usecase-relationship" } },
    ],
    stageRelate: () => ({ kind: "add-usecase-relationship" }),
    settings: { ribbon: "usecase-settings", command: "usecase-settings" },
  }),
};
