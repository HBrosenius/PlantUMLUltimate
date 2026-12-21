import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { c4Wiring } from "./kind-wiring";
import { c4Analysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../C4DiagramPreview").C4DiagramPreview>;

/** UI descriptor for the c4 kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const c4Descriptor = {
  preview: previewSlot<Props>(
    () => import("../../C4DiagramPreview").then((module) => ({ default: module.C4DiagramPreview })),
    "the C4 preview",
  ),
  dialogs: {
    panels: featureSlot<ComponentProps<typeof import("./C4Panels").C4Panels>>(
      () => import("./C4Panels").then((module) => ({ default: module.C4Panels })),
      "the C4 editor",
    ),
  },
  inspector: "with-dialogs" as const,
  ...c4Wiring,
  analysis: c4Analysis,
  menus: kindMenus({
    add: () => [
      { id: "c4Person", label: "Person…", dialog: { kind: "add-c4-element", elementKind: "person" } },
      { id: "c4System", label: "Software system…", dialog: { kind: "add-c4-element", elementKind: "system" } },
      { id: "c4Container", label: "Container…", dialog: { kind: "add-c4-element", elementKind: "container" } },
      { id: "c4Component", label: "Component…", dialog: { kind: "add-c4-element", elementKind: "component" } },
      { id: "c4Boundary", label: "Boundary…", dialog: { kind: "add-c4-boundary" } },
      { id: "c4Node", label: "Deployment node…", dialog: { kind: "add-c4-boundary", boundaryKind: "Deployment_Node" } },
      { id: "c4Relationship", label: "Relationship…", dialog: { kind: "add-c4-relationship" } },
    ],
    commands: {
      lead: [],
      plan: [],
      creation: [
        {
          id: "edit.add-c4-person",
          label: "Add person…",
          category: "Edit",
          dialog: { kind: "add-c4-element", elementKind: "person" },
        },
        {
          id: "edit.add-c4-system",
          label: "Add system…",
          category: "Edit",
          dialog: { kind: "add-c4-element", elementKind: "system" },
        },
        {
          id: "edit.add-c4-container",
          label: "Add container…",
          category: "Edit",
          dialog: { kind: "add-c4-element", elementKind: "container" },
        },
        {
          id: "edit.add-c4-component",
          label: "Add component…",
          category: "Edit",
          dialog: { kind: "add-c4-element", elementKind: "component" },
        },
        { id: "edit.add-c4-boundary", label: "Add boundary…", category: "Edit", dialog: { kind: "add-c4-boundary" } },
        {
          id: "edit.add-c4-relationship",
          label: "Add relationship…",
          category: "Edit",
          dialog: { kind: "add-c4-relationship" },
        },
      ],
    },
    stageAdd: [
      { id: "person", label: "Person", dialog: { kind: "add-c4-element", elementKind: "person" } },
      { id: "system", label: "System", dialog: { kind: "add-c4-element", elementKind: "system" } },
      { id: "container", label: "Container", dialog: { kind: "add-c4-element", elementKind: "container" } },
      { id: "component", label: "Component", dialog: { kind: "add-c4-element", elementKind: "component" } },
      { id: "boundary", label: "Boundary", dialog: { kind: "add-c4-boundary" } },
      { id: "relationship", label: "Relationship", dialog: { kind: "add-c4-relationship" } },
    ],
    stageRelate: () => ({ kind: "add-c4-relationship" }),
    settings: { ribbon: "c4-settings", command: "c4-settings" },
  }),
};
