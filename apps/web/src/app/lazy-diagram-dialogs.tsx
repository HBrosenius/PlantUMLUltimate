import type { ComponentProps } from "react";
import { lazyFeature, lazySlot } from "../lazy-feature";
import { activityDescriptor } from "../features/activity/descriptor";
import { c4Descriptor } from "../features/c4/descriptor";
import { kanbanDescriptor } from "../features/kanban/descriptor";
import { mindmapDescriptor } from "../features/mindmap/descriptor";
import { sequenceDescriptor } from "../features/sequence/descriptor";
import { stateDescriptor } from "../features/state/descriptor";
import { usecaseDescriptor } from "../features/usecase/descriptor";
import { wbsDescriptor } from "../features/wbs/descriptor";

// Per-kind dialogs and inspectors come from the descriptors' slots (C1, PR 5); the wrappers below keep the old names.
export const AddWbsNodeDialog = lazySlot(wbsDescriptor.dialogs.addNode);
export const MindmapPanels = lazySlot(mindmapDescriptor.dialogs.panels);
export const KanbanPanels = lazySlot(kanbanDescriptor.dialogs.panels);
export const C4Panels = lazySlot(c4Descriptor.dialogs.panels);
export const StatePanels = lazySlot(stateDescriptor.dialogs.panels);
export const WbsSettingsInspector = lazySlot(wbsDescriptor.inspector.settings);
export const WbsNodeInspector = lazySlot(wbsDescriptor.inspector.node);
export const WbsRelinkDialog = lazySlot(wbsDescriptor.dialogs.relink);
export const WbsLinkedDeleteDialog = lazySlot(wbsDescriptor.dialogs.linkedDelete);
export const WbsRelationshipInspector = lazySlot(wbsDescriptor.inspector.relationship);
export const ActivityDialogs = lazySlot(activityDescriptor.dialogs.forms);
export const SequenceDialogs = lazySlot(sequenceDescriptor.dialogs.forms);
export const UseCaseDialogs = lazySlot(usecaseDescriptor.dialogs.forms);

export const LinkedWorkPreviewDialog = lazyFeature<
  ComponentProps<typeof import("../projects/LinkedWorkPreviewDialog").LinkedWorkPreviewDialog>
>(
  () => import("../projects/LinkedWorkPreviewDialog").then((module) => ({ default: module.LinkedWorkPreviewDialog })),
  "the linked work preview",
);

// Opening from Git needs the network anyway, so nothing is lost offline by loading the picker on first use.
export const OpenFromGitDialog = lazyFeature<
  ComponentProps<typeof import("../features/git/OpenFromGitDialog").OpenFromGitDialog>
>(
  () => import("../features/git/OpenFromGitDialog").then((module) => ({ default: module.OpenFromGitDialog })),
  "the open-from-Git dialog",
  { silent: true },
);

// Only an "Open in PlantUML Ultimate" link shows this.
export const OpenFromLinkDialog = lazyFeature<
  ComponentProps<typeof import("../features/git/OpenFromLinkDialog").OpenFromLinkDialog>
>(
  () => import("../features/git/OpenFromLinkDialog").then((module) => ({ default: module.OpenFromLinkDialog })),
  "the review-link dialog",
  { silent: true },
);

export const ProposeChangeDialog = lazyFeature<
  ComponentProps<typeof import("../features/git/ProposeChangeDialog").ProposeChangeDialog>
>(
  () => import("../features/git/ProposeChangeDialog").then((module) => ({ default: module.ProposeChangeDialog })),
  "the propose-change dialog",
  { silent: true },
);

export const ProposeNewFileDialog = lazyFeature<
  ComponentProps<typeof import("../features/git/ProposeNewFileDialog").ProposeNewFileDialog>
>(
  () => import("../features/git/ProposeNewFileDialog").then((module) => ({ default: module.ProposeNewFileDialog })),
  "the propose-new-file dialog",
  { silent: true },
);

export const NewDocumentDialog = lazyFeature<ComponentProps<typeof import("../NewDocumentDialog").NewDocumentDialog>>(
  () => import("../NewDocumentDialog").then((module) => ({ default: module.NewDocumentDialog })),
  "the new document chooser",
  { silent: true },
);
