import { compileDateFormat, isoDate, weekdayOf, WEEKDAYS, type DateFormat } from "./gantt-dates";
import type { MermaidSource } from "./detect";
import { plantText, Report, type MermaidConversion } from "./types";

const DURATION = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w|M|y)$/;
const TAGS = new Set(["active", "done", "crit", "milestone"]);
const MAX_TASKS = 2000;

type Start = { kind: "date"; day: number } | { kind: "after"; ids: string[] } | { kind: "bad"; text: string };
type End =
  | { kind: "date"; day: number }
  | { kind: "duration"; value: number; unit: "day" | "week" | "month" }
  | { kind: "until"; id: string };

interface Task {
  line: number;
  text: string;
  section?: string;
  label: string;
  id?: string;
  tags: Set<string>;
  start?: Start;
  end?: End | undefined;
  /** Filled in while scheduling. */
  startDay?: number | undefined;
  endDay?: number | undefined;
}

interface Duration {
  value: number;
  unit: "day" | "week" | "month";
}

export function convertGantt(source: MermaidSource): MermaidConversion {
  const report = new Report();
  let title = source.frontMatterTitle;
  let format: DateFormat | undefined = compileDateFormat("YYYY-MM-DD");
  let formatText = "YYYY-MM-DD";
  let inclusiveEnd = false;
  const closedWeekdays = new Set<number>();
  const closedDates = new Set<number>();
  let weekend: number[] = [6, 0];
  let excludesWeekends = false;
  const pendingExcludes: Array<{ line: number; text: string }> = [];
  const items: Array<{ section: string } | Task> = [];
  let section: string | undefined;
  if (source.frontMatterIgnored.length)
    report.note(`Front matter or directives left out: ${[...new Set(source.frontMatterIgnored)].join(", ")}.`);

  const parseDate = (value: string, line: number, text: string): number | undefined => {
    const day = (format ?? compileDateFormat("YYYY-MM-DD"))?.parse(value);
    if (day === undefined)
      report.dropped(line, text, `has the date "${value}", which does not match the date format ${formatText}`);
    return day;
  };

  const duration = (value: string, line: number): Duration | undefined => {
    const found = DURATION.exec(value);
    if (!found) return undefined;
    const amount = Number(found[1]);
    const unit = found[2]!;
    if (amount === 0) return { value: 1, unit: "day" }; // a milestone's length
    const fractional = !Number.isInteger(amount);
    let days: number;
    switch (unit) {
      case "d":
        days = amount;
        break;
      case "w":
        if (!fractional) return amount < 1 ? undefined : { value: amount, unit: "week" };
        days = amount * 7;
        break;
      case "M":
        if (!fractional) return amount < 1 ? undefined : { value: amount, unit: "month" };
        days = amount * 30;
        break;
      case "y":
        return amount < 1 ? undefined : { value: Math.ceil(amount * 12), unit: "month" };
      case "h":
        days = amount / 24;
        break;
      case "m":
        days = amount / 1440;
        break;
      case "s":
        days = amount / 86400;
        break;
      default:
        days = amount / 86_400_000;
    }
    const whole = Math.max(1, Math.ceil(days - 1e-9));
    if (Math.abs(whole - days) > 1e-9)
      report.grouping("durations in hours, minutes or fractions of a day are rounded up to whole days", line);
    return { value: whole, unit: "day" };
  };

  for (const { number, text: original } of source.lines) {
    const text = original.replace(/;\s*$/, "").trim();
    if (text === "") continue;
    if (text.startsWith("%%{")) {
      report.dropped(number, text, "is a Mermaid directive (configuration) and was left out");
      continue;
    }
    if (text.startsWith("%%")) continue;
    let match: RegExpExecArray | null;
    if ((match = /^title\s*:?\s+(.+)$/i.exec(text))) {
      title = match[1]!.trim();
      continue;
    }
    if ((match = /^dateFormat\s+(.+)$/i.exec(text))) {
      formatText = match[1]!.trim();
      format = compileDateFormat(formatText);
      if (!format)
        report.dropped(
          number,
          text,
          "is a date format that is not supported; explicit dates in the chart could not be read",
        );
      else if (format.hasTime)
        report.dropped(number, text, "has a time of day; the time is ignored and only the date is used");
      continue;
    }
    if (/^inclusiveEndDates\b/i.test(text)) {
      inclusiveEnd = true;
      continue;
    }
    if ((match = /^weekend\s+(friday|saturday)$/i.exec(text))) {
      weekend = match[1]!.toLowerCase() === "friday" ? [5, 6] : [6, 0];
      continue;
    }
    if ((match = /^excludes\s+(.+)$/i.exec(text))) {
      for (const part of match[1]!.split(/[\s,]+/).filter(Boolean)) {
        const lower = part.toLowerCase();
        if (lower === "weekends" || lower === "weekend") excludesWeekends = true;
        else if ((WEEKDAYS as readonly string[]).includes(lower))
          closedWeekdays.add(WEEKDAYS.indexOf(lower as (typeof WEEKDAYS)[number]));
        else pendingExcludes.push({ line: number, text: part });
      }
      continue;
    }
    if (/^(?:axisFormat|tickInterval|todayMarker|topAxis|displayMode|weekday|includes)\b/i.test(text)) {
      report.dropped(number, text, "is a display setting that PlantUML Gantt does not have");
      continue;
    }
    if (/^(?:accTitle|accDescr)\b/i.test(text)) {
      report.dropped(number, text, "is an accessibility description, which PlantUML has no equivalent for");
      continue;
    }
    if (/^click\b/i.test(text)) {
      report.dropped(number, text, "is a link or callback, which PlantUML Gantt does not have");
      continue;
    }
    if ((match = /^section\s+(.+)$/i.exec(text))) {
      section = match[1]!.trim();
      items.push({ section });
      continue;
    }
    const colon = text.indexOf(":");
    if (colon < 0) {
      report.dropped(number, text, "was not recognised and was left out");
      continue;
    }
    if (items.length > MAX_TASKS) {
      report.dropped(number, text, "is past the 2000th line of the chart and was left out");
      continue;
    }
    const task = parseTask(text, colon, number);
    if (task) items.push({ ...task, ...(section ? { section } : {}) });
  }

  function parseTask(text: string, colon: number, number: number): Task | undefined {
    const rawLabel = text.slice(0, colon).trim();
    const data = text
      .slice(colon + 1)
      .split(",")
      .map((part) => part.trim());
    const tags = new Set<string>();
    while (data.length && TAGS.has(data[0]!.toLowerCase())) tags.add(data.shift()!.toLowerCase());
    if (data.some((part) => part === "") || data.length === 0 || data.length > 3) {
      report.dropped(
        number,
        text,
        "does not have the Mermaid task form (title : tags, id, start, end) and was left out",
      );
      return undefined;
    }
    const task: Task = { line: number, text, label: rawLabel, tags };
    const startOf = (value: string): Start => {
      const after = /^after\s+(.+)$/i.exec(value);
      if (after) return { kind: "after", ids: after[1]!.split(/\s+/) };
      const day = parseDate(value, number, text);
      return day === undefined ? { kind: "bad", text: value } : { kind: "date", day };
    };
    const endOf = (value: string): End | undefined => {
      const until = /^until\s+(\S+)$/i.exec(value);
      if (until) return { kind: "until", id: until[1]! };
      const span = duration(value, number);
      if (span) return { kind: "duration", ...span };
      const day = (format ?? compileDateFormat("YYYY-MM-DD"))?.parse(value);
      if (day !== undefined) return { kind: "date", day };
      report.dropped(
        number,
        text,
        `has "${value}", which is neither a duration nor a date in the format ${formatText}`,
      );
      return undefined;
    };
    if (data.length === 1) task.end = endOf(data[0]!);
    else if (data.length === 2) {
      task.start = startOf(data[0]!);
      task.end = endOf(data[1]!);
    } else {
      task.id = data[0]!;
      task.start = startOf(data[1]!);
      task.end = endOf(data[2]!);
    }
    if (task.start?.kind === "bad") delete task.start;
    return task;
  }

  const tasks = items.filter((item): item is Task => "label" in item);
  const ids = new Map<string, Task>();
  const labels = new Set<string>();
  tasks.forEach((task, index) => {
    let label = task.label.replace(/\[/g, "(").replace(/]/g, ")").replace(/\s+/g, " ").trim() || `Task ${index + 1}`;
    if (label !== task.label.trim())
      report.dropped(task.line, task.text, `has brackets or an empty title; the task is named "${label}"`);
    const base = label;
    for (let n = 2; labels.has(label.toLowerCase()); n++) label = `${base} (${n})`;
    if (label !== base)
      report.note(`Line ${task.line}: the title "${base}" is used more than once; this task is named "${label}".`);
    labels.add(label.toLowerCase());
    task.label = label;
    if (task.id) {
      if (ids.has(task.id))
        report.dropped(task.line, task.text, `reuses the id "${task.id}"; "after ${task.id}" refers to the first task`);
      else ids.set(task.id, task);
    }
  });

  // Excluded days
  const closed = new Set<number>(closedWeekdays);
  if (excludesWeekends) weekend.forEach((day) => closed.add(day));
  for (const { line, text } of pendingExcludes) {
    const day =
      (format ?? compileDateFormat("YYYY-MM-DD"))?.parse(text) ?? compileDateFormat("YYYY-MM-DD")!.parse(text);
    if (day === undefined)
      report.dropped(line, `excludes ${text}`, "is not a weekday name, weekends or a date, and was left out");
    else closedDates.add(day);
  }
  const isClosed = (day: number) => closed.has(weekdayOf(day)) || closedDates.has(day);
  const workingDaysBetween = (from: number, to: number): number => {
    let count = 0;
    for (let day = from; day < to && day - from < 40_000; day++) if (!isClosed(day)) count++;
    return count;
  };
  const advance = (from: number, days: number): number => {
    let day = from;
    let left = days;
    for (let guard = 0; left > 0 && guard < 40_000; guard++) {
      if (!isClosed(day)) left--;
      day++;
    }
    return day;
  };

  // Schedule estimate: used only to pick the latest of several dependencies and to turn an end date into a length.
  let previous: Task | undefined;
  const resolved = new Map<Task, { after?: Task; sequential: boolean }>();
  for (const task of tasks) {
    let after: Task | undefined;
    let sequential = false;
    if (task.start?.kind === "after") {
      const found = task.start.ids.map((id) => ids.get(id)).filter((item): item is Task => Boolean(item));
      const missing = task.start.ids.filter((id) => !ids.has(id));
      if (missing.length)
        report.dropped(
          task.line,
          task.text,
          `refers to ${missing.length === 1 ? "an id" : "ids"} that no task has (${missing.join(", ")})`,
        );
      if (found.length > 1) {
        report.grouping(
          "a task that starts after several tasks starts after the one that ends last, judged from the dates the chart gives",
          task.line,
        );
        after = found.reduce((latest, item) =>
          (item.endDay ?? -Infinity) > (latest.endDay ?? -Infinity) ? item : latest,
        );
      } else after = found[0];
      if (!after) sequential = true;
    } else if (!task.start) sequential = true;
    if (sequential) after = previous;
    resolved.set(task, { ...(after ? { after } : {}), sequential });
    if (task.start?.kind === "date") task.startDay = task.start.day;
    else if (after?.endDay !== undefined) task.startDay = after.endDay;
    const end = task.end;
    if (task.tags.has("milestone")) task.endDay = task.startDay;
    else if (end?.kind === "date") task.endDay = end.day + (inclusiveEnd ? 1 : 0);
    else if (end?.kind === "duration" && task.startDay !== undefined)
      task.endDay = advance(
        task.startDay,
        end.unit === "day" ? end.value : end.unit === "week" ? end.value * 7 : end.value * 30,
      );
    else if (!end && task.startDay !== undefined) task.endDay = advance(task.startDay, 1);
    if (end?.kind === "until")
      report.dropped(
        task.line,
        task.text,
        `ends "until ${end.id}", which PlantUML Gantt cannot express; the task lasts 1 day`,
      );
    previous = task;
  }

  const out: string[] = [];
  const firstDate = tasks.find((task) => task.start?.kind === "date");
  const firstTask = tasks[0];
  if (firstTask && firstTask.start?.kind !== "date" && firstDate?.startDay !== undefined) {
    const earliest = Math.min(...tasks.filter((task) => task.start?.kind === "date").map((task) => task.startDay!));
    out.push(`Project starts ${isoDate(earliest)}`);
    report.note("The first task has no start date, so the project start was set to the earliest date in the chart.");
  } else if (firstTask && firstTask.start?.kind !== "date")
    report.note("The chart gives no start date for its first task; set a project start in the Gantt editor.");
  if (closed.size) for (const day of [...closed].sort((a, b) => a - b)) out.push(`${WEEKDAYS[day]} are closed`);
  for (const day of [...closedDates].sort((a, b) => a - b)) out.push(`${isoDate(day)} are closed`);

  const lengthOf = (task: Task): string => {
    const end = task.end;
    if (end?.kind === "duration") return `${end.value} ${end.unit}${end.value === 1 ? "" : "s"}`;
    if (end?.kind === "date" && task.startDay !== undefined) {
      const stop = end.day + (inclusiveEnd ? 1 : 0);
      const length = workingDaysBetween(task.startDay, stop);
      if (stop <= task.startDay || length < 1) {
        report.dropped(task.line, task.text, "ends on or before its start; the task lasts 1 day");
        return "1 day";
      }
      return `${length} day${length === 1 ? "" : "s"}`;
    }
    return "1 day";
  };

  let lastSection: string | undefined;
  for (const item of items) {
    if (!("label" in item)) {
      if (item.section !== lastSection) out.push(`-- ${plantText(item.section)} --`);
      lastSection = item.section;
      continue;
    }
    const task = item;
    const link = resolved.get(task)!;
    const label = `[${task.label}]`;
    const reference = link.after ? `[${link.after.label}]` : undefined;
    if (task.tags.has("milestone")) {
      if (task.start?.kind === "date") out.push(`${label} happens ${isoDate(task.start.day)}`);
      else if (reference) out.push(`${label} happens at ${reference}'s end`);
      else
        report.dropped(
          task.line,
          task.text,
          "is a milestone with no date and no earlier task to follow, and was left out",
        );
      continue;
    }
    if (task.start?.kind === "date") out.push(`${label} starts ${isoDate(task.start.day)}`);
    else if (reference) out.push(`${label} starts at ${reference}'s end`);
    const end = task.end;
    if (end?.kind === "date" && task.startDay === undefined && task.start?.kind !== "date")
      out.push(`${label} ends ${isoDate(end.day - (inclusiveEnd ? 0 : 1))}`);
    else out.push(`${label} lasts ${lengthOf(task)}`);
    if (task.tags.has("done")) out.push(`${label} is 100% completed`);
    if (task.tags.has("crit")) out.push(`${label} is colored in Red`);
    else if (task.tags.has("active")) {
      out.push(`${label} is colored in LightBlue`);
      report.grouping('"active" tasks are drawn light blue; PlantUML Gantt has no active state', task.line);
    }
  }
  const lines = ["@startgantt"];
  if (title) lines.push(`title ${plantText(title)}`);
  lines.push(...out, "@endgantt");
  return { kind: "gantt", source: `${lines.join("\n")}\n`, dropped: report.list() };
}
