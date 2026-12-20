import type { ComponentType } from "react";
import { lazyFeature } from "../lazy-feature";
import type { PreviewSlot } from "../kind-ui-types";
import { activityDescriptor } from "../features/activity/descriptor";
import { c4Descriptor } from "../features/c4/descriptor";
import { classDescriptor } from "../features/class/descriptor";
import { mindmapDescriptor } from "../features/mindmap/descriptor";
import { plantumlDescriptor } from "../features/plantuml/descriptor";
import { sequenceDescriptor } from "../features/sequence/descriptor";
import { stateDescriptor } from "../features/state/descriptor";
import { usecaseDescriptor } from "../features/usecase/descriptor";
import { wbsDescriptor } from "../features/wbs/descriptor";

/** Wraps a registry preview slot in the shared Suspense and error boundary. Props stay typed per kind. */
function lazyPreview<P extends object>(slot: PreviewSlot<P>): ComponentType<P> {
  return lazyFeature<P>(slot.load, slot.name);
}

export const SequenceDiagramPreview = lazyPreview(sequenceDescriptor.preview);
export const UseCaseDiagramPreview = lazyPreview(usecaseDescriptor.preview);
export const ClassDiagramPreview = lazyPreview(classDescriptor.preview);
export const ActivityDiagramPreview = lazyPreview(activityDescriptor.preview);
export const MindmapDiagramPreview = lazyPreview(mindmapDescriptor.preview);
export const StateDiagramPreview = lazyPreview(stateDescriptor.preview);
export const PlantUmlPreview = lazyPreview(plantumlDescriptor.preview);
export const C4DiagramPreview = lazyPreview(c4Descriptor.preview);
export const WbsDiagramPreview = lazyPreview(wbsDescriptor.preview);
