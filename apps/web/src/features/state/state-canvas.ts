import type { StateDocument, StateNode, StateTransition } from "@plantuml-studio/diagram-state";
import { stateRenderedShapes, type StateRenderedTarget } from "../../state-rendered-ids";
import {
  stateDisplayName,
  stateEditBlocker,
  stateKey,
  stateNoteKey,
  stateNoun,
  stateTransitionBlocker,
  stateTransitionKey,
  type StateSelection,
} from "./state-forms";

/**
 * What the canvas knows about each drawn shape, worked out once per render (not on every click): which source
 * item it is, and whether forms may change it. The engine's own markup names states by alias and links and
 * notes by source line (see docs/state-svg-ids-spike.md); this maps those onto what `parseState` read.
 */
export interface StateCanvasShape {
  /** The drawn group, or the first bare `rect`, `circle` or `text` of a shape the engine drew without one. */
  element: Element;
  kind: "state" | "composite" | "pseudo" | "transition" | "note";
  /** `data-state-object-id`: `state:ID`, `transition:ID`, `note:ID`, or `shape:N` for one the source doesn't match. */
  key: string;
  selection: StateSelection;
  /** False for shapes the forms can't write back (markers, history, anything inside an include or procedure). */
  editable: boolean;
  /** The label an assistive technology reads. */
  title: string;
  /** Why the shape can't be changed on the canvas; set exactly when `editable` is false. */
  reason?: string;
}

export interface StateCanvas {
  shapes: StateCanvasShape[];
  byKey: Map<string, StateCanvasShape>;
  /** False when the drawn links and the source's transitions can't be paired one to one. */
  transitionsMatch: boolean;
  /** True when some bare state was matched by its drawn text alone and another has the same text. */
  ambiguous: boolean;
}

const NO_HANDLE =
  "This shape is drawn without a handle that points back to the source. Select it in the outline, or change the source.";

/** Offsets of each line start, for turning a source offset into a line number. */
function lineStarts(source: string): number[] {
  const starts = [0];
  for (let at = source.indexOf("\n"); at >= 0; at = source.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

function lineOf(starts: number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The ids of the composites a state is inside, outermost first. */
function ancestorIds(byId: Map<string, StateNode>, node: StateNode): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  for (let id = node.parentId; id && !seen.has(id); id = byId.get(id)?.parentId) {
    seen.add(id);
    chain.unshift(id);
  }
  return chain;
}

const samePath = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function buildStateCanvas(root: ParentNode, document: StateDocument, source: string): StateCanvas {
  const drawn = stateRenderedShapes(root);
  const starts = lineStarts(source);
  // `data-source-line` counts from the `@startuml` line, which is 0.
  let startLine = 0;
  for (let index = 0; index < starts.length; index += 1) {
    if (/^\s*@startuml\b/i.test(source.slice(starts[index], starts[index + 1] ?? source.length))) {
      startLine = index;
      break;
    }
  }
  const drawnLine = (offset: number) => lineOf(starts, offset) - startLine;

  const states = document.states.filter((item) => !item.synthetic);
  const byId = new Map(document.states.map((item) => [item.id, item]));
  const statesByLine = new Map<number, StateNode[]>();
  for (const item of states) {
    const line = drawnLine(item.sourceRange.from);
    statesByLine.set(line, [...(statesByLine.get(line) ?? []), item]);
  }
  const transitionsByLine = new Map<number, StateTransition[]>();
  for (const item of document.transitions) {
    const line = drawnLine(item.sourceRange.from);
    transitionsByLine.set(line, [...(transitionsByLine.get(line) ?? []), item]);
  }
  const drawnLinks = drawn.filter((item) => item.target.kind === "transition");
  const transitionsMatch = drawnLinks.length === document.transitions.length;
  const bareSeen = new Map<string, number>();
  let ambiguous = false;
  const shapes: StateCanvasShape[] = [];
  const linkLines = new Map<number, number>();

  const unmanaged = (
    element: Element,
    kind: StateCanvasShape["kind"],
    title: string,
    reason: string,
  ): StateCanvasShape => {
    const key = `shape:${shapes.length}`;
    return {
      element,
      kind,
      key,
      selection: { kind: "unmanaged", key, label: title, reason },
      editable: false,
      title,
      reason,
    };
  };
  const stateShape = (element: Element, kind: "state" | "composite" | "pseudo", node: StateNode): StateCanvasShape => {
    const blocker = stateEditBlocker(document, node);
    return {
      element,
      kind,
      key: stateKey(node.id),
      selection: { kind: "state", id: node.id },
      editable: !blocker,
      title: `${stateNoun(node)} ${stateDisplayName(node)}`,
      ...(blocker ? { reason: blocker } : {}),
    };
  };

  for (const { element, target } of drawn) {
    if (target.kind === "title") continue;
    if (target.kind === "note") {
      const line = target.sourceLine;
      const note =
        line === undefined
          ? undefined
          : document.notes.find((item) => {
              const at = drawnLine(item.sourceRange.from);
              return at === line || (item.block && at + 1 === line);
            });
      if (note) {
        shapes.push({
          element,
          kind: "note",
          key: stateNoteKey(note.id),
          selection: { kind: "note", id: note.id },
          editable: true,
          title: `note on ${stateDisplayName(byId.get(note.targetId), note.targetId)}`,
        });
      } else shapes.push(unmanaged(element, "note", "note", "This note is not attached to a state in plain source."));
      continue;
    }
    if (target.kind === "transition") {
      shapes.push(transitionShape(element, target));
      continue;
    }
    if (target.kind === "pseudo") {
      shapes.push(pseudoShape(element, target));
      continue;
    }
    shapes.push(stateOrCompositeShape(element, target));
  }

  function nodeFor(target: Extract<StateRenderedTarget, { kind: "state" | "composite" | "pseudo" }>) {
    // A name is global, and the path the engine drew must be the composites the parser put it in. A name with an
    // accent or a CJK letter is mangled in the picture, so it falls back to the line it was declared on.
    const named = byId.get(target.name);
    if (named && !named.synthetic && samePath(ancestorIds(byId, named), target.path)) return named;
    const line = target.sourceLine;
    const onLine = line === undefined ? [] : (statesByLine.get(line) ?? []);
    return onLine.length === 1 ? onLine[0] : undefined;
  }

  function stateOrCompositeShape(
    element: Element,
    target: Extract<StateRenderedTarget, { kind: "state" | "composite" }>,
  ): StateCanvasShape {
    if (target.bare) {
      // `hide empty description` removes the group: match by the drawn text, then by order among equal texts.
      const same = states.filter(
        (item) =>
          !item.composite &&
          item.kind === "state" &&
          item.descriptions.length === 0 &&
          stateDisplayName(item) === target.name,
      );
      const seen = bareSeen.get(target.name) ?? 0;
      bareSeen.set(target.name, seen + 1);
      if (same.length > 1) ambiguous = true;
      const node = same[seen];
      return node ? stateShape(element, "state", node) : unmanaged(element, "state", `state ${target.name}`, NO_HANDLE);
    }
    const node = nodeFor(target);
    return node
      ? stateShape(element, node.composite ? "composite" : "state", node)
      : unmanaged(
          element,
          target.kind,
          `${target.kind === "composite" ? "composite state" : "state"} ${target.name}`,
          "The source doesn't declare this state in plain text, so it can't be edited in forms.",
        );
  }

  function pseudoShape(element: Element, target: Extract<StateRenderedTarget, { kind: "pseudo" }>): StateCanvasShape {
    if (target.synthetic) {
      const scope = target.path.at(-1) ?? "top";
      const region = target.region > 0 ? `${target.region}:` : "";
      const node = byId.get(`${scope}:${region}${target.pseudo === "final" ? "end" : "start"}`);
      return node
        ? stateShape(element, "pseudo", node)
        : unmanaged(element, "pseudo", target.pseudo === "final" ? "final state" : "initial state", NO_HANDLE);
    }
    if (!target.bare && (target.pseudo === "choice" || target.pseudo === "final")) {
      const node = nodeFor(target);
      if (node) return stateShape(element, "pseudo", node);
    }
    const noun =
      target.pseudo === "bar"
        ? "fork or join"
        : target.pseudo === "history" || target.pseudo === "deepHistory"
          ? "history state"
          : target.pseudo === "entryExit"
            ? "entry or exit point"
            : target.pseudo === "pin"
              ? "pin"
              : target.pseudo;
    return unmanaged(element, "pseudo", noun, NO_HANDLE);
  }

  function transitionShape(
    element: Element,
    target: Extract<StateRenderedTarget, { kind: "transition" }>,
  ): StateCanvasShape {
    const label = `transition from ${target.from ?? "a shape"} to ${target.to ?? "a shape"}`;
    if (!transitionsMatch)
      return unmanaged(
        element,
        "transition",
        label,
        "This diagram draws transitions that the source doesn't write as plain lines (an include or a procedure), so none can be edited in forms.",
      );
    let transition: StateTransition | undefined;
    const line = target.sourceLine;
    if (line !== undefined) {
      const rank = linkLines.get(line) ?? 0;
      linkLines.set(line, rank + 1);
      transition = transitionsByLine.get(line)?.[rank];
    } else transition = document.transitions[target.index];
    if (!transition)
      return unmanaged(element, "transition", label, "The source doesn't write this transition as a plain line.");
    const names = (id: string) => stateDisplayName(byId.get(id), id);
    const blocker = stateTransitionBlocker(document, transition);
    return {
      element,
      kind: "transition",
      key: stateTransitionKey(transition.id),
      selection: { kind: "transition", id: transition.id },
      editable: !blocker,
      title: `transition from ${names(transition.from)} to ${names(transition.to)}`,
      ...(blocker ? { reason: blocker } : {}),
    };
  }

  return { shapes, byKey: new Map(shapes.map((shape) => [shape.key, shape])), transitionsMatch, ambiguous };
}

// -- Connecting ---------------------------------------------------------------------------------------

/** One end of a transition drawn by hand: a state id, or `[*]` for the initial or final marker of a scope. */
export interface StateConnectEnd {
  id: string;
  node: StateNode;
}

/**
 * What a shape can be as one end of a new or reconnected transition. A state the forms can write is either end;
 * the initial marker is only a source and the final marker only a target; everything else (a fork or join bar,
 * history, an entry point, a pin, a shape the source doesn't declare) is not an end at all.
 */
export function stateConnectEnd(
  document: StateDocument,
  shape: StateCanvasShape | undefined,
  role: "from" | "to",
): StateConnectEnd | undefined {
  if (!shape || shape.selection.kind !== "state") return undefined;
  const id = shape.selection.id;
  const node = document.states.find((item) => item.id === id);
  if (!node) return undefined;
  if (node.synthetic) return node.kind === (role === "from" ? "initial" : "final") ? { id: "[*]", node } : undefined;
  return shape.editable ? { id: node.id, node } : undefined;
}

/** What to tell the user when a shape was dropped on as an end of a transition and can't be one. */
export function stateEndRefusal(document: StateDocument, shape: StateCanvasShape, role: "from" | "to"): string {
  if (shape.selection.kind === "unmanaged") return shape.reason ?? shape.selection.reason;
  const selection = shape.selection;
  const node = selection.kind === "state" ? document.states.find((item) => item.id === selection.id) : undefined;
  if (node?.synthetic && (node.kind === "initial" || node.kind === "final"))
    return role === "to"
      ? "Nothing leads to the initial [*]. Drop on a state or on the final [*]."
      : "Nothing leaves the final [*]. Drop on a state or on the initial [*].";
  if (shape.kind === "transition" || shape.kind === "note") return `A transition can't end at ${shape.title}.`;
  return shape.reason ?? `A transition can't end at ${shape.title}.`;
}

/**
 * Why a transition can't be written between these ends, or undefined when it can. A `[*]` marker belongs to one
 * scope, and the line is written in the scope of the state at its other end, so the two have to agree. `scope`
 * names the composite the line already sits in (reconnecting); it is the other end's own scope otherwise.
 */
export function stateConnectRefusal(
  from: StateConnectEnd,
  to: StateConnectEnd,
  scope?: { parentId: string | undefined },
): string | undefined {
  if (from.node.synthetic && to.node.synthetic) return "[*] cannot be on both sides of a transition.";
  const marker = from.node.synthetic ? from.node : to.node.synthetic ? to.node : undefined;
  if (!marker) return undefined;
  const other = marker === from.node ? to.node : from.node;
  const parentId = scope ? scope.parentId : other.parentId;
  const sameRegion = scope ? true : (marker.regionIndex ?? 0) === (other.regionIndex ?? 0);
  if (marker.parentId === parentId && sameRegion) return undefined;
  return `This [*] belongs to ${marker.parentId ?? "the top level"}${sameRegion ? "" : " (another region)"}, so it can only be joined to a state in the same place.`;
}
