import { useState } from "react";
import type { DiagramKind } from "./model";
import { storageGet } from "./safe-storage";

/** What the user selects, as the hint names it. Exhaustive, so a new kind must say what it has. */
function hintObject(kind: DiagramKind): string {
  switch (kind) {
    case "gantt":
      return "task";
    case "sequence":
      return "participant or message";
    case "wbs":
      return "work package";
    case "activity":
      return "action";
    case "usecase":
      return "actor or use case";
    case "c4":
      return "person, system or container";
    case "state":
      return "state";
    case "mindmap":
    case "class":
    case "component":
    case "plantuml":
      return "object";
  }
}

export function WorkspaceHint({ kind }: { kind: DiagramKind }) {
  const key = `plantuml-ultimate.hint.${kind}`;
  const [open, setOpen] = useState(() => storageGet(key) !== "dismissed");
  const dismiss = () => {
    setOpen(false);
    try {
      localStorage.setItem(key, "dismissed");
    } catch {
      /* Keep dismissal for this mounted diagram. */
    }
  };
  const item = hintObject(kind);
  return (
    <span className="workspace-hint" data-inspector-trigger>
      <button type="button" aria-expanded={open} onClick={() => (open ? dismiss() : setOpen(true))}>
        Editing help
      </button>
      {open && (
        <span className="workspace-hint-content" role="note">
          Select a {item} to edit its properties. Use Insert to add another.
          {kind === "gantt" && " Drag a task edge to change duration, or use its inspector fields."}
          {kind === "state" && " Drag from one state to another to connect them, and press F2 to rename in place."}
          {kind === "sequence" && " Drag participants sideways and timeline elements vertically to reorder them."}
          <button type="button" aria-label="Dismiss editing hint" onClick={dismiss}>
            ×
          </button>
        </span>
      )}
    </span>
  );
}
