import { memo } from "react";
export interface FileSaveState {
  documentId: string;
  status: "saving" | "saved" | "downloaded" | "error" | "cancelled";
  message?: string;
  /** Replaces the text of an error status. */
  label?: string;
  /** The file needs its permission again: the status offers Reconnect instead of Retry save. */
  reconnect?: true;
}

function FileSaveStatusView({
  dirty,
  state,
  fileCopy,
  fileName,
  following = false,
  onRetry,
  onReconnect,
}: {
  dirty: boolean;
  fileCopy?: "new" | "file" | "download" | undefined;
  fileName?: string | undefined;
  state?: FileSaveState | undefined;
  /** Edits are written to the file and outside changes are loaded. */
  following?: boolean;
  onRetry(): void;
  onReconnect?(): void;
}) {
  const label =
    state?.status === "saving"
      ? "Saving…"
      : state?.status === "error"
        ? (state.label ?? "Save failed")
        : state?.status === "cancelled"
          ? dirty
            ? "Save cancelled · Unsaved changes"
            : "Save cancelled"
          : dirty
            ? fileCopy === "new"
              ? "Not saved to a file"
              : "Unsaved changes"
            : state?.status === "downloaded"
              ? "Download requested"
              : state?.status === "saved"
                ? fileName
                  ? `Saved to ${fileName}`
                  : "Saved to file"
                : fileCopy === "new"
                  ? "Not saved to a file"
                  : fileCopy === "download"
                    ? "Download requested"
                    : fileCopy === "file"
                      ? fileName
                        ? `Saved to ${fileName}`
                        : "Saved to file"
                      : "No unsaved changes";
  return (
    <span
      className={`file-save-indicator${state?.status === "error" ? " is-warning" : ""}`}
      role="status"
      title={
        state?.message ??
        (following
          ? "Following changes on disk: edits are written to this file and outside changes are loaded."
          : state?.status === "downloaded" || fileCopy === "download"
            ? "A snapshot download was requested. Check your browser downloads for the file."
            : "File saving is separate from browser recovery and collaboration.")
      }
    >
      {following ? `${label} · Following` : label}
      {state?.status === "error" &&
        (state.reconnect ? (
          <button type="button" onClick={onReconnect}>
            Reconnect
          </button>
        ) : (
          <button type="button" onClick={onRetry}>
            Retry save
          </button>
        ))}
    </span>
  );
}

/** Skips re-rendering while its props are unchanged; callers pass stable handlers. */
export const FileSaveStatus = memo(FileSaveStatusView);
