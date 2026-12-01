import type { AppDialog } from "../../use-app-dialog";
import { InlineLabelEditor } from "../../InlineLabelEditor";
import {
  AddStateHistoryDialog,
  AddStateNodeDialog,
  AddStateNoteDialog,
  AddStateTransitionDialog,
} from "./StateDialogs";
import {
  StateNodeInspector,
  StateNoteInspector,
  StateSettingsInspector,
  StateTransitionInspector,
  StateUnmanagedInspector,
} from "./StateInspectors";
import type { StateEditor } from "./use-state-editor";

/** Every State panel in one mount point: the add dialogs and the inspectors. `DiagramDialogs` renders this for State documents only. */
export function StatePanels({
  state,
  dialog,
  closeDialog,
  multiple,
}: {
  state: StateEditor;
  dialog: AppDialog | undefined;
  closeDialog(kind: AppDialog["kind"]): void;
  /** Several diagram elements are selected: the single-object inspectors stay closed. */
  multiple: boolean;
}) {
  const { document, selectedState, selectedTransition, selectedNote, selectedUnmanaged, inlineRename } = state;
  return (
    <>
      {dialog?.kind === "add-state-node" && (
        <AddStateNodeDialog
          initialKind={dialog.nodeKind}
          document={document}
          onAdd={state.addState}
          onClose={() => closeDialog("add-state-node")}
        />
      )}
      {dialog?.kind === "add-state-transition" && (
        <AddStateTransitionDialog
          initialFrom={dialog.from}
          initialTo={dialog.to}
          document={document}
          onAdd={state.addTransition}
          onClose={() => closeDialog("add-state-transition")}
        />
      )}
      {dialog?.kind === "add-state-history" && (
        <AddStateHistoryDialog
          initialDeep={dialog.deep ?? false}
          document={document}
          onAdd={state.addHistory}
          onClose={() => closeDialog("add-state-history")}
        />
      )}
      {dialog?.kind === "add-state-note" && (
        <AddStateNoteDialog document={document} onAdd={state.addNote} onClose={() => closeDialog("add-state-note")} />
      )}
      {state.settingsOpen && (
        <StateSettingsInspector document={document} onApply={state.applySettings} onClose={state.closeSettings} />
      )}
      {selectedState && !multiple && (
        <StateNodeInspector
          key={selectedState.id}
          state={selectedState}
          document={document}
          onRename={(name) => state.rename(selectedState.id, name)}
          onLabel={(label) => state.setLabel(selectedState.id, label)}
          onKind={(kind) => state.setKind(selectedState.id, kind)}
          onDescription={(text) => state.setDescription(selectedState.id, text)}
          onMove={(parent, region) => state.moveTo(selectedState.id, parent, region)}
          onMakeComposite={() => state.makeCompositeOf(selectedState.id)}
          onAddRegion={(separator) => state.addRegionTo(selectedState.id, separator)}
          onRemoveRegion={(index, merge) => state.removeRegionOf(selectedState.id, index, merge)}
          onDelete={() => void state.removeState(selectedState)}
          onClose={state.clearSelection}
        />
      )}
      {selectedTransition && !multiple && (
        <StateTransitionInspector
          key={selectedTransition.id}
          transition={selectedTransition}
          document={document}
          onUpdate={(input) =>
            state.updateTransitionFields(
              selectedTransition.id,
              input,
              input.label !== undefined ? "Change transition label" : "Change transition",
            )
          }
          onReverse={() => state.reverse(selectedTransition.id)}
          onDelete={() => void state.removeTransition(selectedTransition)}
          onClose={state.clearSelection}
        />
      )}
      {selectedNote && !multiple && (
        <StateNoteInspector
          key={selectedNote.id}
          note={selectedNote}
          document={document}
          onUpdate={(input) => state.updateNoteFields(selectedNote.id, input)}
          onDelete={() => void state.removeNote(selectedNote)}
          onClose={state.clearSelection}
        />
      )}
      {selectedUnmanaged && !multiple && (
        <StateUnmanagedInspector item={selectedUnmanaged} onClose={state.clearSelection} />
      )}
      {inlineRename && (
        <InlineLabelEditor
          value={inlineRename.value}
          anchor={inlineRename.anchor}
          current={state.source === inlineRename.source}
          validate={state.validateInlineRename}
          onApply={state.applyInlineRename}
          onClose={state.closeInlineRename}
        />
      )}
    </>
  );
}
