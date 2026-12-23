import type { DiagramKind } from "@plantuml-studio/document-format";
import type { KindUi } from "./kind-ui-types";
import { activityDescriptor } from "./features/activity/descriptor";
import { c4Descriptor } from "./features/c4/descriptor";
import { classDescriptor } from "./features/class/descriptor";
import { ganttDescriptor } from "./features/gantt/descriptor";
import { kanbanDescriptor } from "./features/kanban/descriptor";
import { mindmapDescriptor } from "./features/mindmap/descriptor";
import { plantumlDescriptor } from "./features/plantuml/descriptor";
import { sequenceDescriptor } from "./features/sequence/descriptor";
import { stateDescriptor } from "./features/state/descriptor";
import { usecaseDescriptor } from "./features/usecase/descriptor";
import { wbsDescriptor } from "./features/wbs/descriptor";

/**
 * The web UI registry, one entry per diagram kind. This module imports only types, plain data and `import()`
 * thunks (through the descriptors), so it is safe in the main chunk: no preview, parser or dialog is reached
 * until a slot's loader runs. `component` shares the class descriptor. A missing kind fails to compile.
 */
export const KIND_UI: { [K in DiagramKind]: KindUi } = {
  sequence: sequenceDescriptor,
  gantt: ganttDescriptor,
  c4: c4Descriptor,
  state: stateDescriptor,
  mindmap: mindmapDescriptor,
  wbs: wbsDescriptor,
  kanban: kanbanDescriptor,
  class: classDescriptor,
  usecase: usecaseDescriptor,
  activity: activityDescriptor,
  component: classDescriptor,
  plantuml: plantumlDescriptor,
};

export function kindUi(kind: DiagramKind): KindUi {
  return KIND_UI[kind];
}
