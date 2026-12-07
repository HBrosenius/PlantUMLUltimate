import { usesClassModel } from "@plantuml-studio/review-core";
import {
  collectC4SymbolOccurrences,
  parseC4,
  removeC4Element,
  removeC4Relationship,
  updateC4Argument,
  type C4Document,
  type C4Element,
  type C4Relationship,
} from "@plantuml-studio/diagram-c4";
import {
  parseClassDiagram,
  collectClassSymbolOccurrences,
  updateClassRelationship,
} from "@plantuml-studio/diagram-class";
import {
  parseUseCase,
  collectUseCaseSymbolOccurrences,
  updateUseCaseRelationship,
  updateUseCaseElement,
  insertUseCaseElement,
} from "@plantuml-studio/diagram-usecase";
import { parseActivity, updateActivityAction, updateActivityArrow } from "@plantuml-studio/diagram-activity";
import {
  parseWbs,
  collectWbsSymbolOccurrences,
  updateWbsNode,
  updateWbsRelationshipColor,
} from "@plantuml-studio/diagram-wbs";
import {
  deleteMindmapNode,
  isMirroredDirection,
  mindmapSideBlocker,
  parseMindmap,
  setMindmapNodeBoxless,
  setMindmapNodeSide,
  updateMindmapNode,
  mindmapEditBlocker,
  MINDMAP_MARKDOWN_UNAVAILABLE,
  type MindmapNode,
} from "@plantuml-studio/diagram-mindmap";
import {
  parseSequence,
  sequenceParticipantOccurrences,
  updateSequenceMessage,
} from "@plantuml-studio/diagram-sequence";
import {
  collectStateSymbolOccurrences,
  deleteNote,
  deleteState,
  deleteTransition,
  parseState,
  updateTransition,
  type StateDocument,
} from "@plantuml-studio/diagram-state";
import {
  stateDisplayName,
  stateEditBlocker,
  stateNoteBlocker,
  stateTransitionBlocker,
} from "./features/state/state-forms";
import type { DiagramKind } from "./model";

/** Gantt has its own task selection and no bulk operations here. */
export type BulkDiagramKind = Exclude<DiagramKind, "gantt">;
type Range = { from: number; to: number };
export interface DiagramBulkItem {
  key: string;
  id: string;
  attribute: string;
  label: string;
  range: Range;
  copyRange: Range;
  color: boolean;
  stereotype: boolean;
  /** Mindmap nodes only: the node can be drawn without a box, and deleted with its subtree. */
  boxless?: boolean;
  deletable?: boolean;
  /** C4 only: the element, boundary or relationship has a `$tags` argument that can be edited. */
  tags?: boolean;
  /** Mindmap nodes only: a direct child of a root in a document where branches have a side. */
  side?: boolean;
  changeColor?: (color: string) => string;
}
const key = (attribute: string, id: string) => `${attribute}:${id}`;
const endLine = (source: string, range: Range): Range => ({
  ...range,
  to: range.to + (source[range.to] === "\n" ? 1 : 0),
});

/** Catalog of semantic hit targets; ranges come from the same parsers as the editors. */
export function diagramBulkItems(kind: BulkDiagramKind, source: string): DiagramBulkItem[] {
  const items: DiagramBulkItem[] = [];
  const add = (
    attribute: string,
    item: { id: string; sourceRange: Range; label?: string; text?: string },
    color = true,
    stereotype = false,
    copyRange = item.sourceRange,
    changeColor?: (color: string) => string,
    range = item.sourceRange,
  ) => {
    items.push({
      key: key(attribute, item.id),
      id: item.id,
      attribute,
      label: item.label ?? item.text ?? item.id,
      range,
      copyRange,
      color,
      stereotype,
      ...(changeColor ? { changeColor } : {}),
    });
  };
  switch (kind) {
    case "class":
    case "component": {
      const doc = parseClassDiagram(source);
      doc.entities.forEach((item) =>
        add("data-class-object-id", item, true, true, item.sourceRange, undefined, item.openRange),
      );
      doc.packages.forEach((item) =>
        add("data-class-object-id", item, true, false, item.sourceRange, undefined, item.openRange),
      );
      doc.relationships.forEach((item) =>
        add("data-class-object-id", item, true, false, item.sourceRange, (color) =>
          updateClassRelationship(source, doc, item, { ...item, color }),
        ),
      );
      doc.notes.forEach((item) => add("data-class-object-id", item));
      break;
    }
    case "usecase": {
      const doc = parseUseCase(source);
      doc.elements.forEach((item) => add("data-usecase-object-id", item, true, true));
      doc.packages.forEach((item) =>
        add("data-usecase-object-id", item, true, true, item.sourceRange, undefined, item.openRange),
      );
      doc.relationships.forEach((item) =>
        add("data-usecase-object-id", item, true, false, item.sourceRange, (color) =>
          updateUseCaseRelationship(source, doc, item, { ...item, color }),
        ),
      );
      doc.notes.forEach((item) => add("data-usecase-object-id", item));
      break;
    }
    case "sequence": {
      const doc = parseSequence(source);
      doc.participants.forEach((item) => add("data-sequence-participant-id", item, true, true));
      doc.messages.forEach((item) =>
        add("data-sequence-message-id", item, true, false, item.sourceRange, (color) => {
          let styled = false;
          const arrow = item.arrow.replace(/\[([^\]]*)\]/g, (_match, values: string) => {
            const modifiers = values.split(",").filter((value) => !value.trim().startsWith("#"));
            if (color && !styled) modifiers.push(color);
            styled = true;
            return modifiers.length ? `[${modifiers.join(",")}]` : "";
          });
          const at = arrow.indexOf("-");
          return updateSequenceMessage(source, item, {
            ...item,
            arrow: color && !styled && at >= 0 ? `${arrow.slice(0, at + 1)}[${color}]${arrow.slice(at + 1)}` : arrow,
          });
        }),
      );
      [
        ...doc.fragments,
        ...doc.notes,
        ...doc.activations,
        ...doc.timelineItems,
        ...doc.references,
        ...doc.boxes,
        ...doc.autonumbers,
        ...doc.creations,
        ...doc.durations,
      ].forEach((item) => add("data-sequence-structure-id", item, "color" in item || "text" in item, false));
      break;
    }
    case "activity": {
      const doc = parseActivity(source);
      doc.nodes.forEach((item) =>
        add(
          "data-activity-object-id",
          item,
          item.kind === "action",
          item.kind === "action",
          item.sourceRange,
          (color) => updateActivityAction(source, item, { ...item, color }),
        ),
      );
      doc.partitions.forEach((item) =>
        add("data-activity-object-id", item, true, false, item.sourceRange, undefined, item.openRange),
      );
      doc.notes.forEach((item) => add("data-activity-object-id", item));
      doc.arrows.forEach((item) =>
        add("data-activity-object-id", item, true, false, item.sourceRange, (color) =>
          updateActivityArrow(source, item, { ...item, color }),
        ),
      );
      const ends: Record<string, string> = {
        if: "endif",
        switch: "endswitch",
        fork: "end-fork",
        split: "end-split",
        repeat: "repeat-while",
        while: "endwhile",
      };
      doc.controls.forEach((item, index) => {
        let depth = 0;
        let range = item.sourceRange;
        if (ends[item.kind]) {
          for (const next of doc.controls.slice(index + 1)) {
            if (next.kind === item.kind) depth++;
            if (next.kind === ends[item.kind]) {
              if (depth) depth--;
              else {
                range = { from: range.from, to: next.sourceRange.to };
                break;
              }
            }
          }
        }
        add("data-activity-object-id", item, false, false, range);
      });
      for (const control of doc.controls) {
        if (ends[control.kind]) continue;
        const item = items.find((item) => item.id === control.id)!;
        const enclosing = items
          .filter(
            (candidate) =>
              candidate.copyRange.from <= item.range.from &&
              candidate.copyRange.to >= item.range.to &&
              candidate.copyRange.to > candidate.range.to,
          )
          .sort((a, b) => a.copyRange.to - a.copyRange.from - (b.copyRange.to - b.copyRange.from))[0];
        if (enclosing) item.copyRange = enclosing.copyRange;
      }
      break;
    }
    case "mindmap": {
      const doc = parseMindmap(source);
      const sidesApply = !isMirroredDirection(doc);
      for (const node of doc.nodes) {
        // A node written in Markdown form can only be edited as text.
        const editable = !mindmapEditBlocker(doc, node);
        add("data-mindmap-node-id", node, !node.markdown, !node.markdown, node.subtreeRange);
        const item = items[items.length - 1]!;
        item.boxless = !node.markdown;
        item.deletable = editable;
        item.side = sidesApply && !mindmapSideBlocker(source, doc, node);
      }
      break;
    }
    case "c4": {
      items.push(...c4BulkItems(source));
      break;
    }
    case "state": {
      items.push(...stateBulkEntries(source).map((entry) => entry.item));
      break;
    }
    case "wbs": {
      const doc = parseWbs(source);
      doc.nodes.forEach((item) =>
        add("data-wbs-node-id", item, true, true, item.subtreeRange, (color) =>
          updateWbsNode(source, item, {
            label: item.label,
            color,
            ...(item.textColor ? { textColor: item.textColor } : {}),
            ...(item.stereotype ? { stereotype: item.stereotype } : {}),
            ...(item.link ? { link: item.link } : {}),
            ...(item.icon ? { icon: item.icon } : {}),
          }),
        ),
      );
      doc.relationships.forEach((item) =>
        add("data-wbs-relationship-id", item, true, false, item.sourceRange, (color) =>
          updateWbsRelationshipColor(source, item, color),
        ),
      );
      break;
    }
  }
  return items;
}

const C4_ATTRIBUTE = "data-c4-object-id";
const C4_SCOPE_TEXT = { if: "an !if block", procedure: "a !procedure", function: "a !function", loop: "a loop" };

/** Why a C4 call can't be copied, changed or deleted here: the same reasons the single-item edits give. */
function c4Blocker(site: C4Element | C4Relationship): string | undefined {
  if (site.scope)
    return `Line ${site.line} is inside ${C4_SCOPE_TEXT[site.scope]}, so it can't be edited here. Change the source instead.`;
  if (site.macro === "RelIndex")
    return "Numbered relationships (RelIndex) can't be edited here. Change the source instead.";
  return undefined;
}

/** Elements and boundaries by alias, then relationships as `rel:N`: the keys the canvas gives its shapes. */
function c4BulkItems(source: string, doc: C4Document = parseC4(source)): DiagramBulkItem[] {
  const counts = new Map<string, number>();
  for (const element of doc.elements) counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
  const items: DiagramBulkItem[] = [];
  for (const element of doc.elements) {
    // An alias declared twice can't be told apart, so it is not selectable.
    if (counts.get(element.id) !== 1) continue;
    const editable = !c4Blocker(element);
    items.push({
      key: key(C4_ATTRIBUTE, element.id),
      id: element.id,
      attribute: C4_ATTRIBUTE,
      label: element.label || element.id,
      range: element.range,
      copyRange: element.closeRange ? { from: element.range.from, to: element.closeRange.to } : element.range,
      color: false,
      stereotype: false,
      tags: editable,
      deletable: editable,
    });
  }
  for (const relationship of doc.relationships) {
    const id = `rel:${relationship.index}`;
    const editable = !c4Blocker(relationship);
    items.push({
      key: key(C4_ATTRIBUTE, id),
      id,
      attribute: C4_ATTRIBUTE,
      label: relationship.label || `${relationship.from} to ${relationship.to}`,
      range: relationship.range,
      copyRange: relationship.range,
      color: false,
      stereotype: false,
      tags: editable,
      deletable: editable,
    });
  }
  return items;
}

const STATE_ATTRIBUTE = "data-state-object-id";

interface StateBulkEntry {
  item: DiagramBulkItem;
  /** Why the item can't be changed, copied or deleted here: the reason the single-item forms give. */
  blocker: string | undefined;
}

/**
 * Declared states, transitions and notes, keyed like the canvas shapes (`state:ID`, `transition:ID`, `note:ID`).
 * `[*]` and history markers have no declaration and a state that is only used in a transition has nothing to select,
 * so neither is listed.
 */
function stateBulkEntries(source: string, doc: StateDocument = parseState(source)): StateBulkEntry[] {
  const entries: StateBulkEntry[] = [];
  const push = (
    id: string,
    label: string,
    range: Range,
    copyRange: Range,
    blocker: string | undefined,
    color: boolean,
    changeColor?: (color: string) => string,
  ) =>
    entries.push({
      blocker,
      item: {
        key: key(STATE_ATTRIBUTE, id),
        id,
        attribute: STATE_ATTRIBUTE,
        label,
        range,
        copyRange,
        color: color && !blocker,
        stereotype: false,
        deletable: !blocker,
        ...(changeColor ? { changeColor } : {}),
      },
    });
  for (const state of doc.states) {
    if (state.synthetic || state.implicit || !state.declarationRange) continue;
    push(
      `state:${state.id}`,
      stateDisplayName(state, state.id),
      state.declarationRange,
      state.sourceRange,
      stateEditBlocker(doc, state),
      true,
    );
  }
  for (const transition of doc.transitions)
    push(
      `transition:${transition.id}`,
      transition.label || `${transition.from} to ${transition.to}`,
      transition.sourceRange,
      transition.sourceRange,
      stateTransitionBlocker(doc, transition),
      true,
      (color) => updateTransition(source, doc, transition, { color: color || null }),
    );
  for (const note of doc.notes)
    push(
      `note:${note.id}`,
      note.text.split("\n")[0] || "Note",
      note.sourceRange,
      note.sourceRange,
      stateNoteBlocker(doc, note),
      false,
    );
  return entries;
}

/**
 * Deletes the selected states, transitions and notes in one edit. A deleted state takes its transitions, notes and
 * (for a composite) contents with it, as in the single-item delete. Anything that can't be deleted safely refuses the
 * whole action with the reason the forms give.
 */
export function deleteStateItems(
  source: string,
  keys: readonly string[],
): { source: string; applied: number; removed: number } {
  const chosen = stateBulkEntries(source).filter((entry) => keys.includes(entry.item.key));
  const refused = chosen.find((entry) => entry.blocker);
  if (refused) throw new Error(refused.blocker);
  const count = (doc: StateDocument) =>
    doc.states.filter((item) => !item.synthetic && !item.implicit).length + doc.transitions.length + doc.notes.length;
  const before = parseState(source);
  const ids = (prefix: string) =>
    chosen
      .filter((entry) => entry.item.id.startsWith(`${prefix}:`))
      .map((entry) => entry.item.id.slice(prefix.length + 1));
  const wantedTransitions = new Set(ids("transition"));
  const wantedNotes = new Set(ids("note"));
  let current = source;
  // Transitions and notes go first and from the end, so the ids of the others stay valid.
  for (const item of [...before.transitions].reverse()) {
    if (!wantedTransitions.has(item.id)) continue;
    const doc = parseState(current);
    const found = doc.transitions.find((candidate) => candidate.id === item.id);
    if (found) current = deleteTransition(current, doc, found);
  }
  for (const item of [...before.notes].reverse()) {
    if (!wantedNotes.has(item.id)) continue;
    const doc = parseState(current);
    const found = doc.notes.find((candidate) => candidate.id === item.id);
    if (found) current = deleteNote(current, doc, found);
  }
  for (const id of ids("state")) {
    const doc = parseState(current);
    const state = doc.states.find((item) => item.id === id);
    // A state inside a deleted composite is already gone.
    if (state) current = deleteState(current, doc, state, { withTransitions: true, withContents: true });
  }
  return { source: current, applied: chosen.length, removed: count(before) - count(parseState(current)) };
}

const relationshipIndex = (id: string) => (id.startsWith("rel:") ? Number(id.slice(4)) : undefined);

/** Sets or clears `$tags` on every selected C4 item, one C1 edit after the other. */
function changeC4Tags(
  source: string,
  keys: readonly string[],
  value: string,
): { source: string; applied: number; skipped: number } {
  const selected = c4BulkItems(source).filter((item) => keys.includes(item.key) && item.tags);
  let current = source;
  let applied = 0;
  let refusal: string | undefined;
  for (const item of selected) {
    const index = relationshipIndex(item.id);
    const result = updateC4Argument(
      current,
      index === undefined ? { kind: "element", alias: item.id } : { kind: "relationship", index },
      "tags",
      value || undefined,
    );
    if (!result.ok) {
      refusal ??= result.message;
      continue;
    }
    if (result.source !== current) applied++;
    current = result.source;
  }
  if (!applied && refusal) throw new Error(refusal);
  return { source: current, applied, skipped: keys.length - applied };
}

/**
 * Deletes the selected C4 elements, boundaries and relationships in one edit. A deleted element takes its
 * relationships with it and a deleted boundary keeps its contents, as in the single-item delete. Anything that
 * can't be deleted safely refuses the whole action with the reason C1 gives.
 */
export function deleteC4Items(
  source: string,
  keys: readonly string[],
): { source: string; applied: number; removed: number } {
  const chosen = c4BulkItems(source).filter((item) => keys.includes(item.key));
  const doc = parseC4(source);
  for (const item of chosen) {
    if (item.deletable) continue;
    const index = relationshipIndex(item.id);
    const site =
      index === undefined ? doc.elements.find((element) => element.id === item.id) : doc.relationships[index];
    throw new Error((site && c4Blocker(site)) ?? "This can't be deleted here.");
  }
  let current = source;
  const take = (result: ReturnType<typeof removeC4Relationship>) => {
    if (!result.ok) throw new Error(result.message);
    current = result.source;
  };
  // Relationships go first and from the end, so the numbers of the others stay valid.
  const relationships = chosen
    .map((item) => relationshipIndex(item.id))
    .filter((index): index is number => index !== undefined)
    .sort((a, b) => b - a);
  for (const index of relationships) take(removeC4Relationship(current, index));
  for (const item of chosen) if (relationshipIndex(item.id) === undefined) take(removeC4Element(current, item.id));
  const after = parseC4(current);
  return {
    source: current,
    applied: chosen.length,
    removed: doc.elements.length + doc.relationships.length - after.elements.length - after.relationships.length,
  };
}

function replaceRanges(source: string, edits: Array<Range & { text: string }>): string {
  return [...new Map(edits.map((edit) => [`${edit.from}:${edit.to}`, edit])).values()]
    .sort((a, b) => b.from - a.from)
    .reduce((text, edit) => text.slice(0, edit.from) + edit.text + text.slice(edit.to), source);
}
function mergeRanges(ranges: Range[]): Range[] {
  const merged: Range[] = [];
  for (const range of ranges.sort((a, b) => a.from - b.from || b.to - a.to)) {
    const last = merged.at(-1);
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to);
    else merged.push({ ...range });
  }
  return merged;
}

/** Replace only authored style tokens outside strings and labels, preserving bodies/comments. */
function styleLine(text: string, value: string, mode: "color" | "stereotype") {
  const lineEnd = text.indexOf("\n");
  const first = lineEnd < 0 ? text : text.slice(0, lineEnd);
  const suffix = lineEnd < 0 ? "" : text.slice(lineEnd);
  const masked = first.replace(/"(?:[^"\\]|\\.)*"/g, (token) => " ".repeat(token.length));
  const boundary = /\s*\{|\s+order\s+-?\d+|\s+:\s|\s+'/.exec(masked);
  const at = boundary?.index ?? first.length;
  const tokens = /"(?:[^"\\]|\\.)*"|<<[^>]*>>|#[\w;:.-]+/g;
  const before = first
    .slice(0, at)
    .replace(tokens, (token) => {
      if (token.startsWith('"')) return token;
      if (mode === "stereotype" && token.startsWith("<<")) return "";
      if (mode === "color" && token.startsWith("#")) return "";
      return token;
    })
    .trimEnd();
  const after = first.slice(at);
  const token = value ? (mode === "color" ? value : `<<${value}>>`) : "";
  return `${before}${token ? ` ${token}` : ""}${after}${suffix}`;
}
export function changeDiagramItems(
  kind: BulkDiagramKind,
  source: string,
  keys: readonly string[],
  mode: "color" | "stereotype" | "tags",
  raw: string,
): { source: string; applied: number; skipped: number } {
  const value = raw.trim();
  if (mode === "tags") {
    if (kind !== "c4") return { source, applied: 0, skipped: keys.length };
    if (/["\r\n]/.test(value)) throw new Error("Enter tags without quotes or line breaks.");
    return changeC4Tags(source, keys, value);
  }
  if (mode === "color" && value && !/^#?[a-zA-Z0-9_]+(?:[;-][a-zA-Z0-9_]+)*$/.test(value))
    throw new Error("Enter a color name or hex color.");
  if (mode === "stereotype" && /[<>\r\n]/.test(value))
    throw new Error("Enter a stereotype without brackets or line breaks.");
  const color = value && !value.startsWith("#") ? `#${value}` : value;
  const selected = diagramBulkItems(kind, source).filter((item) => keys.includes(item.key) && item[mode]);
  if (kind === "mindmap")
    return changeMindmapNodes(
      source,
      selected.map((item) => item.id),
      keys.length,
      (node, current) =>
        updateMindmapNode(current, node, {
          label: node.label,
          ...(node.textColor ? { textColor: node.textColor } : {}),
          ...(node.link ? { link: node.link } : {}),
          ...(node.icon ? { icon: node.icon } : {}),
          ...(mode === "color"
            ? { ...(color ? { color } : {}), ...(node.stereotype ? { stereotype: node.stereotype } : {}) }
            : { ...(node.color ? { color: node.color } : {}), ...(value ? { stereotype: value } : {}) }),
        }),
    );
  if (kind === "usecase") {
    let materialized = source;
    for (const selectedItem of selected) {
      const doc = parseUseCase(materialized);
      const element = doc.elements.find((element) => element.id === selectedItem.id);
      if (element?.implicit)
        materialized = updateUseCaseElement(materialized, doc, element, {
          ...element,
          [mode]: mode === "color" ? color : value,
        });
    }
    if (materialized !== source) return changeDiagramItems(kind, materialized, keys, mode, raw);
  }
  const edits = selected.map((item) => {
    if (mode === "stereotype" && (kind === "wbs" || kind === "activity")) {
      const next =
        kind === "wbs"
          ? (() => {
              const node = parseWbs(source).nodes.find((node) => node.id === item.id)!;
              const { side: _side, ...input } = node;
              return updateWbsNode(source, node, { ...input, stereotype: value });
            })()
          : (() => {
              const node = parseActivity(source).nodes.find((node) => node.id === item.id)!;
              return updateActivityAction(source, node, { ...node, stereotype: value });
            })();
      return { ...item.range, text: next.slice(item.range.from, next.length - (source.length - item.range.to)) };
    }
    if (mode === "color" && item.changeColor) {
      const next = item.changeColor(color);
      // Operations used here only change this item's own statement.
      return { ...item.range, text: next.slice(item.range.from, next.length - (source.length - item.range.to)) };
    }
    return {
      ...item.range,
      text: styleLine(source.slice(item.range.from, item.range.to), mode === "color" ? color : value, mode),
    };
  });
  return { source: replaceRanges(source, edits), applied: selected.length, skipped: keys.length - selected.length };
}

// Style edits keep every node on its own line, so the ids stay valid while the nodes are edited in turn.
function changeMindmapNodes(
  source: string,
  ids: readonly string[],
  requested: number,
  edit: (node: MindmapNode, current: string) => string,
): { source: string; applied: number; skipped: number } {
  let current = source;
  let applied = 0;
  for (const id of ids) {
    const node = parseMindmap(current).nodes.find((item) => item.id === id);
    if (!node) continue;
    current = edit(node, current);
    applied++;
  }
  return { source: current, applied, skipped: requested - applied };
}

/** Draws every selected mindmap node without a box, or with one again. Markdown-form nodes are skipped. */
export function setMindmapItemsBoxless(
  source: string,
  keys: readonly string[],
  boxless: boolean,
): { source: string; applied: number; skipped: number } {
  const ids = diagramBulkItems("mindmap", source)
    .filter((item) => keys.includes(item.key) && item.boxless)
    .map((item) => item.id);
  return changeMindmapNodes(source, ids, keys.length, (node, current) => setMindmapNodeBoxless(current, node, boxless));
}

/**
 * Moves every selected mindmap branch to `side` in one edit. Only the direct children of a root own a
 * side, exactly as in the single-node inspector, so deeper nodes are skipped rather than moving their
 * ancestor; a branch selected together with such a descendant moves once, with its whole subtree.
 * Nodes that cannot change side (Markdown form, right-to-left documents) are skipped too.
 */
export function setMindmapItemsSide(
  source: string,
  keys: readonly string[],
  side: "left" | "right",
): { source: string; applied: number; skipped: number } {
  const document = parseMindmap(source);
  const eligible = new Set(
    diagramBulkItems("mindmap", source)
      .filter((item) => keys.includes(item.key) && item.side)
      .map((item) => item.id),
  );
  // A branch is told apart from its siblings by its root, label and place among equal labels, because
  // moving a multi-line branch to a `left side` / `right side` line changes the order of the nodes.
  const identify = (doc: ReturnType<typeof parseMindmap>, node: MindmapNode) => {
    const siblings = doc.nodes.filter((item) => item.parentId === node.parentId && item.label === node.label);
    const roots = doc.nodes.filter((item) => item.depth === 1);
    return {
      root: roots.findIndex((item) => item.id === node.parentId),
      label: node.label,
      index: siblings.indexOf(node),
    };
  };
  const targets = document.nodes.filter((node) => eligible.has(node.id)).map((node) => identify(document, node));
  let current = source;
  let applied = 0;
  for (const target of targets) {
    const doc = parseMindmap(current);
    const root = doc.nodes.filter((item) => item.depth === 1)[target.root];
    const node = doc.nodes.filter((item) => item.parentId === root?.id && item.label === target.label)[target.index];
    if (!node || mindmapSideBlocker(current, doc, node)) continue;
    const next = setMindmapNodeSide(current, doc, node, side);
    if (next !== current) applied++;
    current = next;
  }
  return { source: current, applied, skipped: keys.length - eligible.size };
}

/**
 * Deletes the selected mindmap nodes with their subtrees in one edit. A node whose ancestor is also
 * selected goes with that ancestor. At least one root has to stay, and Markdown-form nodes are blocked.
 */
export function deleteMindmapItems(
  source: string,
  keys: readonly string[],
): { source: string; applied: number; removed: number } {
  const document = parseMindmap(source);
  const chosen = diagramBulkItems("mindmap", source).filter((item) => keys.includes(item.key));
  if (chosen.some((item) => !item.deletable)) throw new Error("Convert to * markers to edit visually");
  const selected = new Set(chosen.map((item) => item.id));
  const ancestorSelected = (node: MindmapNode): boolean => {
    const parent = document.nodes.find((item) => item.id === node.parentId);
    return !!parent && (selected.has(parent.id) || ancestorSelected(parent));
  };
  const top = document.nodes.filter((node) => selected.has(node.id) && !ancestorSelected(node));
  if (top.filter((node) => node.depth === 1).length >= document.roots.length)
    throw new Error("A mindmap needs at least one root. Keep a root, or delete the diagram instead.");
  let result = source;
  // Later nodes first, so the earlier nodes keep their ids and ranges.
  for (const node of [...top].sort((a, b) => b.sourceRange.from - a.sourceRange.from))
    result = deleteMindmapNode(result, parseMindmap(result).nodes.find((item) => item.id === node.id) ?? node);
  const removed = document.nodes.length - parseMindmap(result).nodes.length;
  return { source: result, applied: top.length, removed };
}

export interface DiagramClipboard {
  kind: BulkDiagramKind;
  text: string;
}
export function copyDiagramItems(
  kind: BulkDiagramKind,
  source: string,
  keys: readonly string[],
): DiagramClipboard | undefined {
  const items = diagramBulkItems(kind, source);
  const selected = items.filter((item) => keys.includes(item.key));
  if (!selected.length) return undefined;
  if (kind === "mindmap" && selected.some((item) => !item.deletable)) throw new Error(MINDMAP_MARKDOWN_UNAVAILABLE);
  if (kind === "c4") return copyC4Items(source, selected);
  if (kind === "state") return copyStateItems(source, selected);
  const implicit =
    kind === "usecase"
      ? parseUseCase(source).elements.filter(
          (item) => item.implicit && selected.some((selected) => selected.id === item.id),
        )
      : [];
  let ranges = mergeRanges(
    selected
      .filter((item) => !implicit.some((element) => element.id === item.id))
      .map((item) => endLine(source, item.copyRange)),
  );
  const includes = (range: Range) => ranges.some((part) => range.from >= part.from && range.to <= part.to);
  // Keep edges and attached notes between the copied declarations, without pulling external elements in.
  if (usesClassModel(kind) || kind === "usecase") {
    const doc = kind === "usecase" ? parseUseCase(source) : parseClassDiagram(source);
    const declarations = "entities" in doc ? doc.entities : doc.elements;
    const ids = new Set([
      ...implicit.map((item) => item.id),
      ...declarations.filter((item) => includes(item.sourceRange)).map((item) => item.id),
    ]);
    const edges = doc.relationships.filter((item) => ids.has(item.from) && ids.has(item.to));
    const edgeIds = new Set(edges.map((item) => item.id));
    ranges = mergeRanges([
      ...ranges,
      ...edges.map((item) => endLine(source, item.sourceRange)),
      ...doc.notes
        .filter((item) =>
          "targetId" in item
            ? !!item.targetId && (ids.has(item.targetId) || edgeIds.has(item.targetId))
            : "targetIds" in item && item.targetIds.length > 0 && item.targetIds.every((id) => ids.has(id)),
        )
        .map((item) => endLine(source, item.sourceRange)),
    ]);
  } else if (kind === "sequence") {
    const doc = parseSequence(source);
    const ids = new Set(doc.participants.filter((item) => includes(item.sourceRange)).map((item) => item.id));
    ranges = mergeRanges([
      ...ranges,
      ...doc.messages
        .filter((item) => ids.has(item.from.toLowerCase()) && ids.has(item.to.toLowerCase()))
        .map((item) => endLine(source, item.sourceRange)),
    ]);
  } else if (kind === "wbs") {
    const doc = parseWbs(source);
    const aliases = new Set(doc.nodes.filter((item) => includes(item.sourceRange)).map((item) => item.alias));
    ranges = mergeRanges([
      ...ranges,
      ...doc.relationships
        .filter((item) => aliases.has(item.from) && aliases.has(item.to))
        .map((item) => endLine(source, item.sourceRange)),
    ]);
  }
  return {
    kind,
    text: [
      ...implicit.map((item) => insertUseCaseElement("", item).trimEnd()),
      ...ranges.map((range) => source.slice(range.from, range.to).trimEnd()),
    ]
      .join("\n")
      .replace(/\r\n/g, "\n"),
  };
}

/** The selected calls, and the relationships between the copied elements. Anything in a procedure is refused. */
function copyC4Items(source: string, selected: readonly DiagramBulkItem[]): DiagramClipboard {
  const doc = parseC4(source);
  for (const item of selected) {
    const index = relationshipIndex(item.id);
    const site =
      index === undefined ? doc.elements.find((element) => element.id === item.id) : doc.relationships[index];
    const reason = site && c4Blocker(site);
    if (reason) throw new Error(reason.replace("edited", "copied"));
  }
  let ranges = mergeRanges(selected.map((item) => endLine(source, item.copyRange)));
  const includes = (range: Range) => ranges.some((part) => range.from >= part.from && range.to <= part.to);
  const ids = new Set(doc.elements.filter((item) => includes(item.range)).map((item) => item.id));
  // Keep the relationships between the copied elements, without pulling outside elements in.
  ranges = mergeRanges([
    ...ranges,
    ...doc.relationships
      .filter((item) => ids.has(item.from) && ids.has(item.to))
      .map((item) => endLine(source, item.range)),
  ]);
  return {
    kind: "c4",
    text: ranges
      .map((range) => source.slice(range.from, range.to).trimEnd())
      .join("\n")
      .replace(/\r\n/g, "\n"),
  };
}

/**
 * The selected declarations (a composite with its contents), their standalone description lines, and the
 * transitions and notes between copied states. Anything inside an `!if` or procedure is refused.
 */
function copyStateItems(source: string, selected: readonly DiagramBulkItem[]): DiagramClipboard {
  const doc = parseState(source);
  const blockers = new Map(stateBulkEntries(source, doc).map((entry) => [entry.item.key, entry.blocker]));
  for (const item of selected) {
    const reason = blockers.get(item.key);
    if (reason) throw new Error(reason.replace("edited", "copied"));
  }
  let ranges = mergeRanges(selected.map((item) => endLine(source, item.copyRange)));
  const includes = (range: Range) => ranges.some((part) => range.from >= part.from && range.to <= part.to);
  const copied = doc.states.filter((item) => !item.synthetic && !item.implicit && includes(item.sourceRange));
  const ids = new Set(copied.map((item) => item.id));
  ranges = mergeRanges([
    ...ranges,
    ...copied.flatMap((item) =>
      item.descriptions
        .filter((description) => !description.inline)
        .map((description) => endLine(source, description.removeRange)),
    ),
    ...doc.transitions
      .filter((item) => ids.has(item.from) && ids.has(item.to))
      .map((item) => endLine(source, item.sourceRange)),
    ...doc.notes.filter((item) => ids.has(item.targetId)).map((item) => endLine(source, item.sourceRange)),
  ]);
  return {
    kind: "state",
    text: ranges
      .map((range) => source.slice(range.from, range.to).trimEnd())
      .join("\n")
      .replace(/\r\n/g, "\n"),
  };
}

function occurrences(kind: BulkDiagramKind, source: string) {
  if (kind === "c4") return collectC4SymbolOccurrences(source);
  if (kind === "state") return collectStateSymbolOccurrences(source, parseState(source));
  if (usesClassModel(kind)) return collectClassSymbolOccurrences(source, parseClassDiagram(source));
  if (kind === "usecase") return collectUseCaseSymbolOccurrences(source, parseUseCase(source));
  if (kind === "sequence") {
    const doc = parseSequence(source);
    return sequenceParticipantOccurrences(source, doc).map((item) => {
      const participant = doc.participants.find((participant) => participant.id === item.key);
      const declared =
        participant &&
        /^(?:participant|actor|boundary|control|entity|database|collections|queue)\b/i.test(
          source.slice(participant.sourceRange.from, participant.sourceRange.to).trim(),
        );
      return {
        ...item,
        role:
          item.role === "declaration" && !declared && item.kind === "participant" ? ("reference" as const) : item.role,
        declaration: participant?.alias === item.value ? ("alias" as const) : ("label" as const),
      };
    });
  }
  if (kind === "wbs") return collectWbsSymbolOccurrences(source, parseWbs(source));
  return [];
}

export function pasteDiagramItems(
  kind: BulkDiagramKind,
  source: string,
  clipboard: DiagramClipboard,
  parentId?: string,
) {
  if (kind !== clipboard.kind) throw new Error("Paste into a diagram of the same type.");
  if (kind === "mindmap" && parseMindmap(source).nodes.some((node) => node.markdown))
    throw new Error(MINDMAP_MARKDOWN_UNAVAILABLE);
  const envelope = (text: string) =>
    kind === "wbs"
      ? `@startwbs\n${text}\n@endwbs`
      : kind === "mindmap"
        ? `@startmindmap\n${text}\n@endmindmap`
        : `@startuml\n${text}\n@enduml`;
  let fragment = envelope(clipboard.text);
  const existing = occurrences(kind, source);
  const copied = occurrences(kind, fragment);
  const taken = new Set([...existing, ...copied].map((item) => item.value.toLowerCase()));
  const edits: Array<Range & { text: string }> = [];
  const declarations = copied.filter((item) => item.role === "declaration");
  const renames = new Map<string, string>();
  for (const item of declarations) {
    // Aliased display names are allowed to repeat; identity aliases must be unique.
    const alias = "declaration" in item && item.declaration === "alias";
    const hasAlias = declarations.some(
      (other) => other.key === item.key && "declaration" in other && other.declaration === "alias",
    );
    if (!alias && hasAlias) continue;
    if (!existing.some((other) => other.value.toLowerCase() === item.value.toLowerCase())) continue;
    const separator = alias || !item.value.includes(" ") ? "_" : " ";
    let next = `${item.value}${separator}copy`;
    for (let n = 2; taken.has(next.toLowerCase()); n++) next = `${item.value}${separator}copy${separator}${n}`;
    taken.add(next.toLowerCase());
    renames.set(`${item.kind}:${item.key}`, next);
  }
  for (const item of copied) {
    const next = renames.get(`${item.kind}:${item.key}`);
    if (
      !next ||
      (item.role === "declaration" &&
        "declaration" in item &&
        item.declaration === "label" &&
        declarations.some((other) => other.key === item.key && "declaration" in other && other.declaration === "alias"))
    )
      continue;
    edits.push({ ...item.range, text: next });
  }
  fragment = replaceRanges(fragment, edits);
  let block = fragment.slice(fragment.indexOf("\n") + 1, fragment.lastIndexOf("\n"));
  let at = /^\s*@end(?:uml|wbs|mindmap)\b/im.exec(source)?.index ?? source.length;
  if (kind === "wbs" || kind === "mindmap") {
    const parse = kind === "wbs" ? parseWbs : parseMindmap;
    const doc = parse(source);
    const pasted = parse(envelope(block));
    const minimum = Math.min(...pasted.nodes.map((item) => item.depth));
    // Copied mindmap roots pasted with no node to go under become new roots at the end; anything
    // else goes under the given node, or under the first root.
    const asRoots = kind === "mindmap" && !parentId && minimum === 1;
    const parent = asRoots ? undefined : (doc.nodes.find((item) => item.id === parentId) ?? doc.roots[0]);
    const delta = parent ? parent.depth + 1 - minimum : 1 - minimum;
    block = block.replace(
      /^(\s*)(\*+|[+-]+)(?=\s|\[|\(|:|_)/gm,
      (_, indent: string, marker: string) => `${indent}${marker[0]!.repeat(Math.max(1, marker.length + delta))}`,
    );
    if (parent) at = endLine(source, parent.subtreeRange).to;
  }
  // Pasted lines follow the document's own line endings, so a CRLF file stays CRLF.
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  if (at > 0 && source[at - 1] === "\r" && source[at] === "\n") at++;
  block = block.replace(/\r?\n/g, newline);
  const prefix = at > 0 && source[at - 1] !== "\n" ? newline : "";
  const nextSource = source.slice(0, at) + prefix + block + newline + source.slice(at);
  const start = at + prefix.length;
  const keys = diagramBulkItems(kind, nextSource)
    .filter((item) => item.range.from >= start && item.range.from < start + block.length)
    .map((item) => item.key);
  return { source: nextSource, keys };
}
