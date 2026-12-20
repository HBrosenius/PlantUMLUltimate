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
});
