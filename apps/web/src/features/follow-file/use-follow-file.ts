import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { redetectDiagramKind } from "@plantuml-studio/review-core";
import type { FileSaveState } from "../../FileSaveStatus";
import { isPermissionError, writePermission } from "../../document-file-links";
import type { FileSnapshot, WritableFileHandle } from "../../file-service";
import type { DocumentVersionOverride } from "../../use-document-versions";
import type { DocumentSnapshot, DocumentVersionReason } from "../../workspace-storage";
import {
  decodeDiskText,
  encodeDiskText,
  FOLLOW_CHECK_INTERVAL_MS,
  FOLLOW_WRITE_DELAY_MS,
  lineEnding,
  planWrite,
  sameText,
  versionDue,
  withLineEnding,
  type DiskText,
} from "./follow-file";
import { followedDocuments } from "./followed-documents";

type FollowConflict = {
  documentId: string;
  fileName: string;
  baseSource: string;
  localSource: string;
  external: FileSnapshot;
};

type Options = {
  hydrated: boolean;
  tabs: {
    documents: DocumentSnapshot[];
    getDocument: (id: string) => DocumentSnapshot | undefined;
    updateDocumentFormat: (id: string, patch: Partial<DocumentSnapshot>) => void;
  };
  fileHandles: MutableRefObject<Map<string, WritableFileHandle>>;
  fileSnapshots: MutableRefObject<Map<string, FileSnapshot>>;
  externalCheckSnoozedUntil: MutableRefObject<Map<string, number>>;
  /** Documents with a Save or Save as in progress. */
  saving: MutableRefObject<Set<string>>;
  externalConflict: { documentId: string } | undefined;
  raiseConflict: (conflict: FollowConflict) => void;
  recordDocumentVersion: (
    reason: DocumentVersionReason,
    label?: string,
    override?: DocumentVersionOverride,
  ) => Promise<unknown>;
  setFileSaveState: Dispatch<SetStateAction<FileSaveState | undefined>>;
  reportError: (error: unknown) => void;
  /** Called when the browser took back the write permission; the file stops being followed. */
  onPermissionLost?: (id: string) => void;
  reportSuccess: (message: string) => void;
  setInteractionMessage: (message: string) => void;
};

type Failure = { kind: "read" | "write"; message: string };
type Disk = DiskText & { lastModified: number; size: number };

export type FollowFile = {
  /** Whether this tab can follow its file: a standalone plain-text document with a writable handle. */
  available: (id: string) => boolean;
  isFollowing: (id: string) => boolean;
  followingIds: () => string[];
  resume: (id: string) => void;
  toggle: (id: string) => Promise<void>;
  stop: (id: string) => void;
  /** An explicit Save: writes now and records a "saved" version. */
  saveNow: (id: string) => Promise<void>;
  failureState: (id: string) => FileSaveState | undefined;
};

const versionOverride = (document: DocumentSnapshot): DocumentVersionOverride => ({
  historyId: document.historyId,
  source: document.source,
  fileName: document.fileName,
  diagramKind: document.diagramKind,
});

async function readDisk(handle: WritableFileHandle): Promise<Disk> {
  const file = await handle.getFile();
  const decoded = decodeDiskText(new Uint8Array(await file.arrayBuffer()));
  return { ...decoded, lastModified: file.lastModified, size: file.size };
}

/** The dirty flag, or text the file is not known to hold: a flag can be overtaken by a keystroke. */
const unsaved = (document: DocumentSnapshot, lastSeen: string | undefined) =>
  Boolean(document.dirty) || (lastSeen !== undefined && !sameText(document.source, lastSeen));

const snapshotOf = (disk: Disk): FileSnapshot => ({
  source: disk.text,
  lastModified: disk.lastModified,
  size: disk.size,
});

export function useFollowFile(options: Options): FollowFile {
  const latest = useRef(options);
  latest.current = options;
  const [followed, setFollowed] = useState<ReadonlySet<string>>(() => new Set<string>());
  const followedNow = useRef(new Set<string>());
  const [failures, setFailures] = useState<ReadonlyMap<string, Failure>>(() => new Map());
  const failed = useRef(new Map<string, Failure>());
  const timers = useRef(new Map<string, number>());
  const running = useRef(new Map<string, Promise<void>>());
  const seen = useRef(new Map<string, string>());
  const versionedAt = useRef(new Map<string, number>());
  const readFailures = useRef(new Map<string, number>());

  const setFailure = useCallback((id: string, failure: Failure | undefined) => {
    if (failure) failed.current.set(id, failure);
    else if (!failed.current.delete(id)) return;
    setFailures(new Map(failed.current));
  }, []);

  const clearTimer = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const stop = useCallback(
    (id: string) => {
      if (!followedNow.current.delete(id)) return;
      followedDocuments.delete(id);
      clearTimer(id);
      seen.current.delete(id);
      versionedAt.current.delete(id);
      readFailures.current.delete(id);
      setFailure(id, undefined);
      setFollowed(new Set(followedNow.current));
    },
    [clearTimer, setFailure],
  );

  const available = useCallback((id: string) => {
    const { tabs, fileHandles } = latest.current;
    const document = tabs.getDocument(id);
    const handle = fileHandles.current.get(id);
    return Boolean(
      document &&
      !document.native &&
      !document.historyId.startsWith("project-history-") &&
      handle?.createWritable &&
      !/\.pumlu$/i.test(handle.name),
    );
  }, []);

  /** One read or write at a time for each document. */
  const exclusively = useCallback((id: string, task: () => Promise<void>) => {
    const next: Promise<void> = (running.current.get(id) ?? Promise.resolve())
      .then(task)
      .catch((error) => latest.current.reportError(error))
      .finally(() => {
        if (running.current.get(id) === next) running.current.delete(id);
      });
    running.current.set(id, next);
    return next;
  }, []);

  /** Raises the conflict dialog, unless the user asked to be asked later. */
  const conflict = useCallback((document: DocumentSnapshot, lastSeen: string, disk: Disk) => {
    const { externalCheckSnoozedUntil, raiseConflict } = latest.current;
    if ((externalCheckSnoozedUntil.current.get(document.id) ?? 0) > Date.now()) return;
    const ending = lineEnding(disk.text, lastSeen);
    raiseConflict({
      documentId: document.id,
      fileName: document.fileName,
      baseSource: withLineEnding(lastSeen, ending),
      localSource: withLineEnding(document.source, ending),
      external: snapshotOf(disk),
    });
  }, []);

  /** Marks the tab clean if nothing was edited since `captured`, and says whether it did. */
  const markClean = useCallback(
    (captured: DocumentSnapshot) => {
      const { tabs, setFileSaveState } = latest.current;
      const now = tabs.getDocument(captured.id);
      if (!now || now.historyId !== captured.historyId) return false;
      setFailure(captured.id, undefined);
      setFileSaveState((state) => (state?.documentId === captured.id ? undefined : state));
      if ((now.revision ?? 0) !== (captured.revision ?? 0) || now.source !== captured.source) return false;
      if (now.dirty || now.fileCopy !== "file")
        tabs.updateDocumentFormat(captured.id, { dirty: false, fileCopy: "file" });
      return true;
    },
    [setFailure],
  );

  const scheduleRef = useRef<(id: string) => void>(() => undefined);

  /** The safe write: reads the file first and never replaces a change it has not seen. */
  const write = useCallback(
    async (id: string, explicit: boolean): Promise<"saved" | "newer" | "held"> => {
      const { tabs, fileHandles, fileSnapshots, saving, externalConflict } = latest.current;
      const handle = fileHandles.current.get(id);
      const previous = fileSnapshots.current.get(id);
      if (!followedNow.current.has(id) || !handle || !previous || !available(id)) return "held";
      if (externalConflict?.documentId === id) return "held";
      if (!explicit && saving.current.has(id)) return "held";
      const pending = tabs.getDocument(id);
      if (!explicit && !(pending && unsaved(pending, previous.source))) return "held";
      const disk = await readDisk(handle);
      // Captured after the read, so that it holds every edit made while the file was being read.
      const document = tabs.getDocument(id);
      if (!document || fileHandles.current.get(id) !== handle) return "held";
      const plan = planWrite(previous.source, disk.text, document.source);
      if (plan === "conflict") {
        conflict(document, previous.source, disk);
        return "held";
      }
      let written = disk;
      if (plan === "write") {
        const text = withLineEnding(document.source, lineEnding(disk.text, previous.source));
        const writable = await handle.createWritable();
        try {
          await writable.write(encodeDiskText({ text, bom: disk.bom }));
          // Another program may have written while this file was being prepared.
          const now = (await readDisk(handle)).text;
          if (now !== disk.text && now !== text) {
            await writable.abort?.();
            scheduleRef.current(id);
            return "held";
          }
          await writable.close();
        } catch (error) {
          await writable.abort?.().catch(() => undefined);
          throw error;
        }
        const file = await handle.getFile();
        written = { text, bom: disk.bom, lastModified: file.lastModified, size: file.size };
      }
      // Save as may have moved the tab to another file in the meantime.
      if (fileHandles.current.get(id) !== handle) return "held";
      fileSnapshots.current.set(id, snapshotOf(written));
      if (markClean(document)) return "saved";
      scheduleRef.current(id);
      return "newer";
    },
    [available, conflict, markClean],
  );

  /** The browser took the permission back, typically while the tab was in the background. */
  const permissionLost = useCallback(
    (id: string, error: unknown) => {
      if (!isPermissionError(error)) return false;
      latest.current.onPermissionLost?.(id);
      stop(id);
      return true;
    },
    [stop],
  );

  const writeFailed = useCallback(
    (id: string, error: unknown) => {
      if (permissionLost(id, error)) return;
      const reason = error instanceof Error ? error.message : "File could not be written";
      // Reported once; the edits stay, and the next edit or Save tries again.
      if (failed.current.get(id)?.kind !== "write") latest.current.reportError(error);
      setFailure(id, { kind: "write", message: `${reason}. Retry Save or choose Save as…` });
    },
    [permissionLost, setFailure],
  );

  const autoWrite = useCallback(
    (id: string) => {
      clearTimer(id);
      return exclusively(id, async () => {
        try {
          await write(id, false);
        } catch (error) {
          writeFailed(id, error);
        }
      });
    },
    [clearTimer, exclusively, write, writeFailed],
  );

  scheduleRef.current = (id) => {
    clearTimer(id);
    if (!followedNow.current.has(id)) return;
    // A hidden page's timers are slowed down or never run.
    if (document.visibilityState === "hidden") void autoWrite(id);
    else
      timers.current.set(
        id,
        window.setTimeout(() => void autoWrite(id), FOLLOW_WRITE_DELAY_MS),
      );
  };

  const saveNow = useCallback(
    async (id: string) => {
      const handle = latest.current.fileHandles.current.get(id);
      if (!handle) return;
      clearTimer(id);
      const { setFileSaveState, externalCheckSnoozedUntil, reportSuccess, setInteractionMessage } = latest.current;
      try {
        if (!(await writePermission(handle))) throw new Error(`Permission to write ${handle.name} was not given`);
        setFileSaveState({ documentId: id, status: "saving" });
        externalCheckSnoozedUntil.current.delete(id);
        await exclusively(id, async () => {
          try {
            const outcome = await write(id, true);
            const saved = latest.current.tabs.getDocument(id);
            if (outcome === "held" || !saved) return;
            await latest.current.recordDocumentVersion("saved", undefined, versionOverride(saved));
            if (outcome === "saved") {
              setFileSaveState({ documentId: id, status: "saved" });
              reportSuccess(`Saved ${handle.name}`);
            } else setInteractionMessage(`Saved snapshot; newer changes remain unsaved`);
          } catch (error) {
            writeFailed(id, error);
          }
        });
      } catch (error) {
        writeFailed(id, error);
      } finally {
        setFileSaveState((state) => (state?.documentId === id && state.status === "saving" ? undefined : state));
      }
    },
    [clearTimer, exclusively, write, writeFailed],
  );

  const check = useCallback(
    (id: string) =>
      exclusively(id, async () => {
        const { tabs, fileHandles, fileSnapshots, saving, externalConflict } = latest.current;
        const handle = fileHandles.current.get(id);
        const previous = fileSnapshots.current.get(id);
        const before = tabs.getDocument(id);
        if (!followedNow.current.has(id) || !handle || !previous || !before || saving.current.has(id)) return;
        let disk: Disk;
        try {
          disk = await readDisk(handle);
        } catch (error) {
          if (permissionLost(id, error)) return;
          // One failed read is normal while another program is replacing the file.
          const count = (readFailures.current.get(id) ?? 0) + 1;
          readFailures.current.set(id, count);
          if (count === 2 && !failed.current.has(id))
            setFailure(id, {
              kind: "read",
              message: `${error instanceof Error ? error.message : "File could not be read"}. Check the file, then retry Save or choose Save as…`,
            });
          return;
        }
        readFailures.current.delete(id);
        if (failed.current.get(id)?.kind === "read") setFailure(id, undefined);
        const document = tabs.getDocument(id);
        if (!document || fileHandles.current.get(id) !== handle) return;
        if (sameText(disk.text, previous.source)) {
          fileSnapshots.current.set(id, snapshotOf(disk));
          // Edits that had to wait, for a dialog or a kept local version, and have not failed.
          if (unsaved(document, disk.text) && !timers.current.has(id) && !failed.current.has(id) && !externalConflict)
            scheduleRef.current(id);
          return;
        }
        if (sameText(disk.text, document.source)) {
          fileSnapshots.current.set(id, snapshotOf(disk));
          markClean(document);
          return;
        }
        if (unsaved(document, previous.source)) {
          if (externalConflict?.documentId !== id) conflict(document, previous.source, disk);
          return;
        }
        if (versionDue(versionedAt.current.get(id), Date.now())) {
          await latest.current.recordDocumentVersion(
            "before-restore",
            "Before external reload",
            versionOverride(document),
          );
          versionedAt.current.set(id, Date.now());
        }
        const now = tabs.getDocument(id);
        // Edited while the version was recorded: the next check raises the conflict.
        if (!now || unsaved(now, previous.source) || now.source !== document.source) return;
        latest.current.tabs.updateDocumentFormat(id, {
          source: disk.text,
          diagramKind: redetectDiagramKind(now.diagramKind, disk.text),
          dirty: false,
        });
        fileSnapshots.current.set(id, snapshotOf(disk));
      }),
    [conflict, exclusively, markClean, permissionLost, setFailure],
  );

  const start = useCallback((id: string, handle: WritableFileHandle) => {
    followedNow.current.add(id);
    followedDocuments.add(id);
    setFollowed(new Set(followedNow.current));
    latest.current.setInteractionMessage(`Following changes to ${handle.name}`);
  }, []);

  const toggle = useCallback(
    async (id: string) => {
      if (followedNow.current.has(id)) return stop(id);
      const handle = latest.current.fileHandles.current.get(id);
      if (!handle || !available(id)) return;
      try {
        if (!(await writePermission(handle))) {
          latest.current.setInteractionMessage(
            `Not following ${handle.name}: permission to write the file was not given`,
          );
          return;
        }
      } catch (error) {
        latest.current.reportError(error);
        return;
      }
      if (!available(id)) return;
      start(id, handle);
    },
    [available, start, stop],
  );

  /** Goes on following a file after its permission is back. Edits are checked against the file first. */
  const resume = useCallback(
    (id: string) => {
      const handle = latest.current.fileHandles.current.get(id);
      if (handle && !followedNow.current.has(id) && available(id)) start(id, handle);
    },
    [available, start],
  );

  const { documents } = options.tabs;
  useEffect(() => {
    for (const id of followed) {
      const document = documents.find((item) => item.id === id);
      if (!document || !available(id)) {
        stop(id);
        continue;
      }
      const edit = `${document.revision ?? 0}\n${document.source}`;
      if (seen.current.get(id) === edit) continue;
      seen.current.set(id, edit);
      if (unsaved(document, latest.current.fileSnapshots.current.get(id)?.source)) scheduleRef.current(id);
      else clearTimer(id);
    }
  }, [available, clearTimer, documents, followed, stop]);

  const active = options.hydrated && followed.size > 0;
  useEffect(() => {
    if (!active) return;
    const checkAll = () => {
      if (document.visibilityState === "hidden") return;
      for (const id of followedNow.current) if (!running.current.has(id)) void check(id);
    };
    const visibility = () => {
      if (document.visibilityState === "visible") checkAll();
      else for (const id of [...timers.current.keys()]) void autoWrite(id);
    };
    const timer = window.setInterval(checkAll, FOLLOW_CHECK_INTERVAL_MS);
    window.addEventListener("focus", checkAll);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkAll);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [active, autoWrite, check]);

  useEffect(() => {
    const pending = timers.current;
    const ids = followedNow.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      for (const id of ids) followedDocuments.delete(id);
    };
  }, []);

  return useMemo(
    () => ({
      available,
      isFollowing: (id: string) => followedNow.current.has(id),
      followingIds: () => [...followedNow.current],
      resume,
      toggle,
      stop,
      saveNow,
      failureState: (id: string): FileSaveState | undefined => {
        const failure = failures.get(id);
        return (
          failure && {
            documentId: id,
            status: "error",
            message: failure.message,
            ...(failure.kind === "read" ? { label: "Cannot read file" } : {}),
          }
        );
      },
    }),
    // `followed` makes consumers read the setting again after it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [available, resume, toggle, stop, saveNow, failures, followed],
  );
}
