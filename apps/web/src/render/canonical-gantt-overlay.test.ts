// @vitest-environment jsdom

import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { afterEach, describe, expect, it } from "vitest";
import { parseGanttCalendar } from "../gantt-calendar";
import {
  addCanonicalGanttOverlay,
  alignClosedDayHatching,
  dayColumnBounds,
  timelineColumnWidth,
} from "./canonical-gantt-overlay";

describe("shared timeline column geometry", () => {
  it.each([8, 16, 23.5, 31.25])("derives stable day width at %s SVG units", (width) => {
    const centers = Array.from({ length: 31 }, (_, index) => 100 + index * width);
    expect(timelineColumnWidth(centers)).toBeCloseTo(width);
  });

  it("keeps adjacent Friday, weekend, and Monday boundaries exact", () => {
    const width = 16;
    const friday = dayColumnBounds(100, width);
    const saturday = dayColumnBounds(116, width);
    const sunday = dayColumnBounds(132, width);
    const monday = dayColumnBounds(148, width);
    expect(saturday.left).toBe(friday.right);
    expect(saturday.right).toBe(sunday.left);
    expect(sunday.right).toBe(monday.left);
  });

  it("is invariant under zoom and horizontal scrolling", () => {
    const bounds = dayColumnBounds(412.75, 17.5);
    for (const zoom of [0.5, 0.8, 1, 1.35, 2, 3]) {
      const scroll = 137;
      const screenLeft = bounds.left * zoom - scroll;
      const screenRight = bounds.right * zoom - scroll;
      expect(screenRight - screenLeft).toBeCloseTo(17.5 * zoom);
    }
  });

  it.each([28, 29, 30, 31])("keeps exact boundaries across a %s-day month", (days) => {
    const width = 13.25;
    const centers = Array.from({ length: days + 2 }, (_, index) => 50 + index * width);
    const derived = timelineColumnWidth(centers)!;
    centers.slice(1).forEach((center, index) => {
      expect(dayColumnBounds(centers[index]!, derived).right).toBeCloseTo(dayColumnBounds(center, derived).left);
    });
  });
});

describe("addCanonicalGanttOverlay with themed rounded-rect bars", () => {
  const tasks = parseGantt("@startgantt\n[Backend] lasts 4 days\n@endgantt").document.tasks;

  it("keeps taller handwritten bars interactive without selecting the calendar background", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <polygon points="0,0 0,43 200,43 200,0" fill="#555" />
      <text x="200" y="74" font-size="12">Backend</text>
      <polygon points="6,53 150,52.8 154,57 154,82 150,86.2 6,86 2,82 2,57" fill="#474747" />
    </svg>`;
    const parsed = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg, tasks), "image/svg+xml");
    const task = parsed.querySelector(`[data-task-id="${tasks[0]!.id}"]`);
    expect(task).not.toBeNull();
    expect(task?.querySelector(".bar")?.getAttribute("y")).toBe("52.8");
    expect(
      parsed.querySelector("polygon[points='0,0 0,43 200,43 200,0']")?.closest("[data-visual-task-id]"),
    ).toBeNull();
  });

  it("makes a task selectable when its bar is a filled rounded-rect <path> (weekend-split themed bars)", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<text x="10" y="30" font-size="12">Backend</text>' +
      '<path d="M50,20 L150,20 A4,4 0 0 1 154,24 L154,36 A4,4 0 0 1 150,40 L50,40 A4,4 0 0 1 46,36 L46,24 A4,4 0 0 1 50,20" fill="#4DABF5" stroke="#2196F3"/>' +
      "</svg>";
    const result = addCanonicalGanttOverlay(svg, tasks);
    expect(result).toContain(`data-task-id="${tasks[0]!.id}"`);
    expect(result).toContain(`data-visual-task-id="${tasks[0]!.id}"`);
  });

  it("makes a task selectable when its bar is an unfilled outline <path> (outline themes)", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<text x="10" y="30" font-size="12">Backend</text>' +
      '<path d="M50,20 L150,20 A4,4 0 0 1 154,24 L154,36 A4,4 0 0 1 150,40 L50,40 A4,4 0 0 1 46,36 L46,24 A4,4 0 0 1 50,20" fill="#00000000" stroke="#2196F3"/>' +
      "</svg>";
    const result = addCanonicalGanttOverlay(svg, tasks);
    expect(result).toContain(`data-task-id="${tasks[0]!.id}"`);
    expect(result).toContain(`data-visual-task-id="${tasks[0]!.id}"`);
  });
});

describe("Gantt task completion", () => {
  it("makes an overlapping task label use the actual bar destination without duplicating its ID", () => {
    const tasks = parseGantt("@startgantt\n[Build] lasts 3 days\n@endgantt").document.tasks;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="30">Build</text>
      <a id="bar-link" href="https://example.test/build" aria-label="Build reference"><title>Build reference</title>
      <rect x="10" y="20" width="80" height="13" fill="#aaa" /></a></svg>`;
    const output = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg, tasks), "image/svg+xml");
    const label = output.querySelector("text")!;
    expect(label.closest("a")?.getAttribute("href")).toBe("https://example.test/build");
    expect(label.closest("a")?.querySelector("title")?.textContent).toBe("Build reference");
    expect(output.querySelectorAll("#bar-link")).toHaveLength(1);
    expect(output.querySelector("a a")).toBeNull();
  });

  it("keeps the done check on the task's own bar when a distant shape shares its row", () => {
    const tasks = parseGantt("@startgantt\n[Ready] lasts 4 days\n[Ready] is 100% completed\n@endgantt").document.tasks;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <text x="10" y="30">Ready</text>
      <rect x="120" y="20" width="60" height="13" fill="#aaa" />
      <rect x="200" y="20" width="40" height="13" fill="#aaa" />
      <rect x="900" y="20" width="200" height="13" fill="none" />
    </svg>`;
    const result = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg, tasks), "image/svg+xml");
    const circle = result.querySelector(`[data-completion-marker="${tasks[0]!.id}"] circle`);
    expect(Number(circle?.getAttribute("cx"))).toBeLessThan(240);
  });

  it("marks 100% tasks and fills only the completed portion of partial tasks", () => {
    const tasks = parseGantt(`@startgantt
[Architecture] lasts 4 days
[Architecture] is 100% completed
[Backend] lasts 4 days
[Backend] is 50% completed
[Frontend] lasts 4 days
[Frontend] is 0% completed
[Testing] lasts 4 days
@endgantt`).document.tasks;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
      <text x="10" y="30">Architecture</text>
      <rect x="120" y="20" width="100" height="13" fill="#aaa" />
      <text x="10" y="60">Backend</text>
      <rect x="120" y="50" width="40" height="13" fill="#123456" />
      <rect x="180" y="50" width="40" height="13" fill="#123456" />
      <text x="10" y="90">Frontend</text>
      <rect x="120" y="80" width="100" height="13" fill="#aaa" />
      <text x="10" y="120">Testing</text>
      <rect x="120" y="110" width="100" height="13" fill="#aaa" />
    </svg>`;
    const result = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg, tasks), "image/svg+xml");
    expect(result.querySelector(`[data-visual-task-id="${tasks[0]!.id}"] .gantt-completion-label`)?.textContent).toBe(
      "100% ✓ Done",
    );
    expect(result.querySelector(`[data-completion-marker="${tasks[0]!.id}"]`)).not.toBeNull();
    expect(result.querySelector(`[data-visual-task-id="${tasks[1]!.id}"] .gantt-completion-label`)?.textContent).toBe(
      "50%",
    );
    expect(result.querySelector(`[data-completion-marker="${tasks[1]!.id}"]`)).toBeNull();
    expect(result.querySelector(`[data-visual-task-id="${tasks[2]!.id}"] .gantt-completion-label`)?.textContent).toBe(
      "0%",
    );
    expect(result.querySelector(`[data-visual-task-id="${tasks[3]!.id}"] .gantt-completion-label`)).toBeNull();
    const progress = result.querySelector(`[data-progress-task-id="${tasks[1]!.id}"]`);
    expect(progress?.getAttribute("x")).toBe("120");
    expect(progress?.getAttribute("width")).toBe("50");
    expect(progress?.getAttribute("fill")).toBe("#ffffff");
    expect(result.querySelectorAll("clipPath rect")).toHaveLength(2);
    expect(result.querySelector(`[data-task-id="${tasks[1]!.id}"]`)?.getAttribute("aria-label")).toBe(
      "Select Backend, 50% complete",
    );
    const second = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg, tasks), "image/svg+xml");
    expect(second.querySelector(`[data-progress-task-id="${tasks[1]!.id}"]`)?.getAttribute("clip-path")).not.toBe(
      progress?.getAttribute("clip-path"),
    );
    expect(result.querySelector(`[data-progress-task-id="${tasks[0]!.id}"]`)).toBeNull();
    expect(result.querySelector(`[data-progress-task-id="${tasks[2]!.id}"]`)).toBeNull();
  });
});

describe("Gantt timeline month boundaries", () => {
  it.each([
    ["Sep", "October 2026", [29, 30, 1, 2], ["2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02"]],
    ["Dec", "January 2027", [30, 31, 1, 2], ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]],
    ["Feb", "March 2024", [28, 29, 1, 2], ["2024-02-28", "2024-02-29", "2024-03-01", "2024-03-02"]],
  ])("dates the abbreviated %s header before %s correctly", (shortMonth, nextMonth, days, dates) => {
    const tasks = parseGantt("@startgantt\n[A] lasts 1 day\n@endgantt").document.tasks;
    const columns = (days as number[])
      .map(
        (day, index) =>
          `<text x="${20 + index * 16}" y="30">${day}</text><text x="${20 + index * 16}" y="150">${day}</text>`,
      )
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="10">${shortMonth}</text>
      <text x="52" y="10">${nextMonth}</text>${columns}
      <text x="10" y="60">A</text><rect x="20" y="50" width="12" height="13" fill="#aaa"/></svg>`;
    const result = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg, tasks), "image/svg+xml");
    expect(
      [...result.querySelectorAll('[data-timeline-header="top"]')].map((element) =>
        element.getAttribute("data-timeline-date"),
      ),
    ).toEqual(dates);
    // WCAG 2.5.3: the accessible name starts with the visible day number.
    for (const element of result.querySelectorAll("[data-timeline-date]")) {
      expect(element.getAttribute("aria-label")).toBe(
        `${element.textContent?.trim()}, highlight ${element.getAttribute("data-timeline-date")}`,
      );
    }
  });
});

it("keeps a unique-row task selectable when renderer offset dates differ from the schedule model", () => {
  const source =
    "@startgantt\nProject starts 2026-10-01\n[A] lasts 2 days\n[B] lasts 2 days\n[B] starts 3 days after [A]'s end\n@endgantt";
  const { document } = parseGantt(source);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><text x="18" y="10">October 2026</text>
    ${[1, 2, 3, 4, 5, 6, 7].map((day, index) => `<text x="${5 + index * 16}" y="30">${day}</text>`).join("")}
    <text x="6" y="51">A</text><rect x="2" y="41" width="28" height="12" fill="#aaa"/>
    <text x="86" y="67">B</text><rect x="82" y="57" width="28" height="12" fill="#aaa"/></svg>`;
  const result = new DOMParser().parseFromString(
    addCanonicalGanttOverlay(
      svg,
      document.tasks,
      document.dependencies,
      [],
      "",
      undefined,
      "2026-10-01",
      parseGanttCalendar(source),
    ),
    "image/svg+xml",
  );
  expect(result.querySelector('[data-task-id="b"] .bar')?.getAttribute("x")).toBe("82");
});

it("keeps same-row task hitboxes separate across a shortened month header", () => {
  const source =
    "@startgantt\nProject starts 2026-09-29\nsaturday are closed\nsunday are closed\n[Architecture] starts 2026-09-29\n[Architecture] lasts 4 days\n[New task] starts at [Architecture]'s end\n[New task] lasts 1 day\n[New task] displays on same row as [Architecture]\n@endgantt";
  const { document } = parseGantt(source);
  const columns = [29, 30, 1, 2, 3, 4, 5, 6]
    .map(
      (day, index) =>
        `<text x="${100 + index * 20}" y="30">${day}</text><text x="${100 + index * 20}" y="150">${day}</text>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><text x="100" y="10">Sep</text>
    <text x="160" y="10">October 2026</text>${columns}
    <text x="0" y="70">Architecture</text><rect x="100" y="60" width="76" height="13" fill="#aaa"/>
    <polygon points="218,63 220,67 218,71 218,63" fill="#181818" stroke="#181818"/>
    <text x="200" y="70">New task</text><rect x="220" y="60" width="16" height="13" fill="#aaa"/></svg>`;
  const result = new DOMParser().parseFromString(
    addCanonicalGanttOverlay(
      svg,
      document.tasks,
      document.dependencies,
      [],
      "",
      undefined,
      "2026-09-29",
      parseGanttCalendar(source),
    ),
    "image/svg+xml",
  );
  const owner = result.querySelector('[data-task-id="architecture"] .bar');
  const added = result.querySelector('[data-task-id="new task"] .bar');
  expect(owner?.getAttribute("x")).toBe("100");
  expect(owner?.getAttribute("width")).toBe("76");
  expect(added?.getAttribute("x")).toBe("220");
  expect(added?.getAttribute("width")).toBe("16");
});

describe("canonical Gantt overlay structure", () => {
  const SOURCE = `@startgantt
-- Delivery --
[Design] lasts 2 days
note bottom
Task details
end note
[Build] starts at [Design]'s end
note bottom
Handoff details
end note
[Build] lasts 3 days
Separator just at [Design]'s end
Separator just 2 days before [Build]'s start
@endgantt`;
  const model = parseGantt(SOURCE).document;

  /** Day columns every 16 units from x=100, two bars, a dependency arrow and a divider label. */
  const svg = (
    extra = "",
    attributes = 'viewBox="0 0 500 200" width="500" height="200"',
  ) => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>
    ${[100, 116, 132, 148, 164, 180, 196].map((x) => `<line x1="${x}" x2="${x}" y1="0" y2="180" stroke="#ccc"/>`).join("")}
    <text x="10" y="30">Delivery</text>
    <line x1="0" x2="400" y1="26" y2="26" stroke="#999"/>
    <text x="10" y="62">Design</text>
    <rect x="100" y="50" width="28" height="14" fill="#336699"/>
    <text x="10" y="92">Build</text>
    <rect x="132" y="80" width="44" height="14" fill="#996633"/>
    <path d="M128 57 C 140 57, 120 87, 132 87" stroke="#000" fill="none"/>
    <polygon points="132,87 126,84 126,90" stroke="#000" fill="#000"/>
    ${extra}
  </svg>`;
  const render = (
    extra = "",
    attributes?: string,
    overrides: {
      dependencies?: typeof model.dependencies;
      dividers?: typeof model.dividers;
      separators?: typeof model.verticalSeparators;
    } = {},
  ) =>
    new DOMParser().parseFromString(
      addCanonicalGanttOverlay(
        svg(extra, attributes),
        model.tasks,
        overrides.dependencies ?? model.dependencies,
        overrides.dividers ?? model.dividers,
        "",
        undefined,
        undefined,
        undefined,
        overrides.separators ?? model.verticalSeparators,
      ),
      "image/svg+xml",
    );

  it("makes each divider row a keyboard-reachable control and tags its label and rule", () => {
    const doc = render();
    const row = doc.querySelector(".interaction-divider")!;
    expect(row.getAttribute("data-divider-index")).toBe("0");
    expect(row.getAttribute("role")).toBe("button");
    expect(row.getAttribute("aria-label")).toBe("Move divider Delivery");
    expect(row.querySelector(".divider-hit")!.getAttribute("width")).toBe("500");
    expect(row.querySelector(".divider-hit")!.getAttribute("y")).toBe("16");
    expect(doc.querySelector('text[data-visual-divider-index="0"]')!.textContent).toBe("Delivery");
    expect(doc.querySelectorAll('line[data-visual-divider-index="0"]')).toHaveLength(1);
  });

  it("falls back to the width attribute, then to a default, for the divider hit width", () => {
    const byWidth = render("", 'width="640px" height="200"');
    expect(byWidth.querySelector(".divider-hit")!.getAttribute("width")).toBe("640");
    const none = render("", 'height="200"');
    expect(none.querySelector(".divider-hit")!.getAttribute("width")).toBe("800");
  });

  it("skips a divider whose label is not in the drawing", () => {
    const doc = render("", undefined, { dividers: [{ label: "Elsewhere" } as never] });
    expect(doc.querySelector(".interaction-divider")).toBeNull();
  });

  it("places vertical separators from their anchor task and the day width", () => {
    const doc = render();
    const separators = [...doc.querySelectorAll(".interaction-vertical-separator")];
    expect(separators).toHaveLength(2);
    const x = separators.map((g) => Number(g.querySelector(".vertical-separator-guide")!.getAttribute("x1")));
    // Bars span whole day columns, so Design ends at x=132; Build starts there too, and the second separator
    // sits two 16-unit days before it.
    expect(x).toEqual([132, 100]);
    expect(separators[0]!.getAttribute("data-day-width")).toBe("16");
    expect(separators[0]!.getAttribute("aria-label")).toBe("Move vertical separator at Design's end");
    expect(separators[0]!.querySelector(".vertical-separator-guide")!.getAttribute("y2")).toBe("200");
    expect(separators[0]!.querySelector(".vertical-separator-hit")).not.toBeNull();
  });

  it("measures separator height from the height attribute when there is no viewBox, and skips unknown anchors", () => {
    const flat = render("", 'width="500" height="150"');
    expect(flat.querySelector(".vertical-separator-guide")!.getAttribute("y2")).toBe("150");
    const unknown = render("", undefined, {
      separators: [{ taskLabel: "Nobody", anchor: "end", direction: "after", offset: 0 } as never],
    });
    expect(unknown.querySelector(".interaction-vertical-separator")).toBeNull();
  });

  it("draws each dependency as a selectable path from the end of one bar to the start of the next", () => {
    const doc = render();
    const path = doc.querySelector(".interaction-dependency")!;
    expect(path.getAttribute("data-predecessor-task-id")).toBe("design");
    expect(path.getAttribute("data-successor-task-id")).toBe("build");
    expect(path.getAttribute("data-predecessor-anchor")).toBe("end");
    expect(path.getAttribute("data-successor-anchor")).toBe("start");
    expect([path.getAttribute("data-x1"), path.getAttribute("data-x2")]).toEqual(["132", "132"]);
    expect(Number.isFinite(Number(path.getAttribute("data-y1")))).toBe(true);
    expect(Number(path.getAttribute("data-y2"))).toBeGreaterThan(Number(path.getAttribute("data-y1")));
    expect(path.getAttribute("aria-label")).toMatch(/^Select dependency from /);
    // The drawn curve is kept when the renderer supplied one.
    expect(path.getAttribute("d")).toBe("M128 57 C 140 57, 120 87, 132 87");
    expect(path.getAttribute("data-original-d")).toBe(path.getAttribute("d"));
    expect(path.getAttribute("data-preview-d")).toMatch(/^M 132 [\d.]+ C /);
    const arrow = doc.querySelector("polygon[data-canonical-dependency-arrowhead]")!;
    expect(arrow.getAttribute("data-dependency-index")).toBe("0");
    expect(arrow.getAttribute("aria-hidden")).toBe("true");
  });

  it.each([
    ["start-after-start", "start", "start"],
    ["end-after-end", "end", "end"],
    ["end-after-start", "start", "end"],
  ] as const)(
    "anchors a %s dependency at the %s of the predecessor and the %s of the successor",
    (relation, from, to) => {
      const dependency = { ...model.dependencies[0]!, relation };
      const doc = render("", undefined, { dependencies: [dependency] });
      const path = doc.querySelector(".interaction-dependency")!;
      expect(path.getAttribute("data-predecessor-anchor")).toBe(from);
      expect(path.getAttribute("data-successor-anchor")).toBe(to);
    },
  );

  it("builds its own curve when the renderer drew none, and skips dependencies with no bars", () => {
    const withoutCurve = svg().replace(/<path[^>]*stroke="#000"[^>]*\/>/, "");
    const doc = new DOMParser().parseFromString(
      addCanonicalGanttOverlay(withoutCurve, model.tasks, model.dependencies),
      "image/svg+xml",
    );
    expect(doc.querySelector(".interaction-dependency")!.getAttribute("d")).toBe("M 128 57 C 140 57, 120 87, 132 87");
    const orphan = render("", undefined, { dependencies: [{ ...model.dependencies[0]!, successorTaskId: "ghost" }] });
    expect(orphan.querySelector(".interaction-dependency")).toBeNull();
  });

  it("collects task and dependency notes into a rail on the right and widens the drawing to hold it", () => {
    const doc = render();
    const notes = [...doc.querySelectorAll(".fallback-note")];
    expect(notes.map((n) => n.getAttribute("data-note-owner")).sort()).toEqual(["dependency:0", "task:design"]);
    expect(notes.map((n) => n.querySelector("text")!.textContent).sort()).toEqual(["Handoff details", "Task details"]);
    expect(notes[0]!.querySelector(".note-connector")!.getAttribute("d")).toMatch(/^M [\d.]+ [\d.]+ L /);
  });

  it("widens the drawing when a note is wider than the room on the right", () => {
    const tasks = [{ ...model.tasks[0]!, notes: [{ text: "w".repeat(60) }] }];
    const doc = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg(), tasks as never), "image/svg+xml");
    const width = Number(doc.documentElement.getAttribute("viewBox")!.split(" ")[2]);
    expect(width).toBeGreaterThan(500);
    expect(doc.documentElement.getAttribute("width")).toBe(String(width));
  });

  it("anchors a note to its label when the task has no bar, and ignores blank notes", () => {
    const noBars = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 200"><text x="10" y="62">Design</text></svg>`;
    const doc = new DOMParser().parseFromString(addCanonicalGanttOverlay(noBars, model.tasks), "image/svg+xml");
    const connector = doc.querySelector(".note-connector")!;
    expect(connector.getAttribute("d")).toMatch(/^M 49 62 L /);
    const blank = [{ ...model.tasks[0]!, notes: [{ text: "   " }] }];
    const none = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg(), blank as never), "image/svg+xml");
    expect(none.querySelector(".fallback-note")).toBeNull();
  });

  it("splits multi-line notes into tspans", () => {
    const tasks = [{ ...model.tasks[0]!, notes: [{ text: "one\ntwo" }] }];
    const doc = new DOMParser().parseFromString(addCanonicalGanttOverlay(svg(), tasks as never), "image/svg+xml");
    const spans = [...doc.querySelectorAll(".fallback-note tspan")];
    expect(spans.map((span) => [span.textContent, span.getAttribute("dy")])).toEqual([
      ["one", "0"],
      ["two", "15"],
    ]);
  });

  it("leaves the input alone without tasks or when it cannot be parsed", () => {
    expect(addCanonicalGanttOverlay("<svg/>", [])).toBe("<svg/>");
    expect(addCanonicalGanttOverlay("<svg><g></svg>", model.tasks)).toBe("<svg><g></svg>");
  });

  it("draws a ghost bar for tasks being dragged", () => {
    const doc = new DOMParser().parseFromString(
      addCanonicalGanttOverlay(svg(), model.tasks, [], [], "", { taskIds: ["design"], days: 2 }),
      "image/svg+xml",
    );
    const ghost = doc.querySelector(".schedule-ghost")!;
    expect(ghost.getAttribute("x")).toBe(String(100 + 2 * 16));
    expect(ghost.getAttribute("width")).toBe("32");
  });
});

describe("alignClosedDayHatching", () => {
  const SVGNS = "http://www.w3.org/2000/svg";
  const originals = (SVGElement.prototype as unknown as { getBBox?: unknown }).getBBox;
  afterEach(() => {
    (SVGElement.prototype as unknown as { getBBox?: unknown }).getBBox = originals;
  });

  function build(closedDates: string[]) {
    const svg = document.createElementNS(SVGNS, "svg") as SVGSVGElement;
    const dates = ["21", "22", "23", "24"];
    svg.innerHTML =
      dates
        .map(
          (d, i) =>
            `<text data-timeline-header="top" data-x="${100 + i * 20}" ${closedDates.includes(d) ? 'data-closed-date="true"' : ""}>${d}</text>`,
        )
        .join("") +
      '<text data-y="150">Mo</text><text data-y="140">Tu</text>' +
      '<g class="closed-day-hatching"><rect x="0" y="40" width="1" height="1"/><rect x="0" y="40" width="1" height="1"/></g>';
    (SVGElement.prototype as unknown as { getBBox: unknown }).getBBox = function (this: Element) {
      const x = Number(this.getAttribute("data-x") ?? 0);
      return { x: x - 5, y: Number(this.getAttribute("data-y") ?? 0), width: 10, height: 10 };
    };
    return svg;
  }

  it("snaps each closed-day overlay onto its column and trims it above the lower weekday row", () => {
    const svg = build(["22", "23"]);
    alignClosedDayHatching(svg);
    const rects = [...svg.querySelectorAll(".closed-day-hatching rect")];
    expect(rects.map((r) => [r.getAttribute("x"), r.getAttribute("width"), r.getAttribute("height")])).toEqual([
      ["110", "20", "110"],
      ["130", "20", "110"],
    ]);
  });

  it("does nothing without at least two day columns, and ignores closed days beyond the overlays", () => {
    const one = build([]);
    one.querySelectorAll("[data-timeline-header]").forEach((e, i) => i > 0 && e.remove());
    alignClosedDayHatching(one);
    expect(one.querySelector(".closed-day-hatching rect")!.getAttribute("x")).toBe("0");
    const many = build(["21", "22", "23"]);
    many.querySelector(".closed-day-hatching rect")!.remove();
    expect(() => alignClosedDayHatching(many)).not.toThrow();
  });
});
