// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StrictMode, type ComponentProps } from "react";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { DiagramPreview } from "./DiagramPreview";
import * as ganttOverlay from "./render/canonical-gantt-overlay";
import * as sanitizeSvg from "./render/sanitize-svg";

afterEach(cleanup);

it.each(["Enter", " "])("consumes %j when selecting a task moves focus into the source editor", (key) => {
  const editor = document.createElement("textarea");
  editor.value = "[Build] lasts 3 days";
  document.body.append(editor);
  try {
    const select = vi.fn(() => {
      editor.focus();
      editor.setSelectionRange(8, editor.value.length);
    });
    const view = render(
      preview(
        '<svg xmlns="http://www.w3.org/2000/svg"><g data-task-id="build" role="button" tabindex="0"><text>Build</text></g></svg>',
        undefined,
        { onTaskSelect: select },
      ),
    );
    const task = view.container.querySelector('[data-task-id="build"]')!;
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    task.dispatchEvent(event);
    expect(select).toHaveBeenCalledWith("build");
    expect(document.activeElement).toBe(editor);
    expect(event.defaultPrevented).toBe(true);
    expect(editor.value).toBe("[Build] lasts 3 days");
  } finally {
    editor.remove();
  }
});

it("keeps overlays aligned with the displayed render while source changes", () => {
  const overlay = vi.spyOn(ganttOverlay, "decorateCanonicalGanttDocument");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Old task</text></svg>';
  const oldSource = "@startgantt\n[Old task] lasts 2 days\n@endgantt";
  const nextSource = "@startgantt\n[New task] lasts 3 days\n@endgantt";
  try {
    const view = render(preview(svg, undefined, { source: oldSource, renderedSource: oldSource }));
    expect(overlay).toHaveBeenCalledTimes(1);
    expect(overlay.mock.calls[0]?.[1]?.[0]?.label).toBe("Old task");
    const originalSvg = view.container.querySelector(".diagram-svg-host svg");
    view.rerender(
      preview(svg, undefined, { source: nextSource, renderedSource: oldSource, renderStatus: "rendering" }),
    );
    expect(overlay).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector(".diagram-svg-host svg")).toBe(originalSvg);
    view.rerender(
      preview(svg.replace("Old task", "New task"), undefined, { source: nextSource, renderedSource: nextSource }),
    );
    expect(overlay).toHaveBeenCalledTimes(2);
    expect(overlay.mock.calls[1]?.[1]?.[0]?.label).toBe("New task");
    expect(view.container.querySelector(".diagram-svg-host svg")?.textContent).toBe("New task");
  } finally {
    overlay.mockRestore();
  }
});

function preview(
  svg: string,
  linkedTaskIds?: ReadonlySet<string>,
  overrides?: Partial<ComponentProps<typeof DiagramPreview>>,
) {
  const callback = vi.fn();
  return (
    <DiagramPreview
      svg={svg}
      projectLinkedTaskIds={linkedTaskIds}
      tasks={[]}
      dependencies={[]}
      dividers={[]}
      verticalSeparators={[]}
      source=""
      zoom={1}
      selectedTaskId="build"
      onZoomChange={callback}
      onTaskSelect={callback}
      onNoteSelect={callback}
      onBackgroundSelect={callback}
      onTaskMove={callback}
      onTaskReorder={callback}
      onDividerReorder={callback}
      onVerticalSeparatorMove={callback}
      onVerticalSeparatorSelect={callback}
      onDividerSelect={callback}
      onTaskResize={callback}
      onDependencyCreate={callback}
      onDependencySelect={callback}
      onDependencyDelete={callback}
      onInteractionMessage={callback}
      resourceFilter=""
      renderStatus="idle"
      onRenderRetry={callback}
      parseDurationMs={0}
      openDocumentCount={1}
      openSourceBytes={0}
      resourceOverAllocations={[]}
      resourceCapacities={{}}
      onOpenResourceWorkload={callback}
      onDateHighlightRequest={callback}
      onLegendEditRequest={callback}
      onChangeBaseline={callback}
      onClearBaseline={callback}
      {...overrides}
    />
  );
}

it("sanitizes SVG at the final preview boundary and preserves task interaction metadata", () => {
  const view = render(
    preview(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
    <script>alert(2)</script><foreignObject><div>Unsafe</div></foreignObject>
    <g data-task-id="build" role="button" tabindex="0" aria-label="Select Build"><text class="label">Safe &amp; sound</text></g>
  </svg>`),
  );
  const svg = view.container.querySelector(".diagram-svg-host svg");
  expect(svg).not.toBeNull();
  expect(svg?.querySelector("script, foreignObject")).toBeNull();
  expect(svg?.hasAttribute("onload")).toBe(false);
  expect(svg?.querySelector('[data-task-id="build"]')?.getAttribute("data-selected")).toBe("true");
  expect(svg?.querySelector('[data-task-id="build"]')?.getAttribute("role")).toBe("button");
  expect(svg?.querySelector('[data-task-id="build"]')?.getAttribute("tabindex")).toBe("0");
  expect(svg?.querySelector("text")?.textContent).toBe("Safe & sound");
});

it("installs sanitized fragments through StrictMode replay without losing SVG namespaces or retaining unsafe links", () => {
  const view = render(
    <StrictMode>
      {preview(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><a href="javascript:alert(1)"><text>Link</text></a></svg>',
      )}
    </StrictMode>,
  );
  const svg = view.container.querySelector(".diagram-svg-host svg");
  expect(svg?.namespaceURI).toBe("http://www.w3.org/2000/svg");
  expect(svg?.getAttribute("viewBox")).toBe("0 0 120 80");
  expect(svg?.querySelector("a")?.hasAttribute("href")).toBe(false);
  expect(svg?.querySelector("text")?.textContent).toBe("Link");
});

it("parses the rendered SVG once, whatever the baseline report needs", () => {
  const parser = vi.spyOn(DOMParser.prototype, "parseFromString");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg"><text data-timeline-date="2026-10-12">Timeline marker</text></svg>';
  const stable = { tasks: [], dependencies: [], dividers: [], verticalSeparators: [] };
  const timelineParses = () =>
    parser.mock.calls.filter(([input, type]) => type === "image/svg+xml" && String(input).includes("Timeline marker"));
  try {
    const view = render(preview(svg, undefined, stable));
    expect(timelineParses()).toHaveLength(1);
    view.rerender(preview(svg, undefined, { ...stable, baselineSource: "@startgantt\n@endgantt" }));
    view.rerender(preview(svg, undefined, stable));
    view.rerender(preview(svg, undefined, { ...stable, baselineSource: "@startgantt\n@endgantt" }));
    expect(timelineParses()).toHaveLength(1);
  } finally {
    parser.mockRestore();
  }
});

it("moves selection markers on the installed SVG without re-sanitizing or reinstalling it", () => {
  const sanitize = vi.spyOn(sanitizeSvg, "sanitizeSvgFragment");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg">
    <g data-task-id="build"><text class="label">Build</text></g>
    <g data-task-id="test"><text class="label">Test</text></g>
    <g data-dependency-index="0"><path d="M0 0" /></g>
  </svg>`;
  try {
    const view = render(preview(svg, new Set(), { selectedTaskId: "build" }));
    const installed = view.container.querySelector(".diagram-svg-host svg");
    const sanitizeCalls = sanitize.mock.calls.length;
    expect(installed?.querySelector('[data-task-id="build"]')?.getAttribute("data-selected")).toBe("true");
    expect(installed?.querySelector('[data-task-id="test"]')?.hasAttribute("data-selected")).toBe(false);

    view.rerender(preview(svg, new Set(), { selectedTaskId: "test", selectedDependencyIndex: 0 }));
    expect(view.container.querySelector(".diagram-svg-host svg")).toBe(installed);
    expect(sanitize.mock.calls.length).toBe(sanitizeCalls);
    expect(installed?.querySelector('[data-task-id="build"]')?.hasAttribute("data-selected")).toBe(false);
    expect(installed?.querySelector('[data-task-id="test"]')?.getAttribute("data-selected")).toBe("true");
    expect(installed?.querySelector('[data-dependency-index="0"]')?.getAttribute("data-selected")).toBe("true");

    view.rerender(
      preview(svg, new Set(), {
        selectedTaskId: "build",
        selectedTaskIds: ["build", "test"],
        highlightedTaskId: "test",
      }),
    );
    expect(view.container.querySelector(".diagram-svg-host svg")).toBe(installed);
    expect(sanitize.mock.calls.length).toBe(sanitizeCalls);
    expect(installed?.querySelectorAll('[data-task-id][data-selected="true"]')).toHaveLength(2);
    expect(installed?.querySelector('[data-dependency-index="0"]')?.hasAttribute("data-selected")).toBe(false);
  } finally {
    sanitize.mockRestore();
  }
});

it("retains unchanged SVG nodes when link metadata rerenders and updates changed SVG safely", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Original</text></svg>';
  const view = render(preview(svg, new Set()));
  const original = view.container.querySelector(".diagram-svg-host svg");
  expect(original).not.toBeNull();
  view.rerender(preview(svg, new Set()));
  expect(view.container.querySelector(".diagram-svg-host svg")).toBe(original);
  view.rerender(
    preview(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script><text>Changed</text></svg>',
      new Set(),
    ),
  );
  const changed = view.container.querySelector(".diagram-svg-host svg");
  expect(changed).not.toBe(original);
  expect(changed?.textContent).toBe("Changed");
  expect(changed?.querySelector("script")).toBeNull();
  expect(changed?.hasAttribute("onload")).toBe(false);
});

const HOSTILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="alert(1)">
  <script>alert(1)</script>
  <style>rect { fill: u\\72l(javascript:alert(1)) }</style>
  <foreignObject><div onclick="alert(1)">Unsafe</div></foreignObject>
  <a href="javascript:alert(1)" xlink:href="jav&#x61;script:alert(2)"><text>Link</text></a>
  <use href="https://evil.example/sprite.svg#a" /><image href="https://evil.example/pixel.png" />
  <g data-task-id="build" onclick="alert(1)"><rect class="bar" x="10" y="10" width="40" height="12" onmouseover="alert(1)" /><text class="label" onfocus="alert(1)">Build</text></g>
  <text>Red</text>
</svg>`;
const UNSAFE = /<script|<style|foreignObject|href="\s*javascript:|evil\.example|u\\72l/i;

it("sanitises hostile SVG once at the end of the whole decoration chain", () => {
  // jsdom has no layout; the preview measures a label's box.
  (SVGElement.prototype as { getBBox?: () => object }).getBBox = () => ({ x: 0, y: 0, width: 40, height: 12 });
  const source = "@startgantt\n[Build] lasts 3 days\n@endgantt";
  const tasks = parseGantt(source).document.tasks;
  const view = render(
    preview(HOSTILE_SVG, new Set(["build"]), {
      tasks,
      source,
      renderedSource: source,
      remoteEditTaskId: "build",
      remoteEditColor: 'red;background:url(x)" onload="alert(1)',
      remoteEditName: "<img src=x onerror=alert(1)><script>alert(1)</script>",
      jiraTaskStatuses: new Map([["build", '"><script>alert(1)</script>' as never]]),
      progressForecast: { enabled: true, remainingDays: {}, asOf: "2026-09-22" },
    }),
  );
  const installed = view.container.querySelector(".diagram-svg-host svg");
  expect(installed).not.toBeNull();
  const html = installed!.outerHTML;
  expect(html).not.toMatch(UNSAFE);
  expect(installed!.querySelector("script, style, foreignObject, img")).toBeNull();
  for (const element of installed!.querySelectorAll("*"))
    for (const name of element.getAttributeNames()) expect(name).not.toMatch(/^on/i);
  // The decorations did run on the way: the markers are attributes on the task group, carrying only inert text.
  const group = installed!.querySelector('[data-task-id="build"]');
  expect(group?.getAttribute("data-remote-edit")).toBe("true");
  expect(group?.getAttribute("data-project-linked")).toBe("true");
  expect(installed!.querySelector(".remote-edit-badge text")?.textContent).toContain("<img");
});

it("installs the same markup from the decoration chain as sanitising the string directly", () => {
  const view = render(preview(HOSTILE_SVG, new Set(), { selectedTaskId: undefined }));
  const installed = view.container.querySelector(".diagram-svg-host svg")!;
  const direct = document.createElement("div");
  direct.append(sanitizeSvg.sanitizeSvgFragment(HOSTILE_SVG));
  // The preview names the SVG as a group; nothing else differs.
  expect(installed.getAttribute("role")).toBe("group");
  expect(installed.getAttribute("aria-label")).toMatch(/^Gantt diagram, /);
  const same = installed.cloneNode(true) as SVGElement;
  same.removeAttribute("role");
  same.removeAttribute("aria-label");
  expect(same.outerHTML).toBe(direct.querySelector("svg")!.outerHTML);
  expect(installed.outerHTML).not.toMatch(UNSAFE);
});
