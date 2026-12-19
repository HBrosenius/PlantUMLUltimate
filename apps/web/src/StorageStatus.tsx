import { memo, useEffect, useRef, useState } from "react";
import type { ProjectRecoveryStatus } from "./projects/use-embedded-project";
import {
  describeStorageHealth,
  refreshStorageEstimate,
  requestPersistentStorage,
  storageNearlyFull,
  useStorageHealth,
} from "./storage-health";

/** How often usage is re-estimated while the editor is open. */
const ESTIMATE_INTERVAL_MS = 60_000;

/** Status-bar indicator for browser storage; warns when recovery data can no longer be saved. */
function StorageStatusView({
  onExplain,
  recoveryStatus,
  encrypted = false,
}: {
  onExplain(message: string): void;
  recoveryStatus?: ProjectRecoveryStatus | undefined;
  encrypted?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", dismiss);
    return () => window.removeEventListener("pointerdown", dismiss);
  }, [open]);
  const health = useStorageHealth();
  useEffect(() => {
    void refreshStorageEstimate();
    const timer = window.setInterval(() => void refreshStorageEstimate(), ESTIMATE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);
  // A failed write usually means the quota changed; refresh the numbers shown in the explanation.
  useEffect(() => {
    if (health.failing.length) void refreshStorageEstimate();
  }, [health.failing.length]);

  const failing = health.failing.length > 0;
  const warning =
    failing ||
    Boolean(health.recoveryRead) ||
    storageNearlyFull(health) ||
    health.workspaceBackend === "memory" ||
    recoveryStatus === "error";
  const description = describeStorageHealth(health);
  const backend =
    health.workspaceBackend === "localstorage"
      ? "Local recovery"
      : health.workspaceBackend === "memory"
        ? "Memory only"
        : "IndexedDB";
  const disabled = encrypted || recoveryStatus === "disabled";
  const label = disabled
    ? "Not autosaved"
    : recoveryStatus === "saving"
      ? "Autosaving…"
      : failing || recoveryStatus === "error"
        ? "Autosave failed"
        : health.recoveryRead
          ? health.recoveryRead === "fallback"
            ? "Restored a backup copy"
            : "Autosave unavailable"
          : health.workspaceBackend === "memory"
            ? "Autosave unavailable"
            : warning
              ? "Browser storage nearly full"
              : recoveryStatus === "current"
                ? "Autosaved in this browser"
                : "Autosaved in this browser";
  return (
    <div
      className="storage-status-root"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`storage-status${warning ? " is-warning" : ""}`}
        title={description}
        aria-label={`${warning && !disabled ? "⚠ " : ""}${label}. Browser storage: ${description}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {warning && !disabled ? "⚠ " : ""}
        {label}
      </button>
      {open && (
        <section className="storage-details" aria-label="Browser autosave details">
          <strong>{label}</strong>
          <p>
            {disabled ? "Encrypted document recovery is disabled. Save a file copy to protect changes." : description}
          </p>
          <p>Storage engine: {backend}. Autosave in this browser is not a saved file.</p>
          {warning && <p>Save a file copy before closing this tab.</p>}
          {!disabled && !health.persisted && (
            <button
              type="button"
              onClick={() => {
                void requestPersistentStorage().then((persisted) =>
                  onExplain(
                    persisted
                      ? "Autosave in this browser is now protected from automatic eviction."
                      : "Persistent storage was not granted. Keep a saved file copy.",
                  ),
                );
              }}
            >
              Protect browser autosave
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          >
            Close details
          </button>
        </section>
      )}
    </div>
  );
}

/** Skips re-rendering while its props are unchanged; callers pass stable handlers. */
export const StorageStatus = memo(StorageStatusView);
