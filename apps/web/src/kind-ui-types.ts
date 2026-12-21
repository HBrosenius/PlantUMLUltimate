import type { ComponentType } from "react";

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
};
