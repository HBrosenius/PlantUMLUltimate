import { DIAGRAM_KIND_ORDER } from "@plantuml-studio/document-format";
import { describe, expect, it } from "vitest";
import { KIND_UI, kindUi } from "./diagram-kinds";

describe("web UI registry", () => {
  it("has exactly one entry for every diagram kind", () => {
    expect(Object.keys(KIND_UI).sort()).toEqual([...DIAGRAM_KIND_ORDER].sort());
  });

  it("gives every kind a preview slot or an explicit decision", () => {
    for (const kind of DIAGRAM_KIND_ORDER) {
      const slot = kindUi(kind).preview;
      expect(slot === "eager" || slot === "none" || typeof slot.load === "function", kind).toBe(true);
    }
  });

  it("keeps the gantt preview in the main chunk and every other kind lazy", () => {
    expect(kindUi("gantt").preview).toBe("eager");
    for (const kind of DIAGRAM_KIND_ORDER.filter((item) => item !== "gantt")) {
      expect(typeof kindUi(kind).preview, kind).toBe("object");
    }
  });

  it("resolves every preview thunk to a component", async () => {
    for (const kind of DIAGRAM_KIND_ORDER) {
      const slot = kindUi(kind).preview;
      if (slot === "eager" || slot === "none") continue;
      const loaded = await slot.load();
      expect(["function", "object"], kind).toContain(typeof loaded.default);
      expect(loaded.default, kind).toBeTruthy();
    }
  }, 30_000);

  it("gives every kind a dialogs slot and an inspector slot, or an explicit decision", () => {
    for (const kind of DIAGRAM_KIND_ORDER) {
      const { dialogs, inspector } = kindUi(kind);
      expect(["eager", "none"].includes(dialogs as string) || typeof dialogs === "object", `${kind} dialogs`).toBe(
        true,
      );
      expect(
        ["eager", "none", "with-dialogs"].includes(inspector as string) || typeof inspector === "object",
        `${kind} inspector`,
      ).toBe(true);
    }
  });

  it("keeps the gantt dialogs and inspectors eager and gives the generic kind none", () => {
    expect(kindUi("gantt").dialogs).toBe("eager");
    expect(kindUi("gantt").inspector).toBe("eager");
    expect(kindUi("plantuml").dialogs).toBe("none");
    expect(kindUi("plantuml").inspector).toBe("none");
  });

  it("shares the class dialogs and inspectors with the component kind", () => {
    expect(kindUi("component").dialogs).toBe(kindUi("class").dialogs);
    expect(kindUi("component").inspector).toBe(kindUi("class").inspector);
  });

  it("keeps the C4, state and mindmap inspectors in their panels chunk", () => {
    for (const kind of ["c4", "state", "mindmap"] as const) {
      expect(kindUi(kind).inspector, kind).toBe("with-dialogs");
      expect(Object.keys(kindUi(kind).dialogs), kind).toEqual(["panels"]);
    }
  });

  it("resolves every dialog and inspector thunk to a component", async () => {
    for (const kind of DIAGRAM_KIND_ORDER) {
      const { dialogs, inspector } = kindUi(kind);
      for (const group of [dialogs, inspector]) {
        if (typeof group === "string") continue;
        for (const [role, slot] of Object.entries(group)) {
          const loaded = await slot.load();
          expect(loaded.default, `${kind} ${role}`).toBeTruthy();
        }
      }
    }
  }, 60_000);
  it("gives every kind outline, editor, selection and multi-select wiring", () => {
    for (const kind of DIAGRAM_KIND_ORDER) {
      const { outline, editor, selection, multiSelect } = kindUi(kind);
      expect(typeof editor.onCursor, `${kind} editor`).toBe("function");
      expect(typeof outline, `${kind} outline`).toBe("object");
      expect(typeof selection, `${kind} selection`).toBe("object");
      expect(typeof multiSelect.enabled, `${kind} multi-select`).toBe("boolean");
    }
  });

  it("turns multi-select off only for gantt, and shares the class wiring with component", () => {
    for (const kind of DIAGRAM_KIND_ORDER) expect(kindUi(kind).multiSelect.enabled, kind).toBe(kind !== "gantt");
    expect(kindUi("component").outline).toBe(kindUi("class").outline);
    expect(kindUi("component").editor).toBe(kindUi("class").editor);
  });

  it("describes gantt, sequence and board selections through the registry, and leaves the other kinds generic", () => {
    expect(kindUi("gantt").selection.describe).toBeTypeOf("function");
    expect(kindUi("sequence").selection.describe).toBeTypeOf("function");
    for (const kind of DIAGRAM_KIND_ORDER.filter((item) => !["gantt", "sequence", "kanban"].includes(item))) {
      expect(kindUi(kind).selection.describe, kind).toBeUndefined();
    }
  });

  it("restores a Stage selection for every kind that has a visual selection", () => {
    const restoring = DIAGRAM_KIND_ORDER.filter((kind) => kindUi(kind).selection.restore);
    expect(restoring.sort()).toEqual(
      ["activity", "c4", "class", "component", "gantt", "kanban", "sequence", "state", "usecase", "wbs"].sort(),
    );
  });

  it("has a bulk delete plan for c4, state and mindmap only", () => {
    const deleting = DIAGRAM_KIND_ORDER.filter((kind) => kindUi(kind).multiSelect.remove);
    expect(deleting.sort()).toEqual(["c4", "mindmap", "state"]);
    const plan = kindUi("c4").multiSelect.remove!;
    expect(plan.confirm(2, 5)).toBe("Delete 2 selected items and 3 connected relationships?");
    expect(plan.describe(1)).toBe("Delete 1 C4 item");
    expect(kindUi("state").multiSelect.remove!.confirm(1, 2)).toBe(
      "Delete 1 selected item and 1 connected or contained item?",
    );
    expect(kindUi("mindmap").multiSelect.remove!.confirm(1, 3)).toBe("Delete 1 selected node and 2 descendants?");
    expect(kindUi("mindmap").multiSelect.remove!.report(2)).toBe("Deleted 2 mindmap nodes");
  });
});
