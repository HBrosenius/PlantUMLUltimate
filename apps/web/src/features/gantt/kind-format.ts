import type { KindFormatHooks } from "../../kind-analysis-types";

// Compose task clauses so combined scheduling, assignments, colours and progress
// use the same conservative grammar instead of separate whole-line exceptions.
const ganttDate = String.raw`\d{4}[-/]\d{2}[-/]\d{2}`;
const ganttReference = String.raw`\[[^\]]+\][’']s\s+(?:start|end)`;
const ganttDateExpression = String.raw`(?:${ganttDate}|at\s+${ganttReference}|(?:\d+\s+(?:days?|weeks?)\s+)?(?:after|before)\s+${ganttReference})`;
const ganttTaskClause = String.raw`(?:(?:starts|ends)\s+${ganttDateExpression}|lasts\s+\d+\s+(?:days?|weeks?)|is\s+(?:colou?red\s+in\s+\S+|\d+%\s+completed))`;
const ganttTaskStatement = new RegExp(
  String.raw`^\[[^\]]+\](?:\s+on(?:\s+\{[^{}]+\})+)?\s+(?:happens\s+${ganttDateExpression}|${ganttTaskClause}(?:\s+and\s+${ganttTaskClause})*)$`,
  "i",
);

/** The kind's own line rules for the source formatter. Loaded with the Format source dialog, not with the main chunk. */
export const ganttFormat: KindFormatHooks = {
  statement(text) {
    // Known single-line Gantt statements; only their leading whitespace changes.
    return ganttTaskStatement.test(text) ||
      /^(?:Project starts\s+\d{4}-\d{2}-\d{2}|(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+are\s+(?:closed|open)|today is colored in\s+#[\da-f]{3,8}|printscale\s+(?:daily|weekly|monthly|quarterly|yearly))$/i.test(
        text,
      ) ||
      /^--\s*(.*?)\s*--$/.test(text) ||
      /^\d{4}[-/]\d{2}[-/]\d{2}(?:\s+to\s+\d{4}[-/]\d{2}[-/]\d{2})?\s+(?:is|are)\s+colou?red\s+in\s+\S+$/i.test(text)
      ? "indent"
      : undefined;
  },
  tidy: (line) => line.replace(/^(\[[^\]]+\])[ \t]+(?=(?:starts|ends|lasts|on|is|happens)\b)/i, "$1 "),
};
