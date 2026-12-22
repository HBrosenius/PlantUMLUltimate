import type { MermaidSource } from "./detect";
import { writeActivity } from "./flowchart-activity";
import { writeComponent } from "./flowchart-component";
import { parseFlowchart } from "./flowchart-parser";
import { safeText } from "./flowchart-text";
import { Report, type MermaidConversion } from "./types";

/**
 * A flowchart that can be nested becomes an Activity diagram with every node once and every link and link label
 * kept; any other becomes a Component diagram, which keeps the graph as it is.
 */
export function convertFlowchart(source: MermaidSource): MermaidConversion {
  const report = new Report();
  const graph = parseFlowchart(source, report);
  const activity = graph.nodes.size ? writeActivity(graph, report) : { reason: "it has no nodes" };
  let kind: "activity" | "component" = "activity";
  let body: string[];
  if ("lines" in activity) body = activity.lines;
  else {
    kind = "component";
    report.note(`This flowchart became a Component diagram, not an Activity diagram, because ${activity.reason}.`);
    body = writeComponent(graph, report);
  }
  const lines = ["@startuml"];
  if (source.frontMatterTitle) lines.push(`title ${safeText(source.frontMatterTitle)}`);
  lines.push(...body, ...graph.tail, "@enduml");
  return { kind, source: `${lines.join("\n")}\n`, dropped: report.list() };
}
