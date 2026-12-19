/** Day arithmetic for the Gantt converter: whole days since 1970-01-01 (UTC), no time zones, no Date objects kept. */

export const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
const DAY_MS = 86_400_000;

export function dayNumber(year: number, month: number, day: number): number | undefined {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day)
    return undefined;
  return ms / DAY_MS;
}

export function isoDate(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

export function weekdayOf(day: number): number {
  return new Date(day * DAY_MS).getUTCDay();
}

export interface DateFormat {
  parse(value: string): number | undefined;
  /** True when the format has a time of day; the time is ignored. */
  hasTime: boolean;
}

const TOKEN = /YYYY|YY|MM|M|DD|D|HH|H|hh|h|mm|m|ss|s|SSS|A|a|ZZ|Z|X|x|\[[^\]]*\]|[\s\S]/g;

/** Compiles a Mermaid (day.js) `dateFormat`; undefined when it has no year, month and day, or uses epoch/offset tokens. */
export function compileDateFormat(format: string): DateFormat | undefined {
  if (format.length > 60) return undefined;
  const order: Array<"Y" | "M" | "D" | "y"> = [];
  let pattern = "^";
  let hasTime = false;
  for (const token of format.match(TOKEN) ?? []) {
    switch (token) {
      case "YYYY":
        order.push("Y");
        pattern += "(\\d{4})";
        break;
      case "YY":
        order.push("y");
        pattern += "(\\d{2})";
        break;
      case "MM":
      case "DD":
        order.push(token[0] as "M" | "D");
        pattern += "(\\d{2})";
        break;
      case "M":
      case "D":
        order.push(token as "M" | "D");
        pattern += "(\\d{1,2})";
        break;
      case "HH":
      case "H":
      case "hh":
      case "h":
      case "mm":
      case "m":
      case "ss":
      case "s":
        hasTime = true;
        pattern += "\\d{1,2}";
        break;
      case "SSS":
        hasTime = true;
        pattern += "\\d{3}";
        break;
      case "A":
      case "a":
        hasTime = true;
        pattern += "[AaPp][Mm]";
        break;
      case "X":
      case "x":
      case "Z":
      case "ZZ":
        return undefined;
      default:
        pattern += (token.startsWith("[") ? token.slice(1, -1) : token).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  if (!order.some((part) => part === "Y" || part === "y") || !order.includes("M") || !order.includes("D"))
    return undefined;
  const expression = new RegExp(`${pattern}$`);
  return {
    hasTime,
    parse(value) {
      const found = expression.exec(value.trim());
      if (!found) return undefined;
      let year = 0;
      let month = 0;
      let day = 0;
      order.forEach((part, index) => {
        const number = Number(found[index + 1]);
        if (part === "Y") year = number;
        else if (part === "y") year = 2000 + number;
        else if (part === "M") month = number;
        else day = number;
      });
      return dayNumber(year, month, day);
    },
  };
}
