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
});
