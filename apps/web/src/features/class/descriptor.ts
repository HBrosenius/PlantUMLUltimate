import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { classWiring } from "./kind-wiring";
import { classAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../ClassDiagramPreview").ClassDiagramPreview>;

/** UI descriptor for the class kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const classDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../ClassDiagramPreview").then((module) => ({ default: module.ClassDiagramPreview })),
    "the class preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./ClassDialogs").ClassDialogs>>(
      () => import("./ClassDialogs").then((module) => ({ default: module.ClassDialogs })),
      "class forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./ClassInspectors").ClassInspectors>>(
      () => import("./ClassInspectors").then((module) => ({ default: module.ClassInspectors })),
      "class inspectors",
      { silent: true },
    ),
  },
  ...classWiring,
  analysis: classAnalysis,
  menus: kindMenus({
    add: ({ kind }) => [
      {
        id: "classEntity",
        label: kind === "component" ? "Component or infrastructure…" : "Class, interface, or enum…",
        dialog: { kind: "add-class-entity" },
      },
      { id: "classRelationship", label: "Relationship…", dialog: { kind: "add-class-relationship" } },
      {
        id: "classPackage",
        label: kind === "component" ? "Package or node…" : "Package or namespace…",
        dialog: { kind: "add-class-package" },
      },
      { id: "classNote", label: "Note…", dialog: { kind: "add-class-note" } },
    ],
    commands: {
      lead: [],
      plan: [],
      creation: [
        { id: "edit.add-class-entity", label: "Add entity…", category: "Edit", dialog: { kind: "add-class-entity" } },
        {
          id: "edit.add-class-relationship",
          label: "Add relationship…",
          category: "Edit",
          dialog: { kind: "add-class-relationship" },
        },
        {
          id: "edit.add-class-package",
          label: "Add package…",
          category: "Edit",
          dialog: { kind: "add-class-package" },
        },
        { id: "edit.add-class-note", label: "Add note…", category: "Edit", dialog: { kind: "add-class-note" } },
      ],
    },
    stageAdd: [
      { id: "entity", label: "Element", dialog: { kind: "add-class-entity" } },
      { id: "relationship", label: "Relationship", dialog: { kind: "add-class-relationship" } },
    ],
    stageRelate: () => ({ kind: "add-class-relationship" }),
    settings: { ribbon: "class-settings", command: "class-settings" },
  }),
};
