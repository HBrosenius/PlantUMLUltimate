/**
 * Surfaces failures that would otherwise die in the console: a rejected storage write, a renderer
 * that could not restart, a collaboration reconnect that gave up. The app has no telemetry, so the
 * user is the only one who can act on them. Reports go to the interaction notice, not a modal.
 */

const REPEAT_WINDOW_MS = 10_000;
const MAX_MESSAGE_LENGTH = 200;

/** Noise that browsers raise during normal operation and that the user cannot act on. */
const IGNORED = [
  /^ResizeObserver loop/,
  /^Script error\.?$/, // cross-origin scripts give no detail
  /AbortError/, // a superseded fetch or render we cancelled ourselves
  /The operation was aborted/,
  /Failed to fetch dynamically imported module/, // lazy-feature already shows its own notice
  /Importing a module script failed/,
];

export function describeUnhandledError(reason: unknown): string | undefined {
  // DOMException is not an Error in every runtime, and its message ("The user aborted a request.") does not name it.
  if (reason && typeof reason === "object" && "name" in reason && reason.name === "AbortError") return undefined;
  const message =
    reason instanceof Error
      ? reason.message
      : typeof reason === "string"
        ? reason
        : reason && typeof reason === "object" && "message" in reason && typeof reason.message === "string"
          ? reason.message
          : "";
  const trimmed = message.replace(/\s+/g, " ").trim();
  if (!trimmed || IGNORED.some((pattern) => pattern.test(trimmed))) return undefined;
  return trimmed.length > MAX_MESSAGE_LENGTH ? `${trimmed.slice(0, MAX_MESSAGE_LENGTH - 1)}…` : trimmed;
}

export function unhandledErrorNotice(message: string): string {
  return `Something went wrong in the background: ${message} Your work is kept in browser recovery; reload if the editor stops responding.`;
}

/**
 * Installs the global listeners. `report` receives one notice per distinct message per 10 s, so a
 * failure that fires on every keystroke does not flood the status bar. Returns the uninstall function.
 */
export function installUnhandledErrorReporting(
  report: (notice: string) => void,
  target: Pick<Window, "addEventListener" | "removeEventListener"> = window,
  now: () => number = () => Date.now(),
): () => void {
  const recent = new Map<string, number>();
  const surface = (reason: unknown) => {
    const message = describeUnhandledError(reason);
    if (!message) return;
    const time = now();
    const last = recent.get(message);
    if (last !== undefined && time - last < REPEAT_WINDOW_MS) return;
    recent.set(message, time);
    if (recent.size > 50) recent.delete(recent.keys().next().value!);
    report(unhandledErrorNotice(message.endsWith(".") ? message : `${message}.`));
  };
  const onError = (event: ErrorEvent) => surface(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => surface(event.reason);
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}
