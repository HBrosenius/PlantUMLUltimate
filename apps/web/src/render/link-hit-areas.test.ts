// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { preserveDiagramLinkHitAreas, subtractLinkBounds } from "./link-hit-areas";
const bounds = { x: 0, y: 0, width: 10, height: 10 };
const area = (pieces: ReturnType<typeof subtractLinkBounds>) => pieces.reduce((sum, p) => sum + p.width * p.height, 0);
describe("diagram link hit areas", () => {
  it("retains the original target when links do not overlap it", () => {
    expect(subtractLinkBounds(bounds, [{ x: 20, y: 20, width: 3, height: 4 }])).toEqual([bounds]);
  });
  it("preserves dragging outside the linked region", () => {
    const pieces = subtractLinkBounds(bounds, [{ x: 2, y: 2, width: 6, height: 6 }]);
    expect(area(pieces)).toBe(64);
    expect(pieces.some((p) => p.x <= 1 && p.y <= 1 && p.x + p.width >= 1 && p.y + p.height >= 1)).toBe(true);
    expect(pieces.some((p) => p.x < 5 && p.y < 5 && p.x + p.width > 5 && p.y + p.height > 5)).toBe(false);
  });
  it("does not reopen the overlap between two links", () => {
    const pieces = subtractLinkBounds(bounds, [
      { x: 2, y: 2, width: 6, height: 6 },
      { x: 4, y: 4, width: 5, height: 5 },
    ]);
    expect(area(pieces)).toBe(55);
    expect(pieces.some((p) => p.x < 6 && p.y < 6 && p.x + p.width > 6 && p.y + p.height > 6)).toBe(false);
  });
  it("removes only covered targets and clips links extending beyond the target", () => {
    expect(subtractLinkBounds(bounds, [{ x: -1, y: -1, width: 12, height: 12 }])).toEqual([]);
    expect(area(subtractLinkBounds(bounds, [{ x: -1, y: -1, width: 6, height: 6 }]))).toBe(75);
  });
});

describe("preserveDiagramLinkHitAreas", () => {
  /** A translation matrix: enough geometry for the hook, and jsdom has no layout. */
  class Matrix {
    constructor(
      readonly tx: number,
      readonly ty: number,
    ) {}
    inverse() {
      return new Matrix(-this.tx, -this.ty);
    }
  }
  class Point {
    constructor(
      readonly x: number,
      readonly y: number,
    ) {}
    matrixTransform(matrix: Matrix) {
      return new Point(this.x + matrix.tx, this.y + matrix.ty);
    }
  }
  const boxes = new Map<Element, { x: number; y: number; width: number; height: number }>();
  let offset = new Matrix(0, 0);
  let rects = 1;

  beforeEach(() => {
    vi.stubGlobal("DOMPoint", Point);
    boxes.clear();
    offset = new Matrix(0, 0);
    rects = 1;
    const proto = SVGElement.prototype as unknown as Record<string, unknown>;
    proto.getBBox = function (this: Element) {
      const box = boxes.get(this);
      if (!box) throw new Error("not laid out");
      return box;
    };
    proto.getScreenCTM = () => offset;
    proto.getClientRects = () => ({ length: rects });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    const proto = SVGElement.prototype as unknown as Record<string, unknown>;
    delete proto.getBBox;
    delete proto.getScreenCTM;
    delete proto.getClientRects;
  });

  const build = (linked = true) => {
    const root = document.createElement("div");
    root.innerHTML = `<svg><rect class="hit"/>${linked ? '<a href="https://x"><text>link</text></a>' : "<text>plain</text>"}</svg>`;
    const hit = root.querySelector(".hit")!;
    boxes.set(hit, { x: 0, y: 0, width: 100, height: 50 });
    boxes.set(root.querySelector("text")!, { x: 10, y: 10, width: 20, height: 10 });
    return { root, hit, svg: root.querySelector("svg")! };
  };

  it("clips a hit area around linked text so the link stays clickable", () => {
    const { root, hit, svg } = build();
    preserveDiagramLinkHitAreas(root, ".hit");
    const clipId = /url\(#(.+)\)/.exec(hit.getAttribute("clip-path")!)![1]!;
    const clip = svg.querySelector(`clipPath#${clipId}`)!;
    expect(clip.getAttribute("data-diagram-link-hit")).toBe("true");
    expect(clip.getAttribute("clipPathUnits")).toBe("userSpaceOnUse");
    expect(clip.parentElement?.tagName.toLowerCase()).toBe("defs");
    // The hole is the link box grown by one unit on each side (22 by 12 here); the pieces around it are what stays draggable.
    const pieces = [...clip.querySelectorAll("rect")].map((r) =>
      [r.getAttribute("x"), r.getAttribute("y"), r.getAttribute("width"), r.getAttribute("height")].map(Number),
    );
    expect(pieces.reduce((sum, [, , w, h]) => sum + w! * h!, 0)).toBe(100 * 50 - 22 * 12);
  });

  it("applies the screen offset of both the hit area and the link", () => {
    const { root, hit } = build();
    offset = new Matrix(5, 7);
    preserveDiagramLinkHitAreas(root, ".hit");
    expect(hit.getAttribute("clip-path")).toMatch(/^url\(#diagram-link-hit-\d+\)$/);
  });

  it("reuses an existing defs element", () => {
    const { root, svg } = build();
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    svg.prepend(defs);
    preserveDiagramLinkHitAreas(root, ".hit");
    expect(svg.querySelectorAll("defs")).toHaveLength(1);
    expect(defs.querySelector("clipPath")).not.toBeNull();
  });

  it("replaces clip paths from an earlier pass rather than stacking them", () => {
    const { root, hit, svg } = build();
    preserveDiagramLinkHitAreas(root, ".hit");
    const first = hit.getAttribute("clip-path");
    preserveDiagramLinkHitAreas(root, ".hit");
    expect(svg.querySelectorAll("clipPath")).toHaveLength(1);
    expect(hit.getAttribute("clip-path")).not.toBe(first);
  });

  it("does nothing for a diagram without links", () => {
    const { root, hit } = build(false);
    preserveDiagramLinkHitAreas(root, ".hit");
    expect(hit.hasAttribute("clip-path")).toBe(false);
    expect(root.querySelector("clipPath")).toBeNull();
  });

  it("leaves a hit area alone when no link overlaps it", () => {
    const { root, hit } = build();
    boxes.set(root.querySelector("text")!, { x: 500, y: 500, width: 5, height: 5 });
    preserveDiagramLinkHitAreas(root, ".hit");
    expect(hit.hasAttribute("clip-path")).toBe(false);
  });

  it("ignores links that are not rendered or cannot be measured", () => {
    const hidden = build();
    rects = 0;
    preserveDiagramLinkHitAreas(hidden.root, ".hit");
    expect(hidden.hit.hasAttribute("clip-path")).toBe(false);
    rects = 1;
    const unmeasurable = build();
    boxes.delete(unmeasurable.root.querySelector("text")!);
    preserveDiagramLinkHitAreas(unmeasurable.root, ".hit");
    expect(unmeasurable.hit.hasAttribute("clip-path")).toBe(false);
  });

  it("skips a hit area that has no transform or cannot be measured yet", () => {
    const noLayout = build();
    boxes.delete(noLayout.hit);
    preserveDiagramLinkHitAreas(noLayout.root, ".hit");
    expect(noLayout.hit.hasAttribute("clip-path")).toBe(false);
    const noMatrix = build();
    (SVGElement.prototype as unknown as Record<string, unknown>).getScreenCTM = () => null;
    preserveDiagramLinkHitAreas(noMatrix.root, ".hit");
    expect(noMatrix.hit.hasAttribute("clip-path")).toBe(false);
  });
});
