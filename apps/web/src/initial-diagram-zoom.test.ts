import { expect, it } from "vitest";
import { MAX_DIAGRAM_ZOOM, zoomMetadataPatch } from "./diagram-zoom";
import { fitDiagramZoom, initialDiagramZoom, INITIAL_FIT_MAX_ZOOM } from "./initial-diagram-zoom";

it("fits compact diagrams without enlarging them", () => {
  expect(initialDiagramZoom(800, 600, 800, 600)).toBeCloseTo(568 / 600);
  expect(initialDiagramZoom(300, 200, 800, 600)).toBe(1);
});
it("keeps long Sequence timelines readable instead of shrinking them to viewport height", () => {
  expect(initialDiagramZoom(600, 5000, 800, 600)).toBe(1);
});
it("limits initial shrinking for wide diagrams and narrow viewports", () => {
  expect(initialDiagramZoom(4000, 600, 800, 600)).toBe(0.75);
  expect(initialDiagramZoom(600, 5000, 390, 600)).toBe(0.75);
});

it("uses natural SVG size when CSS has stretched a narrow Sequence diagram", () => {
  expect(initialDiagramZoom(600, 12000, 800, 600, 180)).toBeCloseTo(0.3);
  expect(initialDiagramZoom(300, 1200, 390, 600, 900)).toBeCloseTo(2.25);
});

it("opens a compact diagram at Fit's zoom, capped at INITIAL_FIT_MAX_ZOOM", () => {
  // A 300x200 diagram in a 568x500 pane: Fit gives 179 %, below the cap, so it opens exactly there.
  const fit = fitDiagramZoom(300, 200, 568, 500);
  expect(fit).toBeCloseTo(536 / 300);
  expect(initialDiagramZoom(300, 200, 568, 500, 300, true)).toBe(fit);
  // The 218x210 Sequence starter in a 635x602 desktop pane: Fit gives 271 %, the opening stops at 200 %.
  expect(fitDiagramZoom(218, 210, 635, 602)).toBeCloseTo(570 / 210);
  expect(initialDiagramZoom(218, 210, 635, 602, 218, true)).toBe(INITIAL_FIT_MAX_ZOOM);
  expect(INITIAL_FIT_MAX_ZOOM).toBe(2);
});

it("lets Fit itself go past the opening cap, up to MAX_DIAGRAM_ZOOM", () => {
  expect(initialDiagramZoom(15, 15, 635, 602, 15, true)).toBe(INITIAL_FIT_MAX_ZOOM);
  expect(fitDiagramZoom(15, 15, 635, 602)).toBe(MAX_DIAGRAM_ZOOM);
});

it("treats a tall diagram that fits at natural size as compact", () => {
  // A 97x371 State starter fits a 635x602 pane at 100 %, so it opens at Fit's zoom instead of stopping at natural size.
  expect(initialDiagramZoom(97, 371, 635, 602, 97, true)).toBeCloseTo(570 / 371);
});

it("keeps today's rules for diagrams that do not fit at natural size", () => {
  expect(initialDiagramZoom(600, 5000, 800, 600, 600, true)).toBe(1);
  expect(initialDiagramZoom(4000, 600, 800, 600, 4000, true)).toBe(0.75);
  expect(initialDiagramZoom(800, 600, 800, 600, 800, true)).toBeCloseTo(568 / 600);
});

it("marks a zoom initialised, and so persisted, only when the user chose it", () => {
  expect(zoomMetadataPatch(2.5)).toEqual({ zoom: 2.5, zoomInitialized: true });
  expect(zoomMetadataPatch(2.5, undefined)).toEqual({ zoom: 2.5, zoomInitialized: true });
  expect(zoomMetadataPatch(2.5, "auto")).toEqual({ zoom: 2.5 });
  expect("zoomInitialized" in zoomMetadataPatch(2.5, "auto")).toBe(false);
});
