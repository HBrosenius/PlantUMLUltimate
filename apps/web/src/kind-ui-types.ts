import type { ComponentType } from "react";
import type { DiagramKind } from "./model";
import type { StageSelection } from "./stage/stage-selection";
import type { KindAnalysis } from "./kind-analysis-types";
import type { KindWiring } from "./kind-wiring-types";
import type { AppDialog } from "./use-app-dialog";

/**
 * A lazily loaded preview component. `load` is an `import()` thunk, so naming it here never pulls the preview
 * (or its parser) into the main chunk; `name` is the label the loading and error states show.
 */
export type PreviewSlot<P extends object = object> = {
  load: () => Promise<{ default: ComponentType<P> }>;
  name: string;
  /** Set for dialogs and inspectors, which usually render nothing: the loading notice would only flash. */
  silent?: boolean;
};

/** A lazily loaded dialog or inspector component: the same shape as a preview, so one wrapper builds both. */
export type FeatureSlot<P extends object = object> = PreviewSlot<P>;

/** Identity helper that infers the preview's props from the thunk, so callers get a precisely typed slot. */
export function previewSlot<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  name: string,
): PreviewSlot<P> {
  return { load, name };
}

/** As `previewSlot`, for a dialog or inspector chunk. Pass `silent` when it renders nothing while closed. */
export function featureSlot<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  name: string,
  { silent = false }: { silent?: boolean } = {},
): FeatureSlot<P> {
  return silent ? { load, name, silent } : { load, name };
}

/** The named lazy components of one dialog or inspector slot, keyed by role (for example `settings`, `node`). */
export type FeatureSlotGroup = Record<string, FeatureSlot<any>>;

/**
 * What the web UI knows about one diagram kind: preview (C1, PR 4), dialogs and inspector (C1, PR 5). Every slot
 * is either loaders or an explicit decision: `"eager"` means the component is bundled with the main chunk and
 * rendered directly (the gantt UI, the default kind), `"none"` means the kind has no such UI, and
 * `"with-dialogs"` (inspector only) means the inspectors live in the dialogs chunk (the C4, state and mindmap panels).
 */
export type KindUi = {
  // Props differ per kind; the precise type lives on each descriptor, so the registry holds the loose form.
  preview: PreviewSlot<any> | "eager" | "none";
  dialogs: FeatureSlotGroup | "eager" | "none";
  inspector: FeatureSlotGroup | "eager" | "none" | "with-dialogs";
  /** Add menu, command palette, stage dock and ribbon settings as data (C1, PR 6). */
  menus: KindMenus;
  /** Diagnostics, editor language, symbols, AI ranges, bulk operations and the formatter (C1, PR 8). */
  analysis: KindAnalysis;
} & KindWiring;

/**
 * Handlers that are not "open this dialog". An item names one of these ids and the surface that renders it (the Add
 * menu, the command palette, the ribbon) maps the id to the App handler it already has, so the handler bodies stay
 * where they are and the descriptors stay plain data.
 */
export type KindActionId =
  | "closed-day"
  | "project-inspector"
  | "legend-inspector"
  | "reports"
  | "resource-panel"
  | "jira"
  | "sequence-settings"
  | "usecase-settings"
  | "class-settings"
  | "activity-settings"
  | "c4-settings"
  | "state-settings"
  | "mindmap-settings"
  | "wbs-settings"
  | "mindmap-settings-toolbar"
  | "wbs-settings-toolbar"
  | "copy-board";

/** What an item does when chosen: open a dialog, or run a named App handler. */
export type KindAction = { dialog: AppDialog } | { action: KindActionId };

/** Handlers a surface supplies for the items it renders. A missing id makes the item do nothing. */
export type KindActionHandlers = { openDialog(dialog: AppDialog): void } & Partial<Record<KindActionId, () => void>>;

/** Runs an item against the surface's handlers. */
export function runKindAction(item: KindAction, handlers: KindActionHandlers): void {
  if ("dialog" in item) handlers.openDialog(item.dialog);
  else handlers[item.action]?.();
}

/** One Add menu entry. `key` is the Alt+letter shortcut (shown as a hint and as `aria-keyshortcuts`). */
export type AddMenuItem = KindAction & { id: string; label: string; key?: string };

/** One command palette entry. `enabled` overrides the default (Edit commands follow read-only mode). */
export type KindCommand = KindAction & {
  id: string;
  label: string;
  category: string;
  key?: string;
  enabled?: (context: KindCommandContext) => boolean;
};
export type KindCommandContext = { readOnly: boolean; taskCount: number };

/**
 * Per kind, in palette order: `lead` and `plan` carry their own category and follow the common commands' position;
 * `creation` entries are enabled whenever the document is editable.
 */
export type KindCommands = {
  lead: readonly KindCommand[];
  plan: readonly KindCommand[];
  creation: readonly KindCommand[];
};

/** One stage dock add entry; `when` hides it (the Gantt dependency needs two tasks). */
export type StageAddItem = {
  id: string;
  label: string;
  dialog: AppDialog;
  when?: (context: { taskCount: number }) => boolean;
};

export type KindMenus = {
  /** The Add menu and the ribbon Insert group; the shared Icon entry is appended by the menu itself. */
  add: (context: { kind: DiagramKind; stateHasComposite: boolean }) => readonly AddMenuItem[];
  commands: KindCommands;
  stageAdd: readonly StageAddItem[];
  /** The dialog behind the dock's Relate/Arrow action, or `"none"` when the kind has no such action. */
  stageRelate: ((context: { selection: StageSelection | undefined }) => AppDialog) | "none";
  /** The "Diagram settings" handler for the ribbon and for the command palette; undefined means none. */
  settings: { ribbon?: KindActionId; command?: KindActionId };
  /** A kind's own copy command in the File menu, next to "Copy as Markdown". */
  fileCopy?: { label: string; run(): void };
};

/** Identity helper that type-checks one kind's menu data. */
export function kindMenus(menus: KindMenus): KindMenus {
  return menus;
}

const NO_COMMANDS: KindCommands = { lead: [], plan: [], creation: [] };
/** The menus of a kind with no insert tools, commands or dock entries (the generic `plantuml` kind). */
export const NO_KIND_MENUS: KindMenus = {
  add: () => [],
  commands: NO_COMMANDS,
  stageAdd: [],
  stageRelate: "none",
  settings: {},
};
