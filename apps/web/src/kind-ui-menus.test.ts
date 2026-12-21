import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/review-core";
import { describe, expect, it, vi } from "vitest";
import { KIND_UI, kindUi } from "./diagram-kinds";
import { NO_KIND_MENUS, runKindAction } from "./kind-ui-types";

describe("kind menus registry data", () => {
  it.each(DIAGRAM_KIND_ORDER)("%s has unique item ids on every surface", (kind) => {
    const { menus } = kindUi(kind);
    const unique = (ids: string[]) => expect(new Set(ids).size).toBe(ids.length);
    unique(menus.add({ kind, stateHasComposite: true }).map((item) => item.id));
    unique([...menus.commands.lead, ...menus.commands.plan, ...menus.commands.creation].map((item) => item.id));
    unique(menus.stageAdd.map((item) => item.id));
  });

  it("shares the class menus with component but words them for the component diagram", () => {
    expect(KIND_UI.component.menus).toBe(KIND_UI.class.menus);
    const labels = (kind: "class" | "component") =>
      KIND_UI.class.menus.add({ kind, stateHasComposite: false }).map((item) => item.label);
    expect(labels("class")[0]).toBe("Class, interface, or enum…");
    expect(labels("component")[0]).toBe("Component or infrastructure…");
  });

  it("gives the generic kind explicit empty menus", () => {
    expect(KIND_UI.plantuml.menus).toBe(NO_KIND_MENUS);
    expect(NO_KIND_MENUS.add({ kind: "plantuml", stateHasComposite: false })).toEqual([]);
  });

  it("starts a state transition from the selected state, and only then", () => {
    const relate = KIND_UI.state.menus.stageRelate;
    if (relate === "none") throw new Error("state has a relate action");
    expect(relate({ selection: undefined })).toEqual({ kind: "add-state-transition" });
    expect(relate({ selection: { kind: "state-node", id: "state:Idle", label: "Idle" } as never })).toEqual({
      kind: "add-state-transition",
      from: "Idle",
    });
  });

  it("runs an item as a dialog or as a named handler, and ignores a handler the surface lacks", () => {
    const handlers = { openDialog: vi.fn(), reports: vi.fn() };
    runKindAction({ dialog: { kind: "add-task" } }, handlers);
    runKindAction({ action: "reports" }, handlers);
    runKindAction({ action: "jira" }, handlers);
    expect(handlers.openDialog).toHaveBeenCalledExactlyOnceWith({ kind: "add-task" });
    expect(handlers.reports).toHaveBeenCalledOnce();
  });
});
