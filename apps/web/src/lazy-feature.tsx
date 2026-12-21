import { lazy, Suspense, type ComponentType } from "react";
import { FeatureErrorBoundary } from "./FeatureErrorBoundary";
import type { FeatureSlot } from "./kind-ui-types";

type Loaded<P> = { default: ComponentType<P> };

/**
 * Loads a feature chunk, retrying once before giving up. Every release renames the hashed chunks, so a
 * tab opened before a deploy that first opens Settings or Reports afterwards gets a 404; without this the
 * rejection reaches the root error boundary and replaces the whole editor.
 */
export async function loadFeatureChunk<P extends object>(
  load: () => Promise<Loaded<P>>,
  name: string,
  retryDelayMs = 400,
): Promise<Loaded<P>> {
  try {
    return await load();
  } catch (firstError) {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    try {
      return await load();
    } catch (error) {
      console.error(`Could not load ${name}`, firstError, error);
      return { default: () => <FeatureUnavailable name={name} /> };
    }
  }
}

/** Replaces the feature in place; the editor and the recovery journal are untouched. */
export function FeatureUnavailable({
  name,
  reload = () => window.location.reload(),
}: {
  name: string;
  reload?: () => void;
}) {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return (
    <div role="alert" className="feature-unavailable">
      <p>
        {offline
          ? `${name} could not be loaded because the browser is offline.`
          : `${name} could not be loaded. PlantUML Ultimate may have been updated since this tab was opened.`}{" "}
        Your work is kept in browser recovery and restored after a reload.
      </p>
      <button type="button" className="secondary-action" onClick={reload}>
        Reload editor
      </button>
    </div>
  );
}

/**
 * Keep a feature's loading boundary local to the UI that requested it. `silent` suits wrappers that usually
 * render nothing (closed dialogs and inspectors), where a loading notice would only flash. A render-time throw
 * inside the feature is contained by its own boundary instead of unmounting the editor.
 */
export function lazyFeature<P extends object>(
  load: () => Promise<Loaded<P>>,
  name: string,
  { silent = false }: { silent?: boolean } = {},
) {
  const Feature = lazy(() => loadFeatureChunk(load, name));
  return function DeferredFeature(props: P) {
    return (
      <Suspense fallback={silent ? null : <div role="status">Loading {name}…</div>}>
        <FeatureErrorBoundary name={name}>
          <Feature {...props} />
        </FeatureErrorBoundary>
      </Suspense>
    );
  };
}

/** Wraps a registry slot (preview, dialog or inspector) in the shared Suspense and error boundary. Props stay typed per kind. */
export function lazySlot<P extends object>(slot: FeatureSlot<P>) {
  return lazyFeature<P>(slot.load, slot.name, { silent: slot.silent ?? false });
}
