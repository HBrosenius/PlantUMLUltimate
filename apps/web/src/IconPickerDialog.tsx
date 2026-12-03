import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  TUPADR3_SET_CREDITS,
  loadTupadr3Entry,
  loadTupadr3Index,
  tupadr3Credit,
  tupadr3SetNames,
} from "./render/tupadr3-library";
import { KUBERNETES_SET, loadKubernetesSprites } from "./render/kubernetes-sprites";
import { BOOTSTRAP_CREDIT, BOOTSTRAP_SET, loadBootstrapEntry, loadBootstrapIndex } from "./render/bootstrap-library";
import {
  KUBERNETES_CREDIT,
  bootstrapEntries,
  iconEntries,
  iconMacroName,
  insertIcon,
  kubernetesEntries,
  searchIcons,
  spriteMaskPixels,
  type IconEntry,
} from "./icon-picker";
import { useDialogFocus } from "./use-dialog-focus";

/** Icons drawn at once; the rest are reached by narrowing the search. */
export const ICON_RESULT_LIMIT = 60;

const previews = new Map<string, Promise<string | undefined>>();

/** The sprite of an icon as a data: URL of a black PNG whose opacity is the sprite's gray level, or undefined. */
function previewUrl(set: string, name: string): Promise<string | undefined> {
  const key = `${set}/${name}`;
  let known = previews.get(key);
  if (!known) {
    known = (async () => {
      if (set === BOOTSTRAP_SET) {
        const entry = await loadBootstrapEntry(name);
        if (entry === undefined) return undefined;
        const { bootstrapSvg } = await import("./render/bootstrap-icons");
        return `data:image/svg+xml,${encodeURIComponent(bootstrapSvg(entry))}`;
      }
      if (set === KUBERNETES_SET) {
        const sprite = (await loadKubernetesSprites()).find((candidate) => candidate.name === name);
        if (!sprite) return undefined;
        const [{ decodeZ }, { pngDataUrl }] = await Promise.all([
          import("./render/tupadr3-icons"),
          import("./render/sprite-canvas"),
        ]);
        const levels = decodeZ(sprite.z);
        if (levels.length !== sprite.width * sprite.height) return undefined;
        return pngDataUrl(sprite.width, sprite.height, spriteMaskPixels(levels));
      }
      const entry = await loadTupadr3Entry(set, name);
      if (entry === undefined) return undefined;
      const detail = typeof entry === "string" ? { z: entry } : entry;
      if (detail.z === undefined) return undefined;
      const [{ decodeZ }, { pngDataUrl }] = await Promise.all([
        import("./render/tupadr3-icons"),
        import("./render/sprite-canvas"),
      ]);
      const width = detail.w ?? 48;
      const height = detail.h ?? 48;
      const levels = decodeZ(detail.z);
      if (levels.length !== width * height) return undefined;
      return pngDataUrl(width, height, spriteMaskPixels(levels));
    })().catch(() => undefined);
    previews.set(key, known);
  }
  return known;
}

function IconPreview({ set, name }: { set: string; name: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let current = true;
    void previewUrl(set, name).then((value) => {
      if (current) setUrl(value);
    });
    return () => {
      current = false;
    };
  }, [set, name]);
  const style: CSSProperties | undefined = url
    ? { maskImage: `url(${url})`, WebkitMaskImage: `url(${url})` }
    : undefined;
  return (
    <span className="icon-picker-preview" data-ready={url ? "true" : undefined} style={style} aria-hidden="true" />
  );
}

export function IconPickerDialog({
  source,
  cursorOffset,
  readOnly,
  onInsert,
  onClose,
}: {
  source: string;
  cursorOffset: number;
  readOnly: boolean;
  onInsert(source: string, description: string): boolean;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, onClose);
  const [entries, setEntries] = useState<IconEntry[]>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [set, setSet] = useState("");
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");

  // The indexes (and the Kubernetes sprite file) are loaded when the picker opens, and not before.
  useEffect(() => {
    let current = true;
    Promise.all([
      ...tupadr3SetNames.map((name) => loadTupadr3Index(name).then((index) => iconEntries(name, Object.keys(index)))),
      loadKubernetesSprites().then((sprites) => kubernetesEntries(sprites.map((sprite) => sprite.name))),
      loadBootstrapIndex().then((index) => bootstrapEntries(Object.keys(index))),
    ])
      .then((lists) => {
        if (current) setEntries(lists.flat());
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, []);

  const result = useMemo(() => searchIcons(entries ?? [], query, set, ICON_RESULT_LIMIT), [entries, query, set]);
  const activeIndex = Math.min(active, Math.max(0, result.shown.length - 1));
  const optionId = (entry: IconEntry) => `icon-option-${entry.set}-${entry.name}`;
  const activeEntry = result.shown[activeIndex];

  useEffect(() => {
    if (activeEntry) document.getElementById(optionId(activeEntry))?.scrollIntoView?.({ block: "nearest" });
  }, [activeEntry]);

  const insert = (entry: IconEntry | undefined) => {
    if (!entry || readOnly) return;
    const edit = insertIcon(source, cursorOffset, entry.set, entry.name);
    if (onInsert(edit.source, "Insert icon")) onClose();
    else setError("The icon could not be inserted. Review the source and try again.");
  };

  const keydown = (event: KeyboardEvent) => {
    const last = result.shown.length - 1;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (last < 0) return;
      setActive((event.key === "ArrowDown" ? activeIndex + 1 : activeIndex - 1 + last + 1) % (last + 1));
    } else if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      insert(activeEntry);
    }
  };

  const status = failed
    ? "The icon lists could not be loaded."
    : !entries
      ? "Loading icons…"
      : result.total === 0
        ? "No icons match."
        : result.total > result.shown.length
          ? `Showing ${result.shown.length} of ${result.total} icons. Type more to narrow the list.`
          : `Showing ${result.total} of ${result.total} icons.`;

  return (
    <div className="modal-backdrop">
      <div
        ref={dialog}
        className="task-dialog icon-picker-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Insert icon"
        onKeyDown={keydown}
      >
        <h2>Insert icon</h2>
        <p className="icon-picker-hint">
          Searches the bundled Font Awesome 5, Material, Devicons, Devicon, Kubernetes and Bootstrap icons offline.
          Insert adds the includes and one line of source, and Undo takes them back together. A Kubernetes icon is
          inserted as a rectangle labelled with its sprite, using the unlabeled 25 percent sprite file unless the
          diagram already includes one. A Bootstrap icon is inserted the same way, with !include
          &lt;bootstrap/bootstrap&gt;.
        </p>
        {readOnly && <p role="alert">This diagram is read-only.</p>}
        <div className="icon-picker-controls">
          <label>
            Search icons
            <input
              type="search"
              role="combobox"
              aria-expanded="true"
              aria-controls="icon-picker-results"
              aria-activedescendant={activeEntry ? optionId(activeEntry) : undefined}
              autoComplete="off"
              spellCheck={false}
              data-dialog-autofocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
            />
          </label>
          <label>
            Icon set
            <select
              value={set}
              onChange={(event) => {
                setSet(event.target.value);
                setActive(0);
              }}
            >
              <option value="">All sets</option>
              {tupadr3SetNames.map((name) => (
                <option key={name} value={name}>
                  {TUPADR3_SET_CREDITS[name]?.name ?? name}
                </option>
              ))}
              <option value={KUBERNETES_SET}>Kubernetes</option>
              <option value={BOOTSTRAP_SET}>Bootstrap Icons</option>
            </select>
          </label>
        </div>
        <p role="status" className="icon-picker-status">
          {status}
        </p>
        <ul id="icon-picker-results" className="icon-picker-results" role="listbox" aria-label="Icons">
          {result.shown.map((entry, index) => (
            <li
              key={`${entry.set}/${entry.name}`}
              id={optionId(entry)}
              role="option"
              aria-selected={index === activeIndex}
              aria-label={`${entry.name}, ${entry.set === KUBERNETES_SET ? KUBERNETES_CREDIT : entry.set === BOOTSTRAP_SET ? BOOTSTRAP_CREDIT : (tupadr3Credit(entry.set) ?? entry.set)}`}
              className={index === activeIndex ? "icon-picker-option active" : "icon-picker-option"}
              title={`${entry.name} (${iconMacroName(entry.set, entry.name)})`}
              onClick={() => setActive(index)}
              onDoubleClick={() => insert(entry)}
            >
              <IconPreview set={entry.set} name={entry.name} />
              <span className="icon-picker-name">{entry.name}</span>
              <span className="icon-picker-macro">{iconMacroName(entry.set, entry.name)}</span>
            </li>
          ))}
        </ul>
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button disabled={readOnly || !activeEntry} onClick={() => insert(activeEntry)}>
            {activeEntry ? `Insert ${activeEntry.name}` : "Insert"}
          </button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
