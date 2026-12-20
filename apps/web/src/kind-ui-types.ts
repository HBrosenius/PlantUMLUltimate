import type { ComponentType } from "react";

/**
 * A lazily loaded preview component. `load` is an `import()` thunk, so naming it here never pulls the preview
 * (or its parser) into the main chunk; `name` is the label the loading and error states show.
 */
export type PreviewSlot<P extends object = object> = {
  load: () => Promise<{ default: ComponentType<P> }>;
  name: string;
};

/** Identity helper that infers the preview's props from the thunk, so callers get a precisely typed slot. */
export function previewSlot<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
  name: string,
): PreviewSlot<P> {
  return { load, name };
}

/**
 * What the web UI knows about one diagram kind. Only the preview slot exists so far (C1, PR 4). Every slot is
 * either a loader or an explicit decision: `"eager"` means the component is bundled with the main chunk and
 * rendered directly (the gantt preview, the default kind), `"none"` means the kind has no such UI.
 */
export type KindUi = {
  // Props differ per kind; the precise type lives on each descriptor, so the registry holds the loose form.
  preview: PreviewSlot<any> | "eager" | "none";
};
