import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { buildTree, visibleRows, type TreeRow } from "./repository-model";

const TYPEAHEAD_MS = 600;
/** Up to this many files every folder starts open. */
const OPEN_ALL_LIMIT = 50;

/**
 * The file tree: one Tab stop, arrows, Home, End and typing the start of a name. Rows are a flat list with
 * levels, so folder state and position are on each item.
 */
export function RepositoryTree({
  paths,
  filter,
  describe,
  onChoose,
}: {
  paths: string[];
  filter: string;
  /** Extra words after a name: the diagram type and the state. */
  describe(id: string, folder: boolean): { type?: string | undefined; marks: string[] };
  onChoose(path: string): void;
}) {
  const tree = useMemo(() => buildTree(paths), [paths]);
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const expanded = useMemo(() => {
    const open = new Set<string>();
    const all = paths.length <= OPEN_ALL_LIMIT;
    for (const path of paths) {
      const segments = path.split("/");
      for (let index = 1; index < segments.length; index++) {
        const id = `${segments.slice(0, index).join("/")}/`;
        if (toggled.get(id) ?? all) open.add(id);
      }
    }
    return open;
  }, [paths, toggled]);
  const rows = visibleRows(tree, expanded, filter);
  const [current, setCurrent] = useState<string>();
  const active = rows.some((row) => row.node.id === current) ? current : rows[0]?.node.id;
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef(false);
  const typed = useRef({ text: "", at: 0 });

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    list.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  });

  const moveTo = (id: string | undefined) => {
    if (id === undefined) return;
    moved.current = true;
    setCurrent(id);
  };
  const setOpen = (id: string, open: boolean) => {
    if (!filter.trim()) setToggled((map) => new Map(map).set(id, open));
  };
  const activate = (row: TreeRow) => {
    setCurrent(row.node.id);
    if (row.node.folder) setOpen(row.node.id, !row.expanded);
    else onChoose(row.node.id);
  };

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const index = rows.findIndex((row) => row.node.id === active);
    const row = rows[index];
    if (!row) return;
    const key = event.key;
    if (key === "ArrowDown") moveTo(rows[index + 1]?.node.id);
    else if (key === "ArrowUp") moveTo(rows[index - 1]?.node.id);
    else if (key === "Home") moveTo(rows[0]?.node.id);
    else if (key === "End") moveTo(rows.at(-1)?.node.id);
    else if (key === "ArrowRight") {
      if (row.node.folder && !row.expanded) setOpen(row.node.id, true);
      else if (row.node.folder) moveTo(rows[index + 1]?.node.id);
    } else if (key === "ArrowLeft") {
      if (row.node.folder && row.expanded && !filter.trim()) setOpen(row.node.id, false);
      else moveTo(row.parent);
    } else if (key === "Enter" || key === " ") activate(row);
    else if (key.length === 1) {
      const now = Date.now();
      const text = (now - typed.current.at > TYPEAHEAD_MS ? "" : typed.current.text) + key.toLocaleLowerCase();
      typed.current = { text, at: now };
      // A single letter moves on from the current item; a longer word may stay on it.
      const start = index + (text.length === 1 ? 1 : 0);
      const found = [...rows.slice(start), ...rows.slice(0, start)].find((item) =>
        item.node.name.toLocaleLowerCase().startsWith(text),
      );
      moveTo(found?.node.id);
    } else return;
    // The editor's own shortcuts must not see keys the tree used.
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <ul ref={list} className="repository-tree" role="tree" aria-label="Repository files" onKeyDown={onKeyDown}>
      {rows.map((row) => {
        const { type, marks } = describe(row.node.id, row.node.folder);
        return (
          <li
            key={row.node.id}
            role="treeitem"
            aria-level={row.level}
            aria-posinset={row.position}
            aria-setsize={row.size}
            aria-expanded={row.expanded}
            aria-selected={row.node.id === active}
            tabIndex={row.node.id === active ? 0 : -1}
            style={{ paddingInlineStart: `${(row.level - 1) * 14 + 4}px` }}
            onFocus={() => setCurrent(row.node.id)}
            onClick={() => activate(row)}
          >
            <span className="repository-twisty" aria-hidden="true">
              {row.node.folder ? (row.expanded ? "▾" : "▸") : ""}
            </span>
            <bdi>{row.node.name}</bdi>
            {row.node.folder ? "/" : ""}
            {type && <span className="repository-type"> {type}</span>}
            {marks.map((mark) => (
              <span key={mark} className="repository-mark">
                {" "}
                · {mark}
              </span>
            ))}
          </li>
        );
      })}
    </ul>
  );
}
