/**
 * What a drawn shape of a rendered state diagram stands for (spike S0, see docs/state-svg-ids-spike.md).
 *
 * The engine writes `<g class="entity" id="ent0003" data-qualified-name="Outer.Inner" data-source-line="3">` for
 * states, notes and choices, `cluster` for some composites, `start_entity` / `end_entity` for `[*]` and `<<end>>`,
 * and `<g class="link" data-entity-1="ent0001" data-entity-2="ent0003" id="lnk7" data-source-line="4">` for
 * transitions. Some shapes have no group at all (fork, join, history, entry and exit points, pins, and every state
 * without a description under `hide empty description`): they are bare `rect`, `circle` and `text` children of the
 * root `<g>`, found here by their geometry and neighbours.
 *
 * `data-qualified-name` replaces every character outside `A-Za-z0-9_` with a dot, so a name with an accent or a
 * CJK letter comes back mangled (and its mangled dots look like path separators). `sourceLine` is the reliable key
 * for those; it is the line of the user's source, 0 being the `@startuml` line.
 */
export type StatePseudo = "initial" | "final" | "choice" | "bar" | "history" | "deepHistory" | "entryExit" | "pin";

export type StateRenderedTarget =
  | {
      kind: "state" | "composite";
      /** Last segment of the qualified name (the alias when there is one); the label text for a bare state. */
      name: string;
      /** Enclosing composites, outermost first; concurrent-region segments are removed (see `region`). */
      path: readonly string[];
      /** Concurrent region the shape is in: 0 for the first (or none), 1 for the one after the first `--`, ... */
      region: number;
      qualifiedName: string;
      sourceLine?: number | undefined;
      /** True when the engine wrote no group for it (`hide empty description`); name is then the drawn label. */
      bare?: boolean;
    }
  | {
      kind: "pseudo";
      pseudo: StatePseudo;
      /** `[*]` for the synthetic initial and final nodes, else the name (choice, `<<end>>`) or the drawn text. */
      name: string;
      path: readonly string[];
      region: number;
      qualifiedName: string;
      sourceLine?: number | undefined;
      synthetic: boolean;
      bare?: boolean;
    }
  | {
      kind: "transition";
      /** Endpoint names as drawn (`[*]` for initial and final); undefined when the endpoint has no group. */
      from?: string | undefined;
      to?: string | undefined;
      fromQualified?: string | undefined;
      toQualified?: string | undefined;
      /** Position among all drawn transitions, ordered by the `lnkN` number (source order). */
      index: number;
      /** Position among the transitions with the same two endpoint ids (either way round). */
      pairIndex: number;
      sourceLine?: number | undefined;
    }
  | { kind: "note"; name: string; anonymous: boolean; text: string; sourceLine?: number | undefined }
  | { kind: "title"; sourceLine?: number | undefined };

const GROUPS = "g.entity, g.cluster, g.start_entity, g.end_entity, g.link, g.title";
const ENTITIES = "g.entity[id], g.cluster[id], g.start_entity[id], g.end_entity[id]";

function sourceLineOf(group: Element): number | undefined {
  const value = Number(group.getAttribute("data-source-line"));
  return Number.isInteger(value) && group.hasAttribute("data-source-line") ? value : undefined;
}

const linkNumber = (group: Element) => Number(/^lnk(\d+)$/.exec(group.id)?.[1] ?? Number.NaN);

/** Splits a qualified name, moving `CONC<n>` region segments out of the path. */
function splitName(qualified: string): { name: string; path: string[]; region: number } {
  const parts = qualified.split(".");
  const name = parts.pop() ?? "";
  let region = 0;
  const path: string[] = [];
  for (const part of parts) {
    const match = /^CONC(\d+)$/.exec(part);
    if (match) region = Number(match[1]);
    else path.push(part);
  }
  return { name, path, region };
}

/** Qualified names that have another shape below them, so are composites even when drawn as `g.entity`. */
function compositeNames(svg: Element): Set<string> {
  const names = new Set<string>();
  for (const group of svg.querySelectorAll(ENTITIES)) {
    const qualified = group.getAttribute("data-qualified-name") ?? "";
    for (let dot = qualified.indexOf("."); dot > 0; dot = qualified.indexOf(".", dot + 1))
      names.add(qualified.slice(0, dot));
  }
  return names;
}

/** `[*]` nodes are named `.start.` or `<scope>..start.<last>`; returns the scope's qualified name. */
function syntheticScope(qualified: string): { kind: "initial" | "final"; scope: string } | undefined {
  for (const [marker, kind] of [
    [".start.", "initial"],
    [".end.", "final"],
  ] as const) {
    const at = qualified.indexOf(marker);
    if (at < 0) continue;
    const before = qualified.slice(0, at);
    return { kind, scope: before.endsWith(".") ? before.slice(0, -1) : before };
  }
  return undefined;
}

const isNote = (group: Element) =>
  group.classList.contains("entity") && !group.querySelector("rect") && group.querySelector("path") !== null;
const isChoice = (group: Element) =>
  group.classList.contains("entity") &&
  group.querySelector("polygon") !== null &&
  !group.querySelector("rect") &&
  !group.querySelector("path");

function endpoint(svg: Element, id: string | null) {
  if (!id) return undefined;
  for (const group of svg.querySelectorAll(ENTITIES)) {
    if (group.id !== id) continue;
    const qualified = group.getAttribute("data-qualified-name") ?? "";
    const synthetic = group.classList.contains("start_entity") || group.classList.contains("end_entity");
    if (synthetic && syntheticScope(qualified)) return { name: "[*]", qualified };
    return { name: splitName(qualified).name, qualified };
  }
  return undefined;
}

function groupTarget(group: Element): StateRenderedTarget | undefined {
  const svg = group.closest("svg");
  if (!svg) return undefined;
  const sourceLine = sourceLineOf(group);
  if (group.classList.contains("title")) return { kind: "title", sourceLine };
  if (group.classList.contains("link")) return linkTarget(svg, group);
  const qualified = group.getAttribute("data-qualified-name");
  if (qualified === null) return undefined;
  if (isNote(group)) {
    const text = [...group.querySelectorAll("text")].map((item) => item.textContent ?? "").join("\n");
    return { kind: "note", name: qualified, anonymous: /^GMN\d+$/.test(qualified), text, sourceLine };
  }
  const synthetic = syntheticScope(qualified);
  const isStart = group.classList.contains("start_entity");
  const isEnd = group.classList.contains("end_entity");
  if ((isStart || isEnd) && synthetic) {
    const scope = splitName(synthetic.scope === "" ? "" : `${synthetic.scope}.x`);
    return {
      kind: "pseudo",
      pseudo: synthetic.kind,
      name: "[*]",
      path: synthetic.scope === "" ? [] : scope.path,
      region: scope.region,
      qualifiedName: qualified,
      sourceLine,
      synthetic: true,
    };
  }
  const { name, path, region } = splitName(qualified);
  if (isEnd || isStart) {
    return {
      kind: "pseudo",
      pseudo: isEnd ? "final" : "initial",
      name,
      path,
      region,
      qualifiedName: qualified,
      sourceLine,
      synthetic: false,
    };
  }
  if (isChoice(group)) {
    return {
      kind: "pseudo",
      pseudo: "choice",
      name,
      path,
      region,
      qualifiedName: qualified,
      sourceLine,
      synthetic: false,
    };
  }
  const composite = group.classList.contains("cluster") || compositeNames(svg).has(qualified);
  return { kind: composite ? "composite" : "state", name, path, region, qualifiedName: qualified, sourceLine };
}

function linkTarget(svg: Element, group: Element): StateRenderedTarget {
  const first = group.getAttribute("data-entity-1");
  const second = group.getAttribute("data-entity-2");
  const from = endpoint(svg, first);
  const to = endpoint(svg, second);
  // The id counter follows the order the engine read the lines, which is the source order.
  const links = [...svg.querySelectorAll("g.link")].sort((a, b) => linkNumber(a) - linkNumber(b));
  const index = links.indexOf(group);
  const pair = (link: Element) =>
    [link.getAttribute("data-entity-1"), link.getAttribute("data-entity-2")].sort().join("|");
  const pairIndex = links.slice(0, index).filter((link) => pair(link) === pair(group)).length;
  return {
    kind: "transition",
    from: from?.name,
    to: to?.name,
    fromQualified: from?.qualified,
    toQualified: to?.qualified,
    index,
    pairIndex,
    sourceLine: sourceLineOf(group),
  };
}

interface BareShape {
  elements: Element[];
  target: StateRenderedTarget;
}

const size = (element: Element, name: string) => Number(element.getAttribute(name) ?? Number.NaN);
const textOf = (element: Element | undefined) => (element?.localName === "text" ? (element.textContent ?? "") : "");

/**
 * Shapes the engine drew without a group, found among the children of the root `<g>`:
 * a rounded `rect` followed by its `text` is a state (`hide empty description`); a thin bar is a fork or join;
 * a small circle with an `H` / `H*` text after it is history; a small stroked circle or square with its name
 * before it is an entry / exit point or a pin.
 */
function bareShapes(svg: Element): BareShape[] {
  const root = [...svg.children].find((child) => child.localName === "g");
  if (!root) return [];
  const result: BareShape[] = [];
  // A composite drawn as `g.entity` holds its children, so they are scanned too, after the composite's own header.
  const containers = [root, ...svg.querySelectorAll("g.entity, g.cluster")];
  for (const container of containers) {
    let children = [...container.children];
    if (container !== root) children = children.slice(children.findIndex((child) => child.localName === "text") + 1);
    const own = splitName(container.getAttribute("data-qualified-name") ?? "");
    scan(children, result, container === root ? [] : [...own.path, own.name]);
  }
  return result;
}

function scan(children: Element[], result: BareShape[], scope: string[]): void {
  const bare = (target: StateRenderedTarget, ...elements: Element[]) => result.push({ elements, target });
  const base = { path: scope, region: 0, qualifiedName: "", synthetic: false, bare: true };
  children.forEach((child, i) => {
    const before = children[i - 1];
    const after = children[i + 1];
    if (child.localName === "rect" && child.hasAttribute("rx") && textOf(after) !== "") {
      bare(
        { kind: "state", name: textOf(after), path: scope, region: 0, qualifiedName: "", bare: true },
        child,
        after!,
      );
    } else if (child.localName === "rect" && !child.hasAttribute("rx")) {
      const [width, height] = [size(child, "width"), size(child, "height")];
      if (Math.min(width, height) <= 10 && Math.max(width, height) >= 30 && textOf(before) === "")
        bare({ kind: "pseudo", pseudo: "bar", name: "", ...base }, child);
      else if (textOf(before) !== "")
        bare({ kind: "pseudo", pseudo: "pin", name: textOf(before), ...base }, before!, child);
    } else if (child.localName === "circle") {
      const label = textOf(after);
      if (label === "H" || label === "H*")
        bare(
          { kind: "pseudo", pseudo: label === "H" ? "history" : "deepHistory", name: label, ...base },
          child,
          after!,
        );
      else if (textOf(before) !== "")
        bare({ kind: "pseudo", pseudo: "entryExit", name: textOf(before), ...base }, before!, child);
    }
  });
}

/** Identifies the state diagram shape that `node` is part of, or undefined when it is outside every shape. */
export function stateRenderedTarget(node: Element | null): StateRenderedTarget | undefined {
  if (!node) return undefined;
  const svg = node.closest("svg");
  if (!svg) return undefined;
  // Bare shapes first: a composite drawn as `g.entity` also encloses the bare shapes inside it.
  const bare = bareShapes(svg).find((shape) => shape.elements.some((element) => element.contains(node)));
  if (bare) return bare.target;
  const group = node.closest(GROUPS);
  return group ? groupTarget(group) : undefined;
}

/** Every shape of a rendered state diagram with its target, in document order (bare shapes last). */
export function stateRenderedShapes(svg: ParentNode): Array<{ element: Element; target: StateRenderedTarget }> {
  const result: Array<{ element: Element; target: StateRenderedTarget }> = [];
  for (const element of svg.querySelectorAll(GROUPS)) {
    const target = groupTarget(element);
    if (target) result.push({ element, target });
  }
  const roots = svg instanceof Element && svg.localName === "svg" ? [svg] : [...svg.querySelectorAll("svg")];
  for (const root of roots)
    for (const shape of bareShapes(root)) result.push({ element: shape.elements[0]!, target: shape.target });
  return result;
}
