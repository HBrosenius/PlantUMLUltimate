import { parseState, type StateNodeKind } from "@plantuml-studio/diagram-state";
import { outlineLine, type DiagramOutlineEntry } from "./diagram-outline";

const TYPE_LABELS: Partial<Record<StateNodeKind, string>> = {
  choice: "Choice",
  fork: "Fork",
  join: "Join",
  end: "End",
  history: "History",
  deepHistory: "History",
  entryPoint: "Entry point",
  exitPoint: "Exit point",
  pin: "Pin",
};

/**
 * The outline of a state diagram: states (grouped under the composite they sit in) and transitions. State has no
 * canvas selection yet, so selecting an entry reveals its source line. `[*]` markers are not listed as states.
 */
export function stateOutlineEntries(source: string): DiagramOutlineEntry[] {
  const document = parseState(source);
  const byId = new Map(document.states.map((node) => [node.id, node]));
  const title = (id: string) => {
    const node = byId.get(id);
    if (!node) return id;
    if (node.synthetic) return node.kind === "initial" || node.kind === "final" ? "[*]" : node.name;
    return node.label ?? node.name;
  };
  const ancestors = (parent: string | undefined) => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (let id = parent; id && !seen.has(id); id = byId.get(id)?.parentId) {
      seen.add(id);
      const node = byId.get(id);
      if (!node) break;
      names.unshift(title(id));
    }
    return names;
  };
  const states = document.states
    .filter((node) => !node.synthetic)
    .map((node): DiagramOutlineEntry => {
      const group = ancestors(node.parentId);
      return {
        id: `state:${node.id}`,
        kind: node.composite ? "state-composite" : "state-state",
        typeLabel: node.composite ? "Composite state" : (TYPE_LABELS[node.kind] ?? "State"),
        label: title(node.id),
        line: outlineLine(source, node.sourceRange),
        range: node.sourceRange,
        target: { type: "state-object", id: node.id },
        ...(group.length ? { group: group.join(" / "), depth: group.length } : {}),
      };
    });
  const transitions = document.transitions.map((transition): DiagramOutlineEntry => ({
    id: `state-transition:${transition.id}`,
    kind: "state-transition",
    typeLabel: "Transition",
    label: transition.label || `${title(transition.from)} → ${title(transition.to)}`,
    line: outlineLine(source, transition.sourceRange),
    range: transition.sourceRange,
    target: { type: "state-object", id: transition.id },
    group: `${title(transition.from)} → ${title(transition.to)}`,
  }));
  return [...states, ...transitions];
}
