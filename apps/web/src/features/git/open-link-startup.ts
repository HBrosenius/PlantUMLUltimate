import {
  parseOpenLinkFragment,
  setPlantUmlTheme,
  withoutOpenLink,
  type OpenLinkResult,
} from "@plantuml-studio/review-core";
import type { DiagramKind } from "../../model";
import { diagramKindDisplayName, starterSource } from "../../use-workspace-documents";
import type { DocumentSnapshot } from "../../workspace-storage";

let taken: OpenLinkResult | undefined | null = null;

/**
 * An "Open in PlantUML Ultimate" link (B6 R7) arrives as a URL fragment: `#open=github&repo=...&ref=...&path=...`.
 * It is read once, when the app starts, and then taken out of the address bar so a reload does not open it again.
 * Anything else in the fragment (a collaboration link) is left alone. The result is `undefined` when the address
 * holds no open link; a malformed one comes back as `{ ok: false, message }` to show.
 */
export function takeOpenLink(): OpenLinkResult | undefined {
  if (taken !== null) return taken;
  taken = undefined;
  if (typeof window === "undefined") return taken;
  taken = parseOpenLinkFragment(window.location.hash);
  if (taken) window.history.replaceState(window.history.state, "", withoutOpenLink(window.location.href));
  return taken;
}

/** For tests: forget what `takeOpenLink` read. */
export function resetOpenLinkForTests() {
  taken = null;
}

/** Diagram kinds an installed-app shortcut (`/?new=<kind>`) may start. Anything else in the address is ignored. */
export const NEW_DOCUMENT_SHORTCUT_KINDS = ["gantt", "sequence"] as const satisfies readonly DiagramKind[];

type ShortcutTabs = {
  addDocument: (input?: Partial<Omit<DocumentSnapshot, "id">>) => string;
  session: { defaultDiagramTheme: string };
};

/**
 * The web app manifest's shortcuts ("New Gantt", "New Sequence") open `/?new=<kind>`. Called once at startup, it
 * adds a starter document of that kind and takes the parameter out of the address bar so a reload does not add
 * another. Like the chooser, it applies the workspace's default diagram theme. Returns true when it added a document
 * (the caller then skips the start-up chooser).
 */
export function startNewDocumentFromShortcut(tabs: ShortcutTabs): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  const kind = url.searchParams.get("new");
  if (kind === null) return false;
  url.searchParams.delete("new");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  const diagramKind = NEW_DOCUMENT_SHORTCUT_KINDS.find((known) => known === kind);
  if (!diagramKind) return false;
  tabs.addDocument({
    diagramKind,
    source: tabs.session.defaultDiagramTheme
      ? setPlantUmlTheme(starterSource(diagramKind), tabs.session.defaultDiagramTheme)
      : starterSource(diagramKind),
    displayName: `${diagramKindDisplayName(diagramKind)} diagram`,
    fileName: "untitled.pumlu",
    dirty: false,
    cursor: { line: 1, column: 1 },
  });
  return true;
}
