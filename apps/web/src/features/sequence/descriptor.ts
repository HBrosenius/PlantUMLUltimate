import type { ComponentProps } from "react";
import { featureSlot, kindMenus, previewSlot } from "../../kind-ui-types";
import { sequenceWiring } from "./kind-wiring";
import { sequenceAnalysis } from "./kind-analysis";

type Props = ComponentProps<typeof import("../../SequenceDiagramPreview").SequenceDiagramPreview>;

/** UI descriptor for the sequence kind. Imports only the `import()` thunk, so the preview stays in its own chunk. */
export const sequenceDescriptor = {
  preview: previewSlot<Props>(
    () => import("../../SequenceDiagramPreview").then((module) => ({ default: module.SequenceDiagramPreview })),
    "the sequence preview",
  ),
  dialogs: {
    forms: featureSlot<ComponentProps<typeof import("./SequenceDialogs").SequenceDialogs>>(
      () => import("./SequenceDialogs").then((module) => ({ default: module.SequenceDialogs })),
      "sequence forms",
      { silent: true },
    ),
  },
  inspector: {
    inspectors: featureSlot<ComponentProps<typeof import("./SequenceInspectors").SequenceInspectors>>(
      () => import("./SequenceInspectors").then((module) => ({ default: module.SequenceInspectors })),
      "sequence inspectors",
      { silent: true },
    ),
  },
  ...sequenceWiring,
  analysis: sequenceAnalysis,
  menus: kindMenus({
    add: () => [
      { id: "participant", label: "Participant…", key: "P", dialog: { kind: "add-sequence-participant" } },
      { id: "message", label: "Message…", key: "M", dialog: { kind: "add-sequence-message" } },
      {
        id: "fragment",
        label: "Combined fragment…",
        dialog: { kind: "add-sequence-structure", structureKind: "fragment" },
      },
      {
        id: "activation",
        label: "Activation…",
        dialog: { kind: "add-sequence-structure", structureKind: "activation" },
      },
      { id: "note", label: "Note…", dialog: { kind: "add-sequence-structure", structureKind: "note" } },
      {
        id: "sequenceSpacing",
        label: "Flow controls and page breaks…",
        dialog: { kind: "add-sequence-structure", structureKind: "separator" },
      },
      { id: "reference", label: "Reference…", dialog: { kind: "add-sequence-structure", structureKind: "reference" } },
      {
        id: "participantBox",
        label: "Participant box…",
        dialog: { kind: "add-sequence-structure", structureKind: "box" },
      },
    ],
    commands: {
      lead: [
        {
          id: "edit.add-participant",
          label: "Add participant…",
          category: "Edit",
          key: "P",
          dialog: { kind: "add-sequence-participant" },
        },
        {
          id: "edit.add-message",
          label: "Add message…",
          category: "Edit",
          key: "M",
          dialog: { kind: "add-sequence-message" },
        },
        {
          id: "edit.add-fragment",
          label: "Add combined fragment…",
          category: "Edit",
          dialog: { kind: "add-sequence-structure", structureKind: "fragment" },
        },
        {
          id: "edit.add-activation",
          label: "Add activation…",
          category: "Edit",
          dialog: { kind: "add-sequence-structure", structureKind: "activation" },
        },
        {
          id: "edit.add-note",
          label: "Add Sequence note…",
          category: "Edit",
          dialog: { kind: "add-sequence-structure", structureKind: "note" },
        },
      ],
      plan: [],
      creation: [
        {
          id: "edit.add-sequence-separator",
          label: "Add Sequence separator…",
          category: "Edit",
          dialog: { kind: "add-sequence-structure", structureKind: "separator" },
        },
        {
          id: "edit.add-sequence-reference",
          label: "Add Sequence reference…",
          category: "Edit",
          dialog: { kind: "add-sequence-structure", structureKind: "reference" },
        },
        {
          id: "edit.add-sequence-box",
          label: "Add Sequence box…",
          category: "Edit",
          dialog: { kind: "add-sequence-structure", structureKind: "box" },
        },
      ],
    },
    stageAdd: [
      { id: "participant", label: "Participant", dialog: { kind: "add-sequence-participant" } },
      { id: "message", label: "Message", dialog: { kind: "add-sequence-message" } },
      { id: "fragment", label: "Fragment", dialog: { kind: "add-sequence-structure", structureKind: "fragment" } },
      { id: "note", label: "Note", dialog: { kind: "add-sequence-structure", structureKind: "note" } },
    ],
    stageRelate: "none",
    settings: { ribbon: "sequence-settings", command: "sequence-settings" },
  }),
};
