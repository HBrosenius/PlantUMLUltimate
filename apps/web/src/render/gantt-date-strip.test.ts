// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { markGanttSelection, moveDateStripFocus, rovingDateStrip } from "./gantt-date-strip";

const strip = () => {
  document.body.innerHTML = `<svg>
    ${[1, 2, 3].map((day) => `<text data-timeline-header="top" data-timeline-date="2026-12-0${day}" tabindex="0">${day}</text>`).join("")}
    <g class="interaction-task" data-task-id="a" role="button" tabindex="0"></g>
    ${[1, 2, 3].map((day) => `<text data-timeline-header="bottom" data-timeline-date="2026-12-0${day}" tabindex="0">${day}</text>`).join("")}
  </svg>`;
  return document.querySelector("svg")!;
};
const stops = (root: Element, header: string) =>
  [...root.querySelectorAll(`[data-timeline-header="${header}"]`)].map((cell) => cell.getAttribute("tabindex"));
const press = (target: Element, key: string) => {
  let prevented = false;
  const handled = moveDateStripFocus({ key, target, preventDefault: () => (prevented = true) });
  return { handled, prevented };
};

describe("Gantt date strip", () => {
  it("leaves one tab stop per strip", () => {
    const root = strip();
    rovingDateStrip(root);
    expect(stops(root, "top")).toEqual(["0", "-1", "-1"]);
    expect(stops(root, "bottom")).toEqual(["0", "-1", "-1"]);
  });

  it("moves focus and the tab stop with Left, Right, Home and End, staying inside the strip", () => {
    const root = strip();
    rovingDateStrip(root);
    const top = [...root.querySelectorAll<SVGElement>('[data-timeline-header="top"]')];
    top[0]!.focus();
    expect(press(top[0]!, "ArrowLeft").handled).toBe(true);
    expect(document.activeElement).toBe(top[0]);
    press(top[0]!, "ArrowRight");
    expect(document.activeElement).toBe(top[1]);
    expect(stops(root, "top")).toEqual(["-1", "0", "-1"]);
    press(top[1]!, "End");
    expect(document.activeElement).toBe(top[2]);
    press(top[2]!, "Home");
    expect(document.activeElement).toBe(top[0]);
    expect(stops(root, "bottom")).toEqual(["0", "-1", "-1"]);
  });

  it("ignores other keys and elements outside a strip", () => {
    const root = strip();
    const bar = root.querySelector("g")!;
    expect(press(bar, "ArrowRight")).toEqual({ handled: false, prevented: false });
    expect(press(root.querySelector("text")!, "Enter")).toEqual({ handled: false, prevented: false });
  });

  it("marks selected bars with aria-pressed", () => {
    const root = strip();
    markGanttSelection(root, ["a"], undefined);
    expect(root.querySelector("g")!.getAttribute("aria-pressed")).toBe("true");
    markGanttSelection(root, [], undefined);
    expect(root.querySelector("g")!.getAttribute("aria-pressed")).toBe("false");
  });
});
