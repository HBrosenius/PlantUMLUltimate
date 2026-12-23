import { describe, expect, it } from "vitest";
import { planCardDrop, planColumnDrop, type ColumnArea } from "./board-drop";

const box = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 30 });
const columns: ColumnArea[] = [
  { id: "a", head: box(0, 0), cards: ["a1", "a2"].map((id, i) => ({ id, area: box(10, 40 + 40 * i) })) },
  { id: "b", head: box(120, 0), cards: [] },
  { id: "c", head: box(240, 0), cards: [{ id: "c1", area: undefined }] },
];

describe("planCardDrop", () => {
  it("finds the column and the position", () => {
    expect(planCardDrop(columns, "a2", 50, 45)).toMatchObject({ columnId: "a", index: 0, marker: { top: 34 } });
    expect(planCardDrop(columns, "a1", 50, 300)).toMatchObject({ columnId: "a", index: 1, marker: { top: 112 } });
    expect(planCardDrop(columns, "a1", 180, 200)).toMatchObject({ columnId: "b", index: 0, marker: { left: 120 } });
    expect(planCardDrop(columns, "a1", 260, 200)).toMatchObject({ columnId: "c", index: 1 });
  });

  it("keeps to a column over the part of a card that reaches past its name", () => {
    const indented: ColumnArea[] = [
      { id: "a", head: box(0, 0), cards: [{ id: "a1", area: box(70, 40) }] },
      { id: "b", head: box(190, 0), cards: [] },
    ];
    expect(planCardDrop(indented, "x", 160, 90)).toMatchObject({ columnId: "a", marker: { left: 0, width: 170 } });
  });

  it("gives nothing far from the board", () => {
    expect(planCardDrop(columns, "a1", 900, 20)).toBeUndefined();
    expect(planCardDrop(columns, "a1", 20, -400)).toBeUndefined();
    expect(planCardDrop([], "a1", 0, 0)).toBeUndefined();
  });
});

describe("planColumnDrop", () => {
  it("counts the other columns left of the pointer", () => {
    expect(planColumnDrop(columns, "a", 0)).toMatchObject({ index: 0, marker: { left: 114, height: 110 } });
    expect(planColumnDrop(columns, "a", 200)).toMatchObject({ index: 1 });
    expect(planColumnDrop(columns, "a", 900)).toMatchObject({ index: 2, marker: { left: 342 } });
  });
});
