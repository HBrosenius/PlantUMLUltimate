// @vitest-environment jsdom
import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { manageDiagramTabStop, moveTarget, readingRows, type Box } from "./diagram-arrow-keys";

const box = (left: number, top: number, width = 40, height = 20): Box => ({ left, top, width, height });
const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"];

/** A small seeded generator, so a failing layout can be run again. */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

function reachable(boxes: Box[], start: number, keys: string[]) {
  const seen = new Set([start]);
  for (const from of seen) for (const key of keys) seen.add(moveTarget(boxes, from, key));
  return seen.size;
}

describe("moveTarget", () => {
  // 0 1 2 on one row, 3 below 1, 4 below and to the right.
  const layout = [box(0, 0), box(100, 0), box(200, 0), box(100, 100), box(260, 100)];

  it("steps along a row and between rows, preferring what overlaps", () => {
    expect(moveTarget(layout, 0, "ArrowRight")).toBe(1);
    expect(moveTarget(layout, 2, "ArrowLeft")).toBe(1);
    expect(moveTarget(layout, 1, "ArrowDown")).toBe(3);
    expect(moveTarget(layout, 3, "ArrowUp")).toBe(1);
    expect(moveTarget(layout, 2, "ArrowDown")).toBe(4);
    // Nothing below 0 overlaps it, so the closest box of the next row.
    expect(moveTarget(layout, 0, "ArrowDown")).toBe(3);
  });

  it("goes to another row at the end of a row, and stays at the edge of the diagram", () => {
    expect(moveTarget(layout, 2, "ArrowRight")).toBe(4);
    expect(moveTarget(layout, 4, "ArrowRight")).toBe(4);
    expect(moveTarget(layout, 0, "ArrowLeft")).toBe(0);
    expect(moveTarget(layout, 0, "ArrowUp")).toBe(0);
    expect(moveTarget(layout, 3, "ArrowDown")).toBe(3);
  });

  it("takes Home and End to the first and last in reading order", () => {
    const shuffled = [box(50, 100), box(100, 2), box(0, 0)];
    expect(readingRows(shuffled)).toEqual([[2, 1], [0]]);
    expect(moveTarget(shuffled, 1, "Home")).toBe(2);
    expect(moveTarget(shuffled, 1, "End")).toBe(0);
  });

  it("leaves no dead end: arrows alone reach every box from every box, on random layouts", () => {
    const next = random(7);
    for (let run = 0; run < 1000; run += 1) {
      const count = 1 + Math.floor(next() * 14);
      // A coarse grid makes shared centres and exact overlaps common; sizes vary a lot.
      const grid = run % 2 ? 1 : 50;
      const at = () => Math.floor((next() * 400) / grid) * grid;
      const boxes = Array.from({ length: count }, () => box(at(), at(), next() * 200, next() * 120));
      expect(readingRows(boxes).flat()).toHaveLength(count);
      for (let from = 0; from < count; from += 1)
        expect(reachable(boxes, from, KEYS), `run ${run} from ${from} ${JSON.stringify(boxes)}`).toBe(count);
    }
  });

  it("reaches all of 500 boxes", () => {
    const next = random(3);
    const boxes = Array.from({ length: 500 }, () => box(next() * 4000, next() * 3000));
    expect(reachable(boxes, 0, KEYS)).toBe(500);
  });
});

describe("manageDiagramTabStop", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  const tick = () => new Promise((resolve) => setTimeout(resolve));
  /** Elements as [name, left, top]; jsdom has no layout, so the boxes are given. */
  function draw(host: Element, items: [string, number, number][], extra = "") {
    host.innerHTML = `<svg>${items
      .map(([name]) => `<rect tabindex="0" data-class-object-id="${name}" aria-label="${name}"></rect>`)
      .join("")}${extra}</svg>`;
    host.querySelectorAll("rect[tabindex]").forEach((element, index) => {
      element.getBoundingClientRect = () => new DOMRect(items[index]![1], items[index]![2], 40, 20);
    });
  }
  function mount(kind = "class") {
    document.body.innerHTML = `<div id="viewport"><div class="diagram ${kind}-diagram"></div></div><input>`;
    const viewport = document.getElementById("viewport")!;
    stop = manageDiagramTabStop(viewport);
    return viewport.firstElementChild!;
  }
  const named = (name: string) => document.querySelector<SVGElement>(`[aria-label="${name}"]`)!;
  const stops = () => [...document.querySelectorAll('svg [tabindex="0"]')].map((e) => e.getAttribute("aria-label"));
  const ITEMS: [string, number, number][] = [
    ["b", 100, 0],
    ["a", 0, 0],
    ["c", 0, 100],
  ];

  it("leaves one tab stop, the first in reading order once Tab is pressed, and describes the diagram", async () => {
    const host = mount();
    draw(host, ITEMS);
    await tick();
    expect(stops()).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(stops()).toEqual(["a"]);
    const described = host.querySelector("svg")!.getAttribute("aria-describedby")!;
    expect(document.getElementById(described)!.textContent).toBe("Use the arrow keys to move between elements");
    expect(host.querySelectorAll("rect[aria-describedby]")).toHaveLength(0);
  });

  it("moves the focus and the stop with arrows, Home and End", async () => {
    const host = mount();
    draw(host, ITEMS);
    await tick();
    named("a").focus();
    for (const [key, expected] of [
      ["ArrowRight", "b"],
      ["ArrowDown", "c"],
      ["Home", "a"],
      ["End", "c"],
      ["ArrowLeft", "c"],
    ]) {
      expect(fireEvent.keyDown(document.activeElement!, { key })).toBe(false);
      expect(document.activeElement).toBe(named(expected!));
      expect(stops()).toEqual([expected]);
    }
    // Modified arrows belong to the previews.
    expect(fireEvent.keyDown(document.activeElement!, { key: "ArrowUp", altKey: true })).toBe(true);
    expect(document.activeElement).toBe(named("c"));
  });

  it("gives the stop to the selection when focus is elsewhere, else to the element focused last", async () => {
    const host = mount();
    draw(host, ITEMS);
    await tick();
    named("b").focus();
    named("c").classList.add("class-selected-object");
    await tick();
    expect(stops()).toEqual(["b"]);
    document.querySelector("input")!.focus();
    expect(stops()).toEqual(["c"]);
    named("c").classList.remove("class-selected-object");
    await tick();
    expect(stops()).toEqual(["b"]);
  });

  it("keeps the stop on the same element across a render without taking the focus", async () => {
    const host = mount();
    draw(host, ITEMS);
    await tick();
    named("c").focus();
    const input = document.querySelector("input")!;
    input.focus();
    draw(host, [["new", 0, 0], ...ITEMS]);
    await tick();
    expect(stops()).toEqual(["c"]);
    expect(document.activeElement).toBe(input);
    draw(host, [["a", 0, 0]]);
    await tick();
    expect(stops()).toEqual(["a"]);
  });

  it("leaves Mindmap arrows to the Mindmap and ignores diagrams that keep their own keys", async () => {
    const host = mount("mindmap");
    draw(host, ITEMS);
    await tick();
    expect(stops()).toHaveLength(1);
    named("a").focus();
    // The default is cancelled (WebKit would move the focus to the editor), but the focus is the Mindmap's to move.
    expect(fireEvent.keyDown(named("a"), { key: "ArrowRight" })).toBe(false);
    expect(document.activeElement).toBe(named("a"));
    stop();
    const gantt = mount("gantt");
    draw(gantt, ITEMS);
    await tick();
    expect(stops()).toHaveLength(3);
  });
});
