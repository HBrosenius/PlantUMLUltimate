import { describe, expect, it } from "vitest";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "./semantic-review";

const wrap = (body: string) => `@startuml\n${body}\n@enduml`;

const BASE = [
  "actor Customer",
  "actor Admin",
  'usecase "Place order" as UC1',
  'usecase "Cancel order" as UC2',
  "Customer --> UC1",
  "Customer --> UC2",
  "UC2 ..> UC1 : <<include>>",
].join("\n");

const run = (before: string, after: string): ReviewGroup[] => buildReviewGroups(wrap(before), wrap(after), "usecase");
const titles = (groups: ReviewGroup[]) => groups.map((group) => group.title);
const applyAll = (before: string, groups: ReviewGroup[]) =>
  applyReviewGroups(wrap(before), groups, new Set(groups.map((group) => group.id)));

describe("use case review", () => {
  it("adds and removes an actor and a use case", () => {
    const added = run(BASE, `${BASE}\nactor Auditor\nusecase "Audit" as UC3`);
    expect(titles(added)).toEqual(["Add 1 actor and 1 use case"]);
    expect(added[0]!.confidence).toBe("confirmed");
    expect(added[0]!.rightTargets).toEqual([
      expect.objectContaining({ kind: "usecase-element", label: "Auditor" }),
      expect.objectContaining({ kind: "usecase-element", label: "Audit", alias: "UC3" }),
    ]);
    const single = run(BASE, `${BASE}\nusecase "Audit" as UC3`);
    expect(titles(single)).toEqual(["Add use case `Audit`"]);
    expect(applyAll(BASE, single)).toBe(wrap(`${BASE}\nusecase "Audit" as UC3`));
    expect(titles(run(BASE, BASE.replace("actor Admin\n", "")))).toEqual(["Remove actor `Admin`"]);
  });

  it("describes a changed label when the alias stays", () => {
    const groups = run(BASE, BASE.replace('"Place order"', '"Submit order"'));
    expect(titles(groups)).toEqual(["Change label of use case `Place order`"]);
    expect(groups[0]!.detail).toBe('label "Place order" → "Submit order".');
  });

  it("recognises a renamed actor that keeps its relationships", () => {
    const after = BASE.replaceAll("Customer", "Client");
    const groups = run(BASE, after);
    expect(titles(groups).some((title) => title.startsWith("Rename actor `Customer` → `Client`"))).toBe(true);
    expect(groups.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("describes a changed stereotype, colour and business flag", () => {
    expect(titles(run(BASE, BASE.replace("actor Admin", "actor Admin <<System>>")))).toEqual([
      "Change actor `Admin`: stereotype",
    ]);
    expect(titles(run(BASE, BASE.replace("as UC2", "as UC2 #pink")))).toEqual([
      "Change use case `Cancel order`: colour",
    ]);
    expect(titles(run(BASE, BASE.replace("actor Admin", "actor/ Admin")))).toEqual([
      "Change business actor `Admin`: business",
    ]);
  });

  it("describes relationship changes: label, type, added and removed", () => {
    const label = run(BASE, BASE.replace("Customer --> UC1", "Customer --> UC1 : starts"));
    expect(titles(label)).toEqual(["Change relationship `Customer → Place order`: label"]);
    const type = run(BASE, BASE.replace("<<include>>", "<<extend>>"));
    expect(titles(type)).toEqual(["Change extend relationship `Cancel order → Place order`: label, type"]);
    const added = run(BASE, `${BASE}\nAdmin --> UC2`);
    expect(titles(added)).toEqual(["Add relationship `Admin → Cancel order`"]);
    expect(added[0]!.rightTargets).toEqual([expect.objectContaining({ kind: "usecase-relationship" })]);
    const removed = run(BASE, BASE.replace("Customer --> UC2\n", ""));
    expect(titles(removed)).toEqual(["Remove relationship `Customer → Cancel order`"]);
  });

  it("treats a reversed plain arrow as the same relationship", () => {
    const after = BASE.replace("Customer --> UC2", "UC2 <-- Customer");
    const groups = run(BASE, after);
    expect(titles(groups)).toEqual(["Reorder or reformat use case declarations"]);
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("describes a reconnected relationship", () => {
    const groups = run(BASE, BASE.replace("Customer --> UC2", "Admin --> UC2"));
    expect(titles(groups)).toEqual(["Reconnect relationship `Customer → Cancel order` to `Admin → Cancel order`"]);
  });

  it("describes packages and moves between them", () => {
    const withPackage = `${BASE}\nrectangle Shop {\n  usecase "Browse" as UC3\n}`;
    const added = run(BASE, withPackage);
    expect(added.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(titles(added)).toEqual(["Add 1 use case and 1 rectangle"]);
    expect(applyAll(BASE, added)).toBe(wrap(withPackage));
    const renamed = run(withPackage, withPackage.replace("rectangle Shop", "rectangle Store"));
    expect(titles(renamed)).toEqual(["Rename rectangle `Shop` → `Store`"]);
    const moved = run(withPackage, withPackage.replace('  usecase "Browse" as UC3\n}', '}\nusecase "Browse" as UC3'));
    expect(titles(moved).join("|")).toContain("Move use case `Browse` out of `Shop`");
    const kind = run(withPackage, withPackage.replace("rectangle Shop", "package Shop"));
    expect(titles(kind)).toEqual(["Change package `Shop`: kind"]);
  });

  it("describes notes", () => {
    const base = `${BASE}\nnote right of Customer : Pays by card`;
    expect(titles(run(BASE, base))).toEqual(["Add note on `Customer`"]);
    expect(titles(run(base, BASE))).toEqual(["Remove note on `Customer`"]);
    const edited = run(base, base.replace("Pays by card", "Pays by invoice"));
    expect(titles(edited)).toEqual(["Edit note on `Customer`"]);
    expect(edited[0]!.detail).toContain('text "Pays by card" → "Pays by invoice"');
  });

  it("keeps lines it does not understand unclassified, and comments confirmed", () => {
    expect(titles(run(BASE, `${BASE}\nunknown thing here`))).toEqual(["Unclassified source change"]);
    const comment = run(BASE, `${BASE}\n' remember`);
    expect(titles(comment)).toEqual(["Edit comments or blank lines"]);
  });

  it("falls back to the line review for sources that cannot be compared", () => {
    const include = run(`!include shared.puml\n${BASE}`, `!include shared.puml\n${BASE}\nactor X`);
    expect(titles(include)).not.toContain("Add actor `X`");
  });

  it("marks changes inside preprocessor conditions as probable", () => {
    const before = `${BASE}\n!if %true()\nactor Aud\n!endif`;
    const groups = run(before, before.replace("actor Aud", "actor Aud\nactor Bud"));
    expect(groups.some((group) => group.confidence === "probable")).toBe(true);
  });
});
