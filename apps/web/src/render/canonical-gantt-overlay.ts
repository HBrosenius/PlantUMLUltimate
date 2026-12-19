import type { GanttDependency, GanttDivider, GanttTask, GanttVerticalSeparator } from "@plantuml-studio/diagram-gantt";
import { rovingDateStrip } from "./gantt-date-strip";
import { isWorkingDate, type GanttCalendar } from "../gantt-calendar";
import { resolveTaskDates } from "../gantt-schedule";
import { verticalRangeIndex } from "./vertical-range-index";
import { measurePreviewPhase, recordPreviewPhase } from "./preview-performance";

const SVG_NS = "http://www.w3.org/2000/svg";
let progressOverlayInstance = 0;

function numberAttribute(element: Element, name: string): number | undefined {
  const value = Number(element.getAttribute(name));
  return Number.isFinite(value) ? value : undefined;
}

function hasVisiblePaint(element: Element): boolean {
  const visible = (value: string | null) =>
    value !== null && value !== "none" && value !== "transparent" && value !== "#00000000";
  return (
    visible(element.getAttribute("fill")?.toLowerCase() ?? null) ||
    visible(element.getAttribute("stroke")?.toLowerCase() ?? null)
  );
}

function progressShade(shapes: readonly Element[]): { fill: string; opacity: string } {
  const color = shapes.map((shape) => shape.getAttribute("fill")).find((fill) => fill && /^#[0-9a-f]{6}$/i.test(fill));
  if (!color) return { fill: "#0f172a", opacity: "0.32" };
  const red = Number.parseInt(color.slice(1, 3), 16);
  const green = Number.parseInt(color.slice(3, 5), 16);
  const blue = Number.parseInt(color.slice(5, 7), 16);
  const brightness = red * 0.2126 + green * 0.7152 + blue * 0.0722;
  return brightness < 128 ? { fill: "#ffffff", opacity: "0.38" } : { fill: "#0f172a", opacity: "0.32" };
}

function durationInDays(task: GanttTask): number | undefined {
  if (!task.duration) return undefined;
  return task.duration.value * (task.duration.unit === "month" ? 30 : task.duration.unit === "week" ? 7 : 1);
}

function timelineDayWidth(document: Document): number | undefined {
  const columns = [...document.querySelectorAll("line")]
    .flatMap((line) => {
      const x1 = numberAttribute(line, "x1");
      const x2 = numberAttribute(line, "x2");
      const y1 = numberAttribute(line, "y1");
      const y2 = numberAttribute(line, "y2");
      return x1 !== undefined &&
        x2 !== undefined &&
        y1 !== undefined &&
        y2 !== undefined &&
        Math.abs(x1 - x2) < 0.01 &&
        Math.abs(y1 - y2) > 10
        ? [x1]
        : [];
    })
    .sort((a, b) => a - b);
  const gaps = columns
    .slice(1)
    .map((value, index) => value - columns[index]!)
    .filter((value) => value > 0.5);
  if (!gaps.length) return undefined;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

export function timelineColumnWidth(centers: readonly number[], fallback?: number): number | undefined {
  const gaps = centers
    .slice(1)
    .map((value, index) => value - centers[index]!)
    .filter((gap) => gap > 0.5)
    .sort((a, b) => a - b);
  return gaps.length ? gaps[Math.floor(gaps.length / 2)] : fallback;
}

export function dayColumnBounds(center: number, width: number): { left: number; right: number } {
  return { left: center - width / 2, right: center + width / 2 };
}

export function alignClosedDayHatching(svg: SVGSVGElement): void {
  const labels = [...svg.querySelectorAll<SVGTextElement>('[data-timeline-header="top"]')]
    .map((text) => {
      const box = text.getBBox();
      return { text, center: box.x + box.width / 2 };
    })
    .sort((a, b) => a.center - b.center);
  const width = timelineColumnWidth(labels.map((item) => item.center));
  if (!width) return;
  const closed = labels.filter((item) => item.text.getAttribute("data-closed-date") === "true");
  const overlays = [...svg.querySelectorAll<SVGRectElement>(".closed-day-hatching rect")];
  const lowerWeekdayTop = [...svg.querySelectorAll<SVGTextElement>("text")]
    .filter((text) => /^(?:Mo|Tu|We|Th|Fr|Sa|Su)$/i.test(text.textContent?.trim() ?? ""))
    .map((text) => text.getBBox().y)
    .sort((a, b) => b - a)[0];
  closed.forEach((item, index) => {
    const overlay = overlays[index];
    if (!overlay) return;
    const bounds = dayColumnBounds(item.center, width);
    overlay.setAttribute("x", String(bounds.left));
    overlay.setAttribute("width", String(width));
    if (lowerWeekdayTop !== undefined) {
      const top = Number(overlay.getAttribute("y"));
      overlay.setAttribute("height", String(Math.max(0, lowerWeekdayTop - top)));
    }
  });
}

interface Geometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

function pathMidpoint(path: SVGPathElement, fallback: Point): Point {
  try {
    const length = path.getTotalLength();
    if (!Number.isFinite(length) || length <= 0) return fallback;
    const point = path.getPointAtLength(length / 2);
    return Number.isFinite(point.x) && Number.isFinite(point.y) ? { x: point.x, y: point.y } : fallback;
  } catch {
    return fallback;
  }
}

function polygonBounds(polygon: SVGPolygonElement): Geometry | undefined {
  const values = (polygon.getAttribute("points") ?? "").match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (values.length < 6) return undefined;
  const xs = values.filter((_, index) => index % 2 === 0);
  const ys = values.filter((_, index) => index % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const PATH_COMMAND_ARITY: Record<string, number> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  T: 2,
  A: 7,
  Z: 0,
};

/**
 * Themed Gantt bars that span a closed day render as a rounded-rect `<path>` (arcs at the
 * corners) instead of a plain `<rect>`, so the overlay must derive bar bounds from `d` itself —
 * `getBBox()` is unreliable on the detached document this module parses the SVG into.
 */
function pathBounds(path: SVGPathElement): Geometry | undefined {
  const d = path.getAttribute("d");
  if (!d) return undefined;
  const commands = d.match(/[a-zA-Z][^a-zA-Z]*/g);
  if (!commands) return undefined;
  const xs: number[] = [];
  const ys: number[] = [];
  let currentX = 0;
  let currentY = 0;
  for (const command of commands) {
    const letter = command[0]!;
    const upper = letter.toUpperCase();
    const arity = PATH_COMMAND_ARITY[upper];
    if (arity === undefined || upper === "Z") continue;
    const relative = letter !== upper;
    const numbers =
      command
        .slice(1)
        .match(/-?\d+(?:\.\d+)?/g)
        ?.map(Number) ?? [];
    for (let index = 0; index + arity <= numbers.length; index += arity) {
      const group = numbers.slice(index, index + arity);
      let x: number | undefined;
      let y: number | undefined;
      if (upper === "H") {
        x = group[0];
        y = currentY;
      } else if (upper === "V") {
        x = currentX;
        y = group[0];
      } else {
        x = group[arity - 2];
        y = group[arity - 1];
      }
      if (x === undefined || y === undefined) continue;
      if (relative) {
        x += currentX;
        y += currentY;
      }
      xs.push(x);
      ys.push(y);
      currentX = x;
      currentY = y;
    }
  }
  if (!xs.length) return undefined;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function addCanonicalGanttOverlay(
  svg: string,
  tasks: readonly GanttTask[] | undefined,
  ...rest: Parameters<typeof decorateCanonicalGanttDocument> extends [unknown, unknown, ...infer Rest] ? Rest : never
): string {
  if (typeof DOMParser === "undefined" || !tasks?.length) return svg;
  const document = measurePreviewPhase("overlay-parse", () => new DOMParser().parseFromString(svg, "image/svg+xml"));
  if (document.querySelector("parsererror")) return svg;
  decorateCanonicalGanttDocument(document, tasks, ...rest);
  return measurePreviewPhase("overlay-serialize", () =>
    new XMLSerializer().serializeToString(document.documentElement),
  );
}

/**
 * The overlay on an already parsed SVG document, edited in place. The preview parses the renderer's SVG once and
 * threads the document through every decoration (see `parseSvgDocument`), instead of serialising and re-parsing it
 * between stages.
 */
export function decorateCanonicalGanttDocument(
  document: Document,
  tasks: readonly GanttTask[],
  dependencies: readonly GanttDependency[] = [],
  dividers: readonly GanttDivider[] = [],
  resourceFilter = "",
  scheduleGhost?: { taskIds: readonly string[]; days: number },
  projectStart?: string,
  calendar?: GanttCalendar,
  verticalSeparators: readonly GanttVerticalSeparator[] = [],
): void {
  const constructionStarted = performance.now();
  const root = document.documentElement;
  const texts = [...root.querySelectorAll("text")];
  const rects = [...root.querySelectorAll("rect")].filter(hasVisiblePaint);
  const polygons = [...root.querySelectorAll("polygon")];
  // Dependency arrowheads are triangles and can sit inside a successor's date
  // column. Including them expands its task hitbox into the preceding bar.
  const paintedPolygons = polygons.filter(
    (polygon) => hasVisiblePaint(polygon) && new Set(polygon.getAttribute("points")?.trim().split(/\s+/)).size > 3,
  );
  const paintedPaths = [...root.querySelectorAll("path")].filter(hasVisiblePaint);
  const canonicalDependencyPaths = [...root.querySelectorAll("path")].filter((path) => {
    const stroke = path.getAttribute("stroke")?.toLowerCase();
    const fill = path.getAttribute("fill")?.toLowerCase();
    return Boolean(
      path.getAttribute("d") &&
      stroke &&
      stroke !== "none" &&
      stroke !== "transparent" &&
      (fill === "#00000000" || fill === "none" || !fill),
    );
  });
  const canonicalArrowheads = [...root.querySelectorAll("polygon")].filter((polygon) => {
    const stroke = polygon.getAttribute("stroke")?.toLowerCase();
    const fill = polygon.getAttribute("fill")?.toLowerCase();
    return Boolean(
      polygon.getAttribute("points") &&
      stroke &&
      stroke !== "none" &&
      fill &&
      fill !== "none" &&
      fill !== "transparent",
    );
  });
  // Original shape geometry is immutable while overlays are added. Cache even
  // missing bounds, and keep the cache local so later renders cannot reuse it.
  const shapeBounds = new Map<Element, Geometry | undefined>();
  const boundsFor = (shape: Element): Geometry | undefined => {
    if (shapeBounds.has(shape)) return shapeBounds.get(shape);
    let bounds: Geometry | undefined;
    if (shape.tagName === "rect") {
      const x = numberAttribute(shape, "x");
      const y = numberAttribute(shape, "y");
      const width = numberAttribute(shape, "width");
      const height = numberAttribute(shape, "height");
      if (x !== undefined && y !== undefined && width !== undefined && height !== undefined)
        bounds = { x, y, width, height };
    } else if (shape.tagName === "polygon") {
      bounds = polygonBounds(shape as SVGPolygonElement);
    } else if (shape.tagName === "path") {
      bounds = pathBounds(shape as SVGPathElement);
    }
    shapeBounds.set(shape, bounds);
    return bounds;
  };
  const geometry = new Map<string, Geometry>();
  const gridDayWidth = timelineDayWidth(document);
  const claimedLabels = new Set<SVGTextElement>();
  const labelsByText = new Map<string, SVGTextElement[]>();
  for (const text of texts) {
    const value = text.textContent?.trim() ?? "";
    const keys = new Set([value]);
    for (let index = value.indexOf(" {"); index >= 0; index = value.indexOf(" {", index + 2))
      keys.add(value.slice(0, index));
    for (const key of keys) {
      const labels = labelsByText.get(key) ?? [];
      labels.push(text);
      labelsByText.set(key, labels);
    }
  }
  const rectsAt = verticalRangeIndex(rects, boundsFor);
  const polygonsAt = verticalRangeIndex(paintedPolygons, boundsFor);
  const pathsAt = verticalRangeIndex(paintedPaths, boundsFor);
  const milestonesAt = verticalRangeIndex(polygons, boundsFor);
  const sharedRowTasks = new Set(tasks.flatMap((task) => (task.sameRowTaskId ? [task.id, task.sameRowTaskId] : [])));
  const resolvedDates = calendar ? resolveTaskDates(tasks, dependencies, projectStart, calendar) : undefined;

  const numberedDates = texts.flatMap((text) => {
    const day = Number(text.textContent?.trim());
    const textX = numberAttribute(text, "x");
    const textWidth = numberAttribute(text, "textLength") ?? 0;
    const x = textX === undefined ? undefined : textX + textWidth / 2;
    const y = numberAttribute(text, "y");
    return Number.isInteger(day) && day >= 1 && day <= 31 && x !== undefined && y !== undefined
      ? [{ text, day, x, y }]
      : [];
  });
  const topDateY = numberedDates.length ? Math.min(...numberedDates.map((item) => item.y)) : undefined;
  const topDates = numberedDates
    .filter((item) => topDateY !== undefined && Math.abs(item.y - topDateY) < 1)
    .sort((a, b) => a.x - b.x);
  const bottomDateY = numberedDates.length ? Math.max(...numberedDates.map((item) => item.y)) : undefined;
  const bottomDates = numberedDates
    .filter((item) => bottomDateY !== undefined && Math.abs(item.y - bottomDateY) < 1)
    .sort((a, b) => a.x - b.x);
  // Date-label spacing is the authoritative day column geometry. The SVG also contains
  // vertical task/resource borders; including those in the width calculation can select
  // a half-column gap and make weekend hatching spill into the preceding working day.
  const canonicalDayWidth = timelineColumnWidth(
    topDates.map((item) => item.x),
    gridDayWidth,
  );
  const monthNames = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  const firstMonth = texts
    .flatMap((text) => {
      const match = text.textContent?.trim().match(/^([A-Za-z]+)\s+(\d{4})$/);
      const month = match?.[1] ? monthNames.indexOf(match[1].toLowerCase()) : -1;
      const x = numberAttribute(text, "x");
      return month >= 0 && match?.[2] && x !== undefined
        ? [{ month, year: Number(match[2]), x, y: numberAttribute(text, "y") }]
        : [];
    })
    .sort((a, b) => a.x - b.x)[0];
  // A short first month is rendered as "Sep", while the next header includes its year.
  // Anchor the first day to that leading month instead of assigning it to the next month.
  const leadingMonth =
    firstMonth && firstMonth.y !== undefined
      ? texts
          .flatMap((text) => {
            const value = text.textContent?.trim().toLowerCase();
            const month = monthNames.findIndex((name) => value === name || value === name.slice(0, 3));
            const x = numberAttribute(text, "x");
            const y = numberAttribute(text, "y");
            return month >= 0 &&
              x !== undefined &&
              y !== undefined &&
              x < firstMonth.x &&
              Math.abs(y - firstMonth.y!) < 1
              ? [{ month, x }]
              : [];
          })
          .sort((a, b) => a.x - b.x)[0]
      : undefined;
  const projectDate = projectStart ? new Date(`${projectStart}T00:00:00Z`) : undefined;
  let timelineYear = firstMonth
    ? firstMonth.year - Number(leadingMonth !== undefined && leadingMonth.month > firstMonth.month)
    : projectDate?.getUTCFullYear();
  let timelineMonth = leadingMonth?.month ?? firstMonth?.month ?? projectDate?.getUTCMonth();
  let previousDay: number | undefined;
  if (timelineYear !== undefined && timelineMonth !== undefined)
    for (const item of topDates) {
      if (previousDay !== undefined && item.day < previousDay) {
        timelineMonth += 1;
        if (timelineMonth > 11) {
          timelineMonth = 0;
          timelineYear += 1;
        }
      }
      const date = `${timelineYear}-${String(timelineMonth + 1).padStart(2, "0")}-${String(item.day).padStart(2, "0")}`;
      item.text.setAttribute("data-timeline-date", date);
      item.text.setAttribute("data-timeline-x", String(item.x));
      item.text.setAttribute("data-timeline-header", "top");
      item.text.setAttribute("role", "button");
      item.text.setAttribute("tabindex", "0");
      item.text.setAttribute("aria-label", `${item.text.textContent?.trim() ?? ""}, highlight ${date}`);
      if (calendar && !isWorkingDate(date, calendar)) item.text.setAttribute("data-closed-date", "true");
      previousDay = item.day;
    }

  for (const item of bottomDates) {
    const matchingTop = topDates.reduce<(typeof topDates)[number] | undefined>(
      (closest, candidate) =>
        !closest || Math.abs(candidate.x - item.x) < Math.abs(closest.x - item.x) ? candidate : closest,
      undefined,
    );
    if (!matchingTop || !canonicalDayWidth || Math.abs(matchingTop.x - item.x) > canonicalDayWidth / 2) continue;
    const date = matchingTop.text.getAttribute("data-timeline-date");
    if (!date) continue;
    item.text.setAttribute("data-timeline-date", date);
    item.text.setAttribute("data-timeline-x", String(matchingTop.x));
    item.text.setAttribute("data-timeline-header", "bottom");
    item.text.setAttribute("role", "button");
    item.text.setAttribute("tabindex", "0");
    item.text.setAttribute("aria-label", `${item.text.textContent?.trim() ?? ""}, highlight ${date}`);
    if (calendar && !isWorkingDate(date, calendar)) item.text.setAttribute("data-closed-date", "true");
  }
  rovingDateStrip(root);

  const closedDates = topDates.filter((item) => item.text.getAttribute("data-closed-date") === "true");
  if (closedDates.length && canonicalDayWidth) {
    const definitions = document.createElementNS(SVG_NS, "defs");
    const pattern = document.createElementNS(SVG_NS, "pattern");
    pattern.setAttribute("id", "closed-day-hatch");
    pattern.setAttribute("width", "7");
    pattern.setAttribute("height", "7");
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("patternTransform", "rotate(45)");
    const hatch = document.createElementNS(SVG_NS, "line");
    hatch.setAttribute("x1", "0");
    hatch.setAttribute("y1", "0");
    hatch.setAttribute("x2", "0");
    hatch.setAttribute("y2", "7");
    hatch.setAttribute("stroke", "#64748b");
    hatch.setAttribute("stroke-width", "1.5");
    hatch.setAttribute("opacity", "0.42");
    pattern.append(hatch);
    definitions.append(pattern);
    root.prepend(definitions);

    const viewBox = root.getAttribute("viewBox")?.split(/\s+/).map(Number);
    const diagramBottom = viewBox?.length === 4 ? viewBox[1]! + viewBox[3]! : (numberAttribute(root, "height") ?? 0);
    const timelineTop = (topDateY ?? 0) + 5;
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", "closed-day-hatching");
    group.setAttribute("aria-hidden", "true");
    group.setAttribute("pointer-events", "none");
    for (const item of closedDates) {
      const bounds = dayColumnBounds(item.x, canonicalDayWidth);
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(bounds.left));
      rect.setAttribute("y", String(timelineTop));
      rect.setAttribute("width", String(canonicalDayWidth));
      rect.setAttribute("height", String(Math.max(0, diagramBottom - timelineTop)));
      rect.setAttribute("fill", "url(#closed-day-hatch)");
      group.append(rect);
    }
    root.append(group);
  }

  const progressClipPrefix = `plantuml-ultimate-progress-${++progressOverlayInstance}`;
  let progressClipIndex = 0;
  for (const task of tasks) {
    const label = labelsByText.get(task.label)?.find((text) => !claimedLabels.has(text));
    if (label) claimedLabels.add(label);
    const textY = label ? numberAttribute(label, "y") : undefined;
    if (!label || textY === undefined) continue;
    // Handwritten fonts can produce taller bars even at the default 12px size.
    // Scale the row cutoff with the label instead of losing those hit targets.
    const maxRowHeight = Math.max(30, (numberAttribute(label, "font-size") ?? 12) * 3);
    const taskDates = resolvedDates?.get(task.id);
    const startColumn = topDates.find((item) => item.text.getAttribute("data-timeline-date") === taskDates?.start);
    const endColumn = topDates.find((item) => item.text.getAttribute("data-timeline-date") === taskDates?.end);
    const withinTaskDates = (bounds: Geometry | undefined) => {
      // Dates disambiguate bars on a shared row. On a unique row, the actual
      // rendered shapes are authoritative even if engine offset semantics differ.
      if (!sharedRowTasks.has(task.id)) return true;
      if (!bounds || !startColumn || !endColumn || !canonicalDayWidth) return true;
      const center = bounds.x + bounds.width / 2;
      return center >= startColumn.x - canonicalDayWidth / 2 && center <= endColumn.x + canonicalDayWidth / 2;
    };
    const rowBars = rectsAt(textY).filter((rect) => {
      const bounds = boundsFor(rect);
      return (
        bounds &&
        bounds.height <= maxRowHeight &&
        textY >= bounds.y &&
        textY <= bounds.y + bounds.height &&
        withinTaskDates(bounds)
      );
    });
    const rowPolygons = task.milestone
      ? []
      : polygonsAt(textY).filter((polygon) => {
          const bounds = boundsFor(polygon);
          return (
            bounds &&
            bounds.height <= maxRowHeight &&
            textY >= bounds.y &&
            textY <= bounds.y + bounds.height &&
            withinTaskDates(bounds)
          );
        });
    const rowPaths = task.milestone
      ? []
      : pathsAt(textY).filter((path) => {
          const bounds = boundsFor(path);
          return (
            bounds &&
            bounds.height <= maxRowHeight &&
            textY >= bounds.y &&
            textY <= bounds.y + bounds.height &&
            withinTaskDates(bounds)
          );
        });
    const milestoneShapes = task.milestone
      ? milestonesAt(textY).filter((polygon) => {
          const bounds = boundsFor(polygon);
          return (
            bounds &&
            bounds.height <= maxRowHeight &&
            textY >= bounds.y &&
            textY <= bounds.y + bounds.height &&
            withinTaskDates(bounds)
          );
        })
      : [];
    const labelBounds =
      task.milestone && !rowBars.length && !milestoneShapes.length
        ? [
            {
              x: numberAttribute(label, "x") ?? 0,
              y: textY - 12,
              width: Math.max(12, task.label.length * 6.5),
              height: 14,
            },
          ]
        : [];
    if (!rowBars.length && !rowPolygons.length && !rowPaths.length && !milestoneShapes.length && !labelBounds.length)
      continue;
    const bounds = [...rowBars, ...rowPolygons, ...rowPaths, ...milestoneShapes]
      .flatMap((shape) => boundsFor(shape) ?? [])
      .concat(labelBounds);
    if (!bounds.length) continue;
    const x = Math.min(...bounds.map((item) => item.x));
    const y = Math.min(...bounds.map((item) => item.y));
    const right = Math.max(...bounds.map((item) => item.x + item.width));
    const bottom = Math.max(...bounds.map((item) => item.y + item.height));
    const visibleWidth = right - x;
    const visibleHeight = bottom - y;
    const hitPaddingX = task.milestone ? Math.max(4, (24 - visibleWidth) / 2) : 0;
    const hitPaddingY = task.milestone ? Math.max(4, (24 - visibleHeight) / 2) : 0;
    const hitX = x - hitPaddingX;
    const hitY = y - hitPaddingY;
    const width = visibleWidth + hitPaddingX * 2;
    const height = visibleHeight + hitPaddingY * 2;
    const resourceMatch =
      !resourceFilter ||
      (task.resources ?? []).some((item) => item.value.toLocaleLowerCase() === resourceFilter.toLocaleLowerCase());
    geometry.set(task.id, { x: hitX, y: hitY, width, height });
    rowBars.forEach((bar) => {
      bar.setAttribute("data-visual-task-id", task.id);
      bar.setAttribute("data-resource-match", String(resourceMatch));
    });
    rowPolygons.forEach((shape) => {
      shape.setAttribute("data-visual-task-id", task.id);
      shape.setAttribute("data-resource-match", String(resourceMatch));
    });
    rowPaths.forEach((shape) => {
      shape.setAttribute("data-visual-task-id", task.id);
      shape.setAttribute("data-resource-match", String(resourceMatch));
    });
    milestoneShapes.forEach((shape) => {
      shape.setAttribute("data-visual-task-id", task.id);
      shape.setAttribute("data-resource-match", String(resourceMatch));
    });
    label.setAttribute("data-visual-task-id", task.id);
    label.setAttribute("data-resource-match", String(resourceMatch));
    // PlantUML links the bar, while the visible task label can overlap it.
    // Give that label the same renderer-provided destination, never a text match.
    const taskLink = [...rowBars, ...rowPolygons, ...rowPaths, ...milestoneShapes]
      .map((shape) => shape.closest("a[href]"))
      .find((anchor) => anchor);
    if (taskLink && !label.closest("a")) {
      const labelLink = taskLink.cloneNode(false) as Element;
      labelLink.removeAttribute("id");
      const title = taskLink.querySelector("title");
      if (title) labelLink.append(title.cloneNode(true));
      label.replaceWith(labelLink);
      labelLink.append(label);
    }
    const completion = task.completion?.value;
    if (completion !== undefined && completion > 0 && completion < 100 && !task.milestone) {
      const progressShapes: Element[] = rowBars.length ? rowBars : rowPaths.length ? rowPaths : rowPolygons;
      const progressBounds = progressShapes.flatMap((shape) => boundsFor(shape) ?? []);
      if (progressBounds.length) {
        const progressX = Math.min(...progressBounds.map((part) => part.x));
        const progressY = Math.min(...progressBounds.map((part) => part.y));
        const progressRight = Math.max(...progressBounds.map((part) => part.x + part.width));
        const progressBottom = Math.max(...progressBounds.map((part) => part.y + part.height));
        const clipId = `${progressClipPrefix}-${progressClipIndex++}`;
        let definitions = root.querySelector("defs");
        if (!definitions) {
          definitions = document.createElementNS(SVG_NS, "defs");
          root.prepend(definitions);
        }
        const clip = document.createElementNS(SVG_NS, "clipPath");
        clip.setAttribute("id", clipId);
        clip.setAttribute("clipPathUnits", "userSpaceOnUse");
        for (const shape of progressShapes) {
          const copy = document.createElementNS(SVG_NS, shape.tagName.toLowerCase());
          const attributes =
            shape.tagName === "rect"
              ? ["x", "y", "width", "height", "rx", "ry"]
              : shape.tagName === "path"
                ? ["d"]
                : ["points"];
          for (const name of attributes) {
            const value = shape.getAttribute(name);
            if (value !== null) copy.setAttribute(name, value);
          }
          const transform = shape.getAttribute("transform");
          if (transform) copy.setAttribute("transform", transform);
          copy.setAttribute("fill", "#ffffff");
          clip.append(copy);
        }
        definitions.append(clip);
        const progress = document.createElementNS(SVG_NS, "rect");
        progress.setAttribute("class", "gantt-task-progress");
        progress.setAttribute("data-progress-task-id", task.id);
        progress.setAttribute("data-completion", String(completion));
        progress.setAttribute("data-resource-match", String(resourceMatch));
        progress.setAttribute("x", String(progressX));
        progress.setAttribute("y", String(progressY));
        progress.setAttribute("width", String(((progressRight - progressX) * completion) / 100));
        progress.setAttribute("height", String(progressBottom - progressY));
        progress.setAttribute("clip-path", `url(#${clipId})`);
        progress.setAttribute("pointer-events", "none");
        const shade = progressShade(progressShapes);
        progress.setAttribute("fill", shade.fill);
        progress.setAttribute("fill-opacity", shade.opacity);
        label.parentNode?.insertBefore(progress, label);
      }
    }
    if (completion !== undefined) {
      const completionLabel = document.createElementNS(SVG_NS, "tspan");
      completionLabel.setAttribute("class", "gantt-completion-label");
      completionLabel.setAttribute("data-completion-state", completion === 100 ? "done" : "open");
      completionLabel.setAttribute("dx", "8");
      completionLabel.setAttribute("font-size", "0.65em");
      completionLabel.setAttribute("font-weight", "700");
      completionLabel.setAttribute("fill", completion === 100 ? "#166534" : "#334155");
      completionLabel.textContent = completion === 100 ? "100% ✓ Done" : `${completion}%`;
      label.append(completionLabel);
    }

    const duration = durationInDays(task);
    const dayWidth = canonicalDayWidth ?? (duration ? (width + 4) / duration : 16);
    if (scheduleGhost?.taskIds.includes(task.id)) {
      const ghost = document.createElementNS(SVG_NS, "rect");
      ghost.setAttribute("class", "schedule-ghost");
      ghost.setAttribute("x", String(x + scheduleGhost.days * dayWidth));
      ghost.setAttribute("y", String(y));
      ghost.setAttribute("width", String(width));
      ghost.setAttribute("height", String(height));
      root.append(ghost);
    }
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", "task interaction-task");
    group.setAttribute("data-task-id", task.id);
    group.setAttribute("data-resource-match", String(resourceMatch));
    group.setAttribute(
      "data-draggable",
      task.start?.resolved ||
        (task.milestone && "resolved" in task.milestone && task.milestone.resolved) ||
        dependencies.some((item) => item.successorTaskId === task.id)
        ? "true"
        : "false",
    );
    group.setAttribute("data-duration-unit", task.duration?.unit ?? "day");
    group.setAttribute("data-day-width", String(dayWidth));
    group.setAttribute("tabindex", "0");
    group.setAttribute("role", "button");
    group.setAttribute(
      "aria-label",
      `Select ${task.label}${completion === 100 ? ", 100% complete, done" : completion === undefined ? "" : `, ${completion}% complete`}`,
    );
    group.setAttribute(
      "aria-keyshortcuts",
      "Enter Space Alt+ArrowLeft Alt+ArrowRight Control+ArrowUp Control+ArrowDown",
    );

    const hitBar = document.createElementNS(SVG_NS, "rect");
    hitBar.setAttribute("class", "bar interaction-hit");
    hitBar.setAttribute("x", String(hitX));
    hitBar.setAttribute("y", String(hitY));
    hitBar.setAttribute("width", String(width));
    hitBar.setAttribute("height", String(height));

    const textX = numberAttribute(label, "x") ?? x;
    const labelHit = document.createElementNS(SVG_NS, "rect");
    labelHit.setAttribute("class", "label-hit interaction-hit");
    labelHit.setAttribute("x", String(textX));
    labelHit.setAttribute("y", String(textY - 12));
    labelHit.setAttribute("width", String(Math.max(12, task.label.length * 6.5)));
    labelHit.setAttribute("height", "14");
    // Keep the bar above overlapping label hit areas so its center remains clickable.
    group.append(labelHit, hitBar);

    if (task.duration) {
      const resize = document.createElementNS(SVG_NS, "rect");
      resize.setAttribute("data-resize-handle", "end");
      resize.setAttribute("class", "resize-handle");
      resize.setAttribute("x", String(x + width - 4));
      resize.setAttribute("y", String(y));
      resize.setAttribute("width", "8");
      resize.setAttribute("height", String(height));
      group.append(resize);
    }

    for (const anchor of ["start", "end"] as const) {
      const dependency = document.createElementNS(SVG_NS, "circle");
      dependency.setAttribute("data-dependency-handle", anchor);
      dependency.setAttribute("data-dependency-target-handle", anchor);
      dependency.setAttribute("class", `dependency-handle dependency-handle-${anchor}`);
      dependency.setAttribute("cx", String(anchor === "start" ? x - 8 : x + width + 8));
      dependency.setAttribute("cy", String(y + height / 2));
      dependency.setAttribute("r", "5");
      dependency.setAttribute(
        "aria-label",
        `${anchor === "start" ? "Start" : "End"} dependency anchor for ${task.label}`,
      );
      group.append(dependency);
    }
    root.append(group);
    if (task.completion?.value === 100 && !task.milestone && visibleWidth >= 12 && visibleHeight >= 10) {
      const marker = document.createElementNS(SVG_NS, "g");
      marker.setAttribute("class", "gantt-done-marker");
      marker.setAttribute("data-completion-marker", task.id);
      marker.setAttribute("data-resource-match", String(resourceMatch));
      marker.setAttribute("pointer-events", "none");
      const markerRadius = Math.min(6, (visibleHeight - 2) / 2);
      // Rects sharing the label's row can include unrelated shapes far to the right;
      // anchor on the leftmost bar and extend only across segments that touch it
      // (allowing for closed-day gaps), so the check sits at this task's own end.
      const gapLimit = (canonicalDayWidth ?? 16) * 3;
      const segments = bounds.filter((item) => item.width > 0).sort((a, b) => a.x - b.x);
      let markerRight = segments[0] ? segments[0].x + segments[0].width : right;
      for (const segment of segments.slice(1)) {
        if (segment.x - markerRight > gapLimit) break;
        markerRight = Math.max(markerRight, segment.x + segment.width);
      }
      const centerX = markerRight - markerRadius - 2;
      const centerY = y + visibleHeight / 2;
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", String(centerX));
      circle.setAttribute("cy", String(centerY));
      circle.setAttribute("r", String(markerRadius));
      circle.setAttribute("fill", "#15803d");
      circle.setAttribute("stroke", "#ffffff");
      circle.setAttribute("stroke-width", "1.5");
      const check = document.createElementNS(SVG_NS, "text");
      check.setAttribute("x", String(centerX));
      check.setAttribute("y", String(centerY));
      check.setAttribute("text-anchor", "middle");
      check.setAttribute("dominant-baseline", "central");
      check.setAttribute("font-size", String(markerRadius * 1.5));
      check.setAttribute("font-weight", "700");
      check.setAttribute("fill", "#ffffff");
      check.textContent = "✓";
      marker.append(circle, check);
      root.append(marker);
    }
  }

  const viewBoxWidth =
    Number(root.getAttribute("viewBox")?.split(/\s+/)[2] ?? root.getAttribute("width")?.replace(/[^\d.]/g, "")) || 800;
  dividers.forEach((divider, index) => {
    const label = texts.find(
      (text) => !text.hasAttribute("data-visual-task-id") && text.textContent?.trim() === divider.label,
    );
    const y = label ? numberAttribute(label, "y") : undefined;
    if (!label || y === undefined) return;
    label.setAttribute("data-visual-divider-index", String(index));
    for (const line of root.querySelectorAll("line")) {
      const y1 = numberAttribute(line, "y1");
      const y2 = numberAttribute(line, "y2");
      if (y1 !== undefined && y2 !== undefined && Math.abs(y1 - y2) < 0.1 && Math.abs(y1 - y) < 14)
        line.setAttribute("data-visual-divider-index", String(index));
    }
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", "divider-row interaction-divider");
    group.setAttribute("data-divider-index", String(index));
    group.setAttribute("role", "button");
    group.setAttribute("tabindex", "0");
    group.setAttribute("aria-label", `Move divider ${divider.label}`);
    const hit = document.createElementNS(SVG_NS, "rect");
    hit.setAttribute("class", "divider-hit interaction-hit");
    hit.setAttribute("x", "0");
    hit.setAttribute("y", String(y - 14));
    hit.setAttribute("width", String(viewBoxWidth));
    hit.setAttribute("height", "20");
    group.append(hit);
    root.append(group);
  });

  verticalSeparators.forEach((separator, index) => {
    const reference = tasks.find((task) =>
      [task.label, task.alias?.value].some(
        (value) => value?.trim().toLowerCase() === separator.taskLabel.trim().toLowerCase(),
      ),
    );
    const bounds = reference ? geometry.get(reference.id) : undefined;
    if (!bounds || !canonicalDayWidth) return;
    const signedOffset = (separator.direction === "before" ? -1 : 1) * separator.offset;
    const x = (separator.anchor === "start" ? bounds.x : bounds.x + bounds.width) + signedOffset * canonicalDayWidth;
    const viewBox = root.getAttribute("viewBox")?.split(/\s+/).map(Number);
    const top = viewBox?.[1] ?? 0;
    const height = viewBox?.[3] ?? numberAttribute(root, "height") ?? 0;
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", "vertical-separator interaction-vertical-separator");
    group.setAttribute("data-vertical-separator-index", String(index));
    group.setAttribute("data-day-width", String(canonicalDayWidth));
    group.setAttribute("role", "button");
    group.setAttribute("tabindex", "0");
    group.setAttribute("aria-label", `Move vertical separator at ${separator.taskLabel}'s ${separator.anchor}`);
    const visible = document.createElementNS(SVG_NS, "line");
    visible.setAttribute("class", "vertical-separator-guide");
    visible.setAttribute("x1", String(x));
    visible.setAttribute("x2", String(x));
    visible.setAttribute("y1", String(top));
    visible.setAttribute("y2", String(top + height));
    group.append(visible);
    const hit = document.createElementNS(SVG_NS, "line");
    hit.setAttribute("class", "vertical-separator-hit interaction-hit");
    hit.setAttribute("x1", String(x));
    hit.setAttribute("x2", String(x));
    hit.setAttribute("y1", String(top));
    hit.setAttribute("y2", String(top + height));
    group.append(hit);
    root.append(group);
  });

  const dependencyAnchors = new Map<number, Point>();
  dependencies.forEach((dependency, index) => {
    const predecessor = geometry.get(dependency.predecessorTaskId);
    const successor = geometry.get(dependency.successorTaskId);
    if (!predecessor || !successor) return;
    const predecessorUsesStart =
      dependency.relation === "start-after-start" || dependency.relation === "end-after-start";
    const successorUsesEnd = dependency.relation === "end-after-end" || dependency.relation === "end-after-start";
    const x1 = predecessorUsesStart ? predecessor.x : predecessor.x + predecessor.width;
    const y1 = predecessor.y + predecessor.height / 2;
    const x2 = successorUsesEnd ? successor.x + successor.width : successor.x;
    const y2 = successor.y + successor.height / 2;
    const bend = Math.max(12, Math.abs(x2 - x1) / 3);
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("class", "dependency interaction-dependency");
    path.setAttribute("data-dependency-index", String(index));
    path.setAttribute("tabindex", "0");
    path.setAttribute("role", "button");
    path.setAttribute(
      "aria-label",
      `Select dependency from ${dependency.predecessor.value} to ${dependency.successor.value}`,
    );
    path.setAttribute("data-predecessor-task-id", dependency.predecessorTaskId);
    path.setAttribute("data-successor-task-id", dependency.successorTaskId);
    path.setAttribute("data-predecessor-anchor", predecessorUsesStart ? "start" : "end");
    path.setAttribute("data-successor-anchor", successorUsesEnd ? "end" : "start");
    path.setAttribute("data-x1", String(x1));
    path.setAttribute("data-y1", String(y1));
    path.setAttribute("data-x2", String(x2));
    path.setAttribute("data-y2", String(y2));
    const previewPathData = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
    const pathData = canonicalDependencyPaths[index]?.getAttribute("d") ?? previewPathData;
    path.setAttribute("data-preview-d", previewPathData);
    path.setAttribute("data-original-d", pathData);
    path.setAttribute("d", pathData);
    const arrowhead = canonicalArrowheads[index];
    if (arrowhead) {
      arrowhead.setAttribute("data-dependency-index", String(index));
      arrowhead.setAttribute("data-canonical-dependency-arrowhead", "true");
      // Keep the larger arrowhead as a pointer target, but expose only the
      // keyboard-focusable path as the dependency's accessible button.
      arrowhead.setAttribute("aria-hidden", "true");
    }
    root.append(path);
    dependencyAnchors.set(index, pathMidpoint(path, { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }));
  });

  const annotations: Array<{ text: string; anchorX: number; anchorY: number; owner: string }> = [];
  for (const task of tasks) {
    const bounds = geometry.get(task.id);
    const taskLabel = !bounds
      ? texts.find((text) => {
          const value = text.textContent?.trim();
          return value === task.label || value?.startsWith(`${task.label} {`);
        })
      : undefined;
    const labelX = taskLabel ? numberAttribute(taskLabel, "x") : undefined;
    const labelY = taskLabel ? numberAttribute(taskLabel, "y") : undefined;
    if (!bounds && (labelX === undefined || labelY === undefined)) continue;
    for (const note of task.notes ?? [])
      if (note.text.trim())
        annotations.push({
          text: note.text,
          anchorX: bounds ? bounds.x + bounds.width : labelX! + Math.max(24, task.label.length * 6.5),
          anchorY: bounds ? bounds.y + bounds.height / 2 : labelY!,
          owner: `task:${task.id}`,
        });
  }
  dependencies.forEach((dependency, index) => {
    const predecessor = geometry.get(dependency.predecessorTaskId);
    const successor = geometry.get(dependency.successorTaskId);
    if (!predecessor || !successor) return;
    const predecessorUsesStart =
      dependency.relation === "start-after-start" || dependency.relation === "end-after-start";
    const successorUsesEnd = dependency.relation === "end-after-end" || dependency.relation === "end-after-start";
    const fallbackAnchor = {
      x:
        ((predecessorUsesStart ? predecessor.x : predecessor.x + predecessor.width) +
          (successorUsesEnd ? successor.x + successor.width : successor.x)) /
        2,
      y: (predecessor.y + predecessor.height / 2 + successor.y + successor.height / 2) / 2,
    };
    const anchor = dependencyAnchors.get(index) ?? fallbackAnchor;
    for (const note of dependency.notes ?? [])
      if (note.text.trim())
        annotations.push({
          text: note.text,
          anchorX: anchor.x,
          anchorY: anchor.y,
          owner: `dependency:${index}`,
        });
  });
  if (annotations.length) {
    const railX = Math.max(...[...geometry.values()].map((item) => item.x + item.width), viewBoxWidth * 0.65) + 32;
    let previousBottom = 12;
    let maxWidth = 0;
    for (const annotation of annotations.sort((a, b) => a.anchorY - b.anchorY)) {
      const lines = annotation.text.split(/\r?\n/);
      const width = Math.max(90, ...lines.map((line) => Math.min(300, line.length * 7 + 18)));
      const height = lines.length * 15 + 12;
      const y = Math.max(annotation.anchorY - height / 2, previousBottom + 8);
      previousBottom = y + height;
      maxWidth = Math.max(maxWidth, width);
      const group = document.createElementNS(SVG_NS, "g");
      group.setAttribute("class", "fallback-note");
      group.setAttribute("data-note-owner", annotation.owner);
      const connector = document.createElementNS(SVG_NS, "path");
      connector.setAttribute("class", "note-connector");
      connector.setAttribute("d", `M ${annotation.anchorX} ${annotation.anchorY} L ${railX - 7} ${y + height / 2}`);
      group.append(connector);
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(railX));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", String(width));
      rect.setAttribute("height", String(height));
      rect.setAttribute("rx", "3");
      group.append(rect);
      const label = document.createElementNS(SVG_NS, "text");
      label.setAttribute("x", String(railX + 9));
      label.setAttribute("y", String(y + 17));
      lines.forEach((line, lineIndex) => {
        const span = document.createElementNS(SVG_NS, "tspan");
        span.setAttribute("x", String(railX + 9));
        span.setAttribute("dy", lineIndex === 0 ? "0" : "15");
        span.textContent = line;
        label.append(span);
      });
      group.append(label);
      root.append(group);
    }
    const parts = root.getAttribute("viewBox")?.split(/\s+/).map(Number);
    if (parts?.length === 4 && parts.every(Number.isFinite)) {
      const width = Math.max(parts[2]!, railX + maxWidth + 12);
      const height = Math.max(parts[3]!, previousBottom + 12);
      const originalWidth = parts[2]!;
      root.setAttribute("viewBox", `${parts[0]} ${parts[1]} ${width} ${height}`);
      root.setAttribute("width", String(width));
      root.setAttribute("height", String(height));
      root.setAttribute("data-timeline-width", String(originalWidth));
    }
  }
  // Tab order follows document order: the footer days come after the task bars (each strip is one tab stop).
  for (const item of bottomDates) if (item.text.hasAttribute("data-timeline-header")) root.append(item.text);
  recordPreviewPhase("overlay-build", constructionStarted);
}
