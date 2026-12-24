import { importedDiagramKind } from "./import-source";
import { rememberRecentFile } from "./recent-files";
import {
  hasWritePermission,
  isPermissionError,
  loadDocumentFileLinks,
  saveDocumentFileLinks,
  writePermission,
  type DocumentFileLink,
} from "./document-file-links";
import { reportLaunchFailure, withMermaidImport } from "./mermaid-events";
import { closeStartScreen } from "./close-start-screen";
import type { FileSaveState } from "./FileSaveStatus";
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
import { redetectDiagramKind, reclassifyStoredKind } from "@plantuml-studio/review-core";
import { useFollowFile } from "./features/follow-file/use-follow-file";
import {
  decodeDocument,
  encodeDocument,
  sha256,
  DocumentFormatError,
  type DecodedDocument,
  type UnlockedDocumentKey,
} from "@plantuml-studio/document-format";
import {
  openDocumentFile,
  readDocumentBytes,
  readFileSnapshot,
  registerDocumentLaunchConsumer,
  savePortableDocumentAs,
  writeDocumentBytes,
  type FileSnapshot,
  type OpenedDocument,
  type OpenedFileBytes,
  type WritableFileHandle,
} from "./file-service";
import { assemblePortableDocument } from "./document-format/portable-document";
import { validForecastTimeZone } from "./forecast-date";
import { mapPortableHistoryToLocal } from "./document-format/history-mapping";
import { documentKey, forgetDocumentKey, rememberDocumentKey } from "./document-format/document-keys";
import type { DocumentVersionOverride } from "./use-document-versions";
import {
  enableMemoryOnlyHistory,
  disableMemoryOnlyHistory,
  importDocumentVersions,
  loadDocumentVersions,
  removePersistedDocument,
  allowPlaintextPersistence,
  isPersistableDocument,
  workspaceRecoveryScope,
  type DocumentSnapshot,
  type DocumentVersionReason,
  type WorkspaceSnapshot,
} from "./workspace-storage";

export type ExternalFileConflict = {
  documentId: string;
  fileName: string;
  baseSource: string;
  localSource: string;
  external: FileSnapshot;
  native?: true;
  decodedNative?: DecodedDocument;
};

type TabControls = {
  activeId: string;
  documents: DocumentSnapshot[];
  addDocument: (input?: Partial<Omit<DocumentSnapshot, "id">>) => string;
  setDocumentHistoryId: (id: string, historyId: string) => void;
  setDocumentBaselineVersionId: (id: string, baselineVersionId?: string) => void;
  updateDocumentFormat: (id: string, patch: Partial<DocumentSnapshot>) => void;
  getDocument: (id: string) => DocumentSnapshot | undefined;
  replaceDocumentFromFile: (
    id: string,
    input: Pick<DocumentSnapshot, "source" | "fileName" | "diagramKind">,
    dirty?: boolean,
  ) => void;
};

type UseDocumentFilesOptions = {
  hydrated: boolean;
  workspace: WorkspaceSnapshot;
  setWorkspace: Dispatch<SetStateAction<WorkspaceSnapshot>>;
  tabs: TabControls;
  fileHandles: MutableRefObject<Map<string, WritableFileHandle>>;
  fileSnapshots: MutableRefObject<Map<string, FileSnapshot>>;
  externalCheckSnoozedUntil: MutableRefObject<Map<string, number>>;
  recordDocumentVersion: (
    reason: DocumentVersionReason,
    label?: string,
    override?: DocumentVersionOverride,
  ) => Promise<unknown>;
  refreshHistoryControls: () => void;
  resetSelection: () => void;
  reportError: (error: unknown) => void;
  setInteractionMessage: Dispatch<SetStateAction<string | undefined>>;
  notifySuccess?: (message: string) => void;
  onProjectLaunch?: (opened: OpenedFileBytes) => Promise<boolean>;
  /** A launched file opened, so the start screen must not stay in front of it. */
  closeNewDocumentDialog?: () => void;
};

export function externalFileChanged(previous: FileSnapshot | undefined, external: FileSnapshot) {
  return Boolean(
    previous &&
    (previous.rawDigest && external.rawDigest
      ? previous.rawDigest !== external.rawDigest
      : external.source !== previous.source),
  );
}

async function nativeSnapshot(bytes: Uint8Array, source: string, lastModified: number): Promise<FileSnapshot> {
  return { source, lastModified, size: bytes.byteLength, rawDigest: await sha256(bytes), native: true };
}

export async function readExternalFileSnapshot(
  handle: WritableFileHandle,
  previous: FileSnapshot,
  unlockedKey?: UnlockedDocumentKey,
): Promise<{ snapshot: FileSnapshot; decodedNative?: DecodedDocument }> {
  if (!previous.native) return { snapshot: await readFileSnapshot(handle) };
  const opened = await readDocumentBytes(handle);
  if (opened.kind !== "native") throw new Error("The external file is no longer a portable PlantUML document");
  const rawDigest = await sha256(opened.bytes);
  if (rawDigest === previous.rawDigest)
    return {
      snapshot: {
        source: previous.source,
        lastModified: opened.lastModified,
        size: opened.size,
        rawDigest,
        native: true,
      },
    };
  const decoded = await decodeDocument(opened.bytes, unlockedKey ? { unlockedKey } : {});
  return {
    snapshot: await nativeSnapshot(opened.bytes, decoded.document.current.source, opened.lastModified),
    decodedNative: decoded,
  };
}

export function useDocumentFiles({
  hydrated,
  workspace,
  tabs,
  fileHandles,
  fileSnapshots,
  externalCheckSnoozedUntil,
  recordDocumentVersion,
  refreshHistoryControls,
  resetSelection,
  reportError,
  setInteractionMessage,
  notifySuccess,
  onProjectLaunch,
  closeNewDocumentDialog,
}: UseDocumentFilesOptions) {
  const reportSuccess = notifySuccess ?? setInteractionMessage;
  const [externalConflict, setExternalConflict] = useState<ExternalFileConflict>();
  const checkingExternalFiles = useRef(false);
  const saving = useRef(new Set<string>());
  /** Tabs whose file is known but whose permission has to be given again with a click. */
  const needsReconnect = useRef(new Set<string>());
  const [reconnectIds, setReconnectIds] = useState<ReadonlySet<string>>(() => new Set());
  /** Tabs that were followed when their permission went, and are followed again after a reconnect. */
  const wasFollowing = useRef(new Set<string>());
  const linksRestored = useRef(false);
  const markReconnect = useCallback((id: string, needed: boolean) => {
    if (needed === needsReconnect.current.has(id)) return;
    if (needed) needsReconnect.current.add(id);
    else needsReconnect.current.delete(id);
    setReconnectIds(new Set(needsReconnect.current));
  }, []);
  const [fileSaveState, setFileSaveState] = useState<FileSaveState>();
  const latestTabs = useRef(tabs);
  latestTabs.current = tabs;
  const stillOwned = (captured: DocumentSnapshot) =>
    latestTabs.current.getDocument(captured.id)?.historyId === captured.historyId;

  const raiseFollowConflict = useCallback(
    (conflict: ExternalFileConflict) => setExternalConflict((current) => current ?? conflict),
    [],
  );
  const follow = useFollowFile({
    hydrated,
    tabs,
    fileHandles,
    fileSnapshots,
    externalCheckSnoozedUntil,
    saving,
    externalConflict,
    raiseConflict: raiseFollowConflict,
    recordDocumentVersion,
    setFileSaveState,
    reportError,
    onPermissionLost: (id) => {
      wasFollowing.current.add(id);
      markReconnect(id, true);
      const name = fileHandles.current.get(id)?.name ?? "The file";
      setInteractionMessage(`Access to ${name} was lost. Choose Reconnect to continue.`);
    },
    reportSuccess,
    setInteractionMessage,
  });

  const latestFollow = useRef(follow);
  latestFollow.current = follow;

  /** Asks for the permission again. Must run from a click. */
  const reconnect = useCallback(
    async (id: string) => {
      const handle = fileHandles.current.get(id);
      if (!handle) return;
      try {
        if (!(await writePermission(handle))) {
          setInteractionMessage(`Permission to write ${handle.name} was not given`);
          return;
        }
      } catch (error) {
        reportError(error);
        return;
      }
      markReconnect(id, false);
      if (wasFollowing.current.delete(id)) follow.resume(id);
      else setInteractionMessage(`Reconnected ${handle.name}`);
    },
    [fileHandles, follow, markReconnect, reportError, setInteractionMessage],
  );

  const addOpenedDocument = useCallback(
    async (opened: OpenedDocument | undefined) => {
      if (!opened) return;
      const historyId = `history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const diagramKind = opened.diagramKind ?? importedDiagramKind(opened.source);
      await recordDocumentVersion("opened", "Opened file", {
        historyId,
        source: opened.source,
        fileName: opened.fileName,
        diagramKind,
      });
      const id = tabs.addDocument({
        historyId,
        diagramKind,
        source: opened.source,
        fileName: opened.fileName,
        dirty: Boolean(opened.importedSource),
        fileCopy: opened.importedSource ? "new" : "file",
        cursor: { line: 1, column: 1 },
        ...(opened.githubOrigin ? { githubOrigin: opened.githubOrigin } : {}),
      });
      if (opened.handle) {
        fileHandles.current.set(id, opened.handle);
        fileSnapshots.current.set(id, {
          source: opened.source,
          lastModified: opened.lastModified ?? 0,
          size: opened.size ?? new Blob([opened.source]).size,
        });
      }
      refreshHistoryControls();
      resetSelection();
      reportSuccess(`Opened ${opened.fileName}`);
    },
    [fileHandles, fileSnapshots, recordDocumentVersion, refreshHistoryControls, resetSelection, reportSuccess, tabs],
  );

  const addOpenedFile = useCallback(
    async (opened: Awaited<ReturnType<typeof openDocumentFile>>) => {
      if (!opened) return false;
      if (opened.kind === "legacy") {
        await addOpenedDocument({
          source: opened.source!,
          ...(opened.importedSource ? { importedSource: true } : {}),
          fileName: opened.fileName,
          ...(opened.handle ? { handle: opened.handle } : {}),
          ...(opened.githubOrigin ? { githubOrigin: opened.githubOrigin } : {}),
          ...(opened.diagramKind ? { diagramKind: opened.diagramKind } : {}),
          lastModified: opened.lastModified,
          size: opened.size,
        });
        if (!opened.importedSource)
          await rememberRecentFile(opened.fileName, opened.handle, "diagram").catch(() => undefined);
        return true;
      }
      let decoded;
      try {
        decoded = await decodeDocument(opened.bytes);
      } catch (error) {
        if (!(error instanceof DocumentFormatError) || error.code !== "password-required") throw error;
        const password = window.prompt("This document is encrypted. Enter its password:");
        if (password === null) return false;
        decoded = await decodeDocument(opened.bytes, { password });
      }
      const mapped = mapPortableHistoryToLocal(
        decoded.document.versions,
        decoded.contents,
        opened.fileName,
        decoded.document.current.baselineVersionId,
      );
      const encrypted = Boolean(decoded.unlockedKey);
      if (encrypted) await enableMemoryOnlyHistory(mapped.historyId);
      await importDocumentVersions(mapped.versions);
      const snapshot = opened.handle
        ? await nativeSnapshot(opened.bytes, decoded.document.current.source, opened.lastModified)
        : undefined;
      const id = tabs.addDocument({
        historyId: mapped.historyId,
        source: decoded.document.current.source,
        diagramKind: reclassifyStoredKind(decoded.document.current.diagramKind, decoded.document.current.source),
        fileName: opened.fileName,
        dirty: false,
        fileCopy: "file",
        cursor: { line: 1, column: 1 },
        portableDocumentId: decoded.document.documentId,
        native: true,
        encrypted,
        compression: decoded.compression,
        historyMaxVersions: decoded.document.historyPolicy.maxVersions,
        historyMaxLogicalBytes: decoded.document.historyPolicy.maxLogicalBytes,
        resourceCapacities: decoded.document.settings.resourceCapacities,
        reportingHistory: decoded.document.settings.reportingHistory,
        progressForecast: decoded.document.settings.progressForecast,
        deliveryScenarios: decoded.document.settings.deliveryScenarios ?? [],
        ...(mapped.baselineVersionId ? { baselineVersionId: mapped.baselineVersionId } : {}),
      });
      if (decoded.unlockedKey) rememberDocumentKey(id, decoded.unlockedKey);
      if (opened.handle) {
        fileHandles.current.set(id, opened.handle);
        fileSnapshots.current.set(id, snapshot!);
      }
      refreshHistoryControls();
      resetSelection();
      reportSuccess(`Opened ${opened.fileName}${encrypted ? " (encrypted)" : ""}`);
      await rememberRecentFile(opened.fileName, opened.handle, "diagram").catch(() => undefined);
      return true;
    },
    [addOpenedDocument, fileHandles, fileSnapshots, refreshHistoryControls, resetSelection, reportSuccess, tabs],
  );

  const openDocument = useCallback(async () => {
    try {
      await addOpenedFile(await openDocumentFile());
    } catch (error) {
      reportError(error);
    }
  }, [addOpenedFile, reportError]);

  useEffect(() => {
    if (!hydrated) return;
    registerDocumentLaunchConsumer(
      async (opened) => {
        // A native file ends with the project handler: after a cancel or a failure it is not tried again here.
        const claimed = onProjectLaunch && opened.kind !== "legacy";
        if ((await onProjectLaunch?.(opened)) || (!claimed && (await addOpenedFile(opened))))
          closeStartScreen(closeNewDocumentDialog);
      },
      reportLaunchFailure,
      (handle) => withMermaidImport((module) => module.openMermaidFile(handle, addOpenedFile)),
    );
  }, [addOpenedFile, closeNewDocumentDialog, hydrated, onProjectLaunch]);

  const saveDocumentAs = useCallback(async () => {
    const active = tabs.getDocument(tabs.activeId);
    if (!active || saving.current.has(active.id)) return;
    saving.current.add(active.id);
    setFileSaveState({ documentId: active.id, status: "saving" });
    try {
      const capturedRevision = active.revision ?? 0;
      await recordDocumentVersion("saved", "Saved portable document");
      const portable = await assemblePortableDocument(
        { ...active, source: workspace.source, fileName: workspace.fileName },
        await loadDocumentVersions(active.historyId),
      );
      const unlockedKey = documentKey(active.id);
      const encoded = await encodeDocument(portable, {
        compression: active.compression ?? "gzip",
        ...(unlockedKey ? { unlockedKey } : {}),
      });
      const saved = await savePortableDocumentAs(encoded.bytes, workspace.fileName);
      if (!stillOwned(active)) return;
      if (!saved) {
        setFileSaveState({ documentId: active.id, status: "cancelled" });
        return;
      }
      if (saved.handle) fileHandles.current.set(active.id, saved.handle);
      else fileHandles.current.delete(active.id);
      if (saved.handle) {
        fileSnapshots.current.set(
          active.id,
          await nativeSnapshot(encoded.bytes, workspace.source, (await saved.handle.getFile()).lastModified),
        );
      } else fileSnapshots.current.delete(active.id);
      tabs.updateDocumentFormat(active.id, {
        portableDocumentId: portable.documentId,
        fileCopy: saved.downloaded ? "download" : "file",
        native: true,
        fileName: saved.fileName,
      });
      const clean = (latestTabs.current.getDocument(active.id)?.revision ?? 0) === capturedRevision;
      latestTabs.current.updateDocumentFormat(active.id, {
        fileName: saved.fileName,
        ...(clean ? { dirty: false } : {}),
      });
      setFileSaveState({ documentId: active.id, status: saved.downloaded ? "downloaded" : "saved" });
      (clean ? reportSuccess : setInteractionMessage)(
        clean
          ? saved.downloaded
            ? `Downloaded snapshot ${saved.fileName}`
            : `Saved ${saved.fileName}`
          : `Saved snapshot ${saved.fileName}; newer changes remain unsaved`,
      );
    } catch (error) {
      if (stillOwned(active))
        setFileSaveState({
          documentId: active.id,
          status: error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "error",
          message: `${error instanceof Error ? error.message : "File could not be written"}. Retry Save or choose Save as…`,
        });
      reportError(error);
    } finally {
      saving.current.delete(active.id);
      setFileSaveState((current) =>
        current?.documentId === active.id && current.status === "saving"
          ? { documentId: active.id, status: "cancelled" }
          : current,
      );
    }
  }, [
    fileHandles,
    fileSnapshots,
    recordDocumentVersion,
    reportError,
    reportSuccess,
    setInteractionMessage,
    tabs,
    workspace.fileName,
    workspace.source,
  ]);

  const saveDocument = useCallback(async () => {
    const active = tabs.getDocument(tabs.activeId);
    if (active && follow.isFollowing(active.id)) return follow.saveNow(active.id);
    if (!active?.native) return saveDocumentAs();
    const handle = fileHandles.current.get(active.id);
    if (!handle) return saveDocumentAs();
    if (saving.current.has(active.id)) return;
    // Save is a click, so this is where a lapsed permission can be asked for again.
    if (needsReconnect.current.has(active.id)) {
      await reconnect(active.id);
      if (needsReconnect.current.has(active.id)) return;
    }
    saving.current.add(active.id);
    setFileSaveState({ documentId: active.id, status: "saving" });
    try {
      const capturedRevision = active.revision ?? 0;
      const previous = fileSnapshots.current.get(active.id);
      if (previous?.rawDigest) {
        const observed = await readDocumentBytes(handle);
        const observedDigest = await sha256(observed.bytes);
        if (observedDigest !== previous.rawDigest) {
          const unlockedKey = documentKey(active.id);
          const decoded = await decodeDocument(observed.bytes, unlockedKey ? { unlockedKey } : {});
          setFileSaveState({
            documentId: active.id,
            status: "error",
            message: "The file changed externally. Review the changes before retrying Save.",
          });
          setExternalConflict({
            documentId: active.id,
            fileName: active.fileName,
            baseSource: previous.source,
            localSource: workspace.source,
            external: await nativeSnapshot(observed.bytes, decoded.document.current.source, observed.lastModified),
            native: true,
            decodedNative: decoded,
          });
          return;
        }
      }
      await recordDocumentVersion("saved");
      const portable = await assemblePortableDocument(
        { ...active, source: workspace.source, fileName: handle.name },
        await loadDocumentVersions(active.historyId),
      );
      const unlockedKey = documentKey(active.id);
      const encoded = await encodeDocument(portable, {
        compression: active.compression ?? "gzip",
        ...(unlockedKey ? { unlockedKey } : {}),
      });
      await writeDocumentBytes(handle, encoded.bytes);
      fileSnapshots.current.set(
        active.id,
        await nativeSnapshot(encoded.bytes, workspace.source, (await handle.getFile()).lastModified),
      );
      if (!stillOwned(active)) return;
      const clean = (latestTabs.current.getDocument(active.id)?.revision ?? 0) === capturedRevision;
      latestTabs.current.updateDocumentFormat(active.id, {
        fileName: handle.name,
        fileCopy: "file",
        ...(clean ? { dirty: false } : {}),
      });
      setFileSaveState({ documentId: active.id, status: "saved" });
      (clean ? reportSuccess : setInteractionMessage)(
        clean ? `Saved ${handle.name}` : `Saved snapshot; newer changes remain unsaved`,
      );
    } catch (error) {
      if (stillOwned(active))
        setFileSaveState({
          documentId: active.id,
          status: error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "error",
          message: `${error instanceof Error ? error.message : "File could not be written"}. Retry Save or choose Save as…`,
        });
      reportError(error);
    } finally {
      saving.current.delete(active.id);
      setFileSaveState((current) =>
        current?.documentId === active.id && current.status === "saving"
          ? { documentId: active.id, status: "cancelled" }
          : current,
      );
    }
  }, [
    fileHandles,
    fileSnapshots,
    follow,
    reconnect,
    recordDocumentVersion,
    reportError,
    saveDocumentAs,
    reportSuccess,
    setInteractionMessage,
    tabs,
    workspace.source,
  ]);

  const configureDocumentFormat = useCallback(
    async (settings: {
      compression: "gzip" | "none";
      encrypted: boolean;
      password?: string;
      maxVersions: number;
      maxLogicalMiB: number;
      forecastTimeZone?: string;
    }) => {
      const active = tabs.getDocument(tabs.activeId);
      if (!active) return;
      if (saving.current.has(active.id)) throw new Error("A save is already in progress for this document");
      saving.current.add(active.id);
      try {
        if (settings.forecastTimeZone !== undefined && !validForecastTimeZone(settings.forecastTimeZone))
          throw new Error("Enter a valid forecast time zone");
        const patch: Partial<DocumentSnapshot> = {
          compression: settings.compression,
          historyMaxVersions: Math.min(500, Math.max(10, settings.maxVersions)),
          historyMaxLogicalBytes: Math.min(64, Math.max(1, settings.maxLogicalMiB)) * 1024 * 1024,
          dirty: true,
          revision: (active.revision ?? 0) + 1,
          ...(settings.forecastTimeZone !== undefined && active.progressForecast
            ? { progressForecast: { ...active.progressForecast, timeZone: settings.forecastTimeZone } }
            : {}),
        };
        if (!settings.encrypted && active.encrypted) {
          await disableMemoryOnlyHistory(active.historyId);
          allowPlaintextPersistence(active.id);
          forgetDocumentKey(active.id);
          tabs.updateDocumentFormat(active.id, { ...patch, encrypted: false });
          setInteractionMessage("Password protection disabled; save to write an unencrypted file");
          return;
        }
        if (settings.encrypted && (!active.encrypted || settings.password)) {
          if (!settings.password) throw new Error("A password is required to enable protection");
          const next = { ...active, ...patch, source: workspace.source };
          const portable = await assemblePortableDocument(next, await loadDocumentVersions(active.historyId));
          const encoded = await encodeDocument(portable, {
            compression: settings.compression,
            password: settings.password,
          });
          const existingHandle = active.native ? fileHandles.current.get(active.id) : undefined;
          let fileName = active.fileName;
          let fileCopy = existingHandle ? ("file" as const) : active.fileCopy;
          let handle = existingHandle;
          if (existingHandle) await writeDocumentBytes(existingHandle, encoded.bytes);
          else {
            const saved = await savePortableDocumentAs(encoded.bytes, active.fileName);
            if (!saved) return;
            fileName = saved.fileName;
            fileCopy = saved.downloaded ? "download" : "file";
            handle = saved.handle;
          }
          await removePersistedDocument(active.id);
          await enableMemoryOnlyHistory(active.historyId);
          rememberDocumentKey(active.id, encoded.unlockedKey!);
          if (handle) {
            fileHandles.current.set(active.id, handle);
            fileSnapshots.current.set(
              active.id,
              await nativeSnapshot(encoded.bytes, workspace.source, (await handle.getFile()).lastModified),
            );
          }
          if (!stillOwned(active)) return;
          const latest = latestTabs.current.getDocument(active.id)!;
          const clean = latest.revision === active.revision;
          tabs.updateDocumentFormat(active.id, {
            ...patch,
            revision: (latest.revision ?? 0) + 1,
            portableDocumentId: portable.documentId,
            native: true,
            encrypted: true,
            fileName,
            fileCopy,
            dirty: !clean,
          });
          setInteractionMessage("Saved password-protected document");
          return;
        }
        tabs.updateDocumentFormat(active.id, patch);
        setInteractionMessage("Document settings changed; save to apply them");
      } finally {
        saving.current.delete(active.id);
      }
    },
    [fileHandles, fileSnapshots, setInteractionMessage, tabs, workspace.source],
  );

  const checkExternalFiles = useCallback(async () => {
    if (checkingExternalFiles.current || document.visibilityState === "hidden") return;
    checkingExternalFiles.current = true;
    try {
      for (const [documentId, handle] of fileHandles.current) {
        const previous = fileSnapshots.current.get(documentId);
        // A followed file has its own, faster check that takes turns with its writes.
        if (!previous || follow.isFollowing(documentId)) continue;
        if (!latestTabs.current.getDocument(documentId)) continue;
        if (needsReconnect.current.has(documentId)) {
          // Another click, such as turning Follow on, may have given the permission back.
          if (!(await hasWritePermission(handle))) continue;
          markReconnect(documentId, false);
        }
        let externalResult: Awaited<ReturnType<typeof readExternalFileSnapshot>>;
        try {
          externalResult = await readExternalFileSnapshot(handle, previous, documentKey(documentId));
        } catch (error) {
          // The browser took the permission back, typically while the tab was in the background.
          if (!isPermissionError(error)) throw error;
          markReconnect(documentId, true);
          setInteractionMessage(`Access to ${handle.name} was lost. Choose Reconnect to continue.`);
          continue;
        }
        const external = externalResult.snapshot;
        // Read after the await: edits made while the file was being read must count as dirty.
        const documentSnapshot = latestTabs.current.getDocument(documentId);
        // Following may have started, or a save finished, while the file was being read.
        if (!documentSnapshot || follow.isFollowing(documentId)) continue;
        if (fileSnapshots.current.get(documentId) !== previous) continue;
        if (!externalFileChanged(previous, external)) {
          fileSnapshots.current.set(documentId, external);
          continue;
        }
        if (documentSnapshot.dirty) {
          if ((externalCheckSnoozedUntil.current.get(documentId) ?? 0) > Date.now()) continue;
          setExternalConflict(
            (current) =>
              current ?? {
                documentId,
                fileName: documentSnapshot.fileName,
                baseSource: previous.source,
                localSource: documentSnapshot.source,
                external,
                ...(externalResult.decodedNative
                  ? { native: true as const, decodedNative: externalResult.decodedNative }
                  : {}),
              },
          );
          continue;
        }
        await recordDocumentVersion("before-restore", "Before external reload", {
          historyId: documentSnapshot.historyId,
          source: documentSnapshot.source,
          fileName: documentSnapshot.fileName,
          diagramKind: documentSnapshot.diagramKind,
        });
        if (externalResult.decodedNative) {
          const decoded = externalResult.decodedNative;
          const mapped = mapPortableHistoryToLocal(
            decoded.document.versions,
            decoded.contents,
            handle.name,
            decoded.document.current.baselineVersionId,
          );
          if (decoded.unlockedKey) await enableMemoryOnlyHistory(mapped.historyId);
          await importDocumentVersions(mapped.versions);
          tabs.setDocumentHistoryId(documentId, mapped.historyId);
          tabs.setDocumentBaselineVersionId(documentId, mapped.baselineVersionId);
          tabs.updateDocumentFormat(documentId, {
            source: decoded.document.current.source,
            diagramKind: reclassifyStoredKind(decoded.document.current.diagramKind, decoded.document.current.source),
            portableDocumentId: decoded.document.documentId,
            compression: decoded.compression,
            encrypted: Boolean(decoded.unlockedKey),
            resourceCapacities: decoded.document.settings.resourceCapacities,
            reportingHistory: decoded.document.settings.reportingHistory,
            progressForecast: decoded.document.settings.progressForecast,
            deliveryScenarios: decoded.document.settings.deliveryScenarios ?? [],
            dirty: false,
          });
          if (decoded.unlockedKey) rememberDocumentKey(documentId, decoded.unlockedKey);
          fileSnapshots.current.set(documentId, external);
          setInteractionMessage(`Reloaded external portable document ${handle.name}`);
          continue;
        }
        tabs.replaceDocumentFromFile(documentId, {
          source: external.source,
          fileName: handle.name,
          diagramKind: redetectDiagramKind(tabs.getDocument(documentId)?.diagramKind, external.source),
        });
        fileSnapshots.current.set(documentId, external);
        setInteractionMessage(`Reloaded external changes from ${handle.name}`);
      }
    } catch (error) {
      reportError(error);
    } finally {
      checkingExternalFiles.current = false;
    }
  }, [
    externalCheckSnoozedUntil,
    fileHandles,
    fileSnapshots,
    follow,
    markReconnect,
    recordDocumentVersion,
    reportError,
    setInteractionMessage,
    tabs,
  ]);

  useEffect(() => {
    if (!hydrated) return;
    const checkWhenVisible = () => {
      if (document.visibilityState === "visible") void checkExternalFiles();
    };
    const timer = window.setInterval(() => void checkExternalFiles(), 5_000);
    window.addEventListener("focus", checkWhenVisible);
    document.addEventListener("visibilitychange", checkWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkWhenVisible);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, [checkExternalFiles, hydrated]);

  const persistLinks = useCallback(() => {
    if (!linksRestored.current) return;
    const links = new Map<string, DocumentFileLink>();
    const followedIds = new Set(latestFollow.current.followingIds());
    for (const [id, handle] of fileHandles.current) {
      const document = latestTabs.current.getDocument(id);
      // Nothing of a document that is kept out of browser storage, such as an encrypted one, is stored.
      if (!document || !isPersistableDocument(document)) continue;
      links.set(id, {
        handle,
        snapshot: fileSnapshots.current.get(id),
        following: followedIds.has(id) || wasFollowing.current.has(id),
      });
    }
    return saveDocumentFileLinks(workspaceRecoveryScope(), links);
  }, [fileHandles, fileSnapshots]);

  // A reloaded tab, such as one the browser discarded in the background, gets its files back.
  useEffect(() => {
    if (!hydrated || linksRestored.current) return;
    let cancelled = false;
    void loadDocumentFileLinks(workspaceRecoveryScope()).then(async (links) => {
      if (cancelled) return;
      const lapsed: string[] = [];
      for (const [id, link] of links) {
        const document = latestTabs.current.getDocument(id);
        if (!document || !isPersistableDocument(document) || fileHandles.current.has(id)) continue;
        fileHandles.current.set(id, link.handle);
        if (link.snapshot) fileSnapshots.current.set(id, link.snapshot);
        if (await hasWritePermission(link.handle)) {
          if (link.following) latestFollow.current.resume(id);
        } else {
          if (link.following) wasFollowing.current.add(id);
          markReconnect(id, true);
          lapsed.push(document.fileName);
        }
      }
      linksRestored.current = true;
      if (lapsed.length > 0)
        setInteractionMessage(
          `${lapsed.join(", ")} ${lapsed.length === 1 ? "needs" : "need"} to be reconnected. Choose Reconnect to allow access.`,
        );
      void persistLinks();
    });
    return () => {
      cancelled = true;
    };
  }, [fileHandles, fileSnapshots, hydrated, markReconnect, persistLinks, setInteractionMessage]);

  useEffect(() => {
    if (!hydrated) return;
    const persistWhenLeaving = () => {
      if (document.visibilityState === "hidden") void persistLinks();
    };
    document.addEventListener("visibilitychange", persistWhenLeaving);
    const persistNow = () => void persistLinks();
    window.addEventListener("pagehide", persistNow);
    return () => {
      document.removeEventListener("visibilitychange", persistWhenLeaving);
      window.removeEventListener("pagehide", persistNow);
    };
  }, [hydrated, persistLinks]);

  const dismissExternalConflict = useCallback(() => {
    if (externalConflict) externalCheckSnoozedUntil.current.set(externalConflict.documentId, Date.now() + 60_000);
    setExternalConflict(undefined);
  }, [externalCheckSnoozedUntil, externalConflict]);

  const keepLocalExternalConflict = useCallback(() => {
    if (!externalConflict) return;
    if (externalConflict.native) {
      setExternalConflict(undefined);
      void saveDocumentAs();
      return;
    }
    fileSnapshots.current.set(externalConflict.documentId, externalConflict.external);
    externalCheckSnoozedUntil.current.delete(externalConflict.documentId);
    setExternalConflict(undefined);
    setInteractionMessage(`Kept local changes for ${externalConflict.fileName}`);
  }, [externalCheckSnoozedUntil, externalConflict, fileSnapshots, saveDocumentAs, setInteractionMessage]);

  const reloadExternalConflict = useCallback(async () => {
    if (!externalConflict) return;
    const documentSnapshot = tabs.documents.find((item) => item.id === externalConflict.documentId);
    if (!documentSnapshot) return setExternalConflict(undefined);
    try {
      if (externalConflict.decodedNative) {
        if (documentSnapshot.dirty) {
          const copyHistoryId = `history-${crypto.randomUUID()}`;
          tabs.addDocument({
            ...documentSnapshot,
            historyId: copyHistoryId,
            fileName: `Local copy of ${documentSnapshot.fileName}`,
            dirty: true,
          });
          await recordDocumentVersion("manual", "Preserved before external reload", {
            historyId: copyHistoryId,
            source: documentSnapshot.source,
            fileName: documentSnapshot.fileName,
            diagramKind: documentSnapshot.diagramKind,
          });
        }
        const decoded = externalConflict.decodedNative;
        const mapped = mapPortableHistoryToLocal(
          decoded.document.versions,
          decoded.contents,
          externalConflict.fileName,
          decoded.document.current.baselineVersionId,
        );
        if (decoded.unlockedKey) await enableMemoryOnlyHistory(mapped.historyId);
        await importDocumentVersions(mapped.versions);
        tabs.setDocumentHistoryId(documentSnapshot.id, mapped.historyId);
        tabs.setDocumentBaselineVersionId(documentSnapshot.id, mapped.baselineVersionId);
        tabs.updateDocumentFormat(documentSnapshot.id, {
          source: decoded.document.current.source,
          diagramKind: reclassifyStoredKind(decoded.document.current.diagramKind, decoded.document.current.source),
          portableDocumentId: decoded.document.documentId,
          compression: decoded.compression,
          encrypted: Boolean(decoded.unlockedKey),
          resourceCapacities: decoded.document.settings.resourceCapacities,
          reportingHistory: decoded.document.settings.reportingHistory,
          progressForecast: decoded.document.settings.progressForecast,
          deliveryScenarios: decoded.document.settings.deliveryScenarios ?? [],
          dirty: false,
        });
        if (decoded.unlockedKey) rememberDocumentKey(documentSnapshot.id, decoded.unlockedKey);
        fileSnapshots.current.set(documentSnapshot.id, externalConflict.external);
        setExternalConflict(undefined);
        setInteractionMessage(`Reloaded external portable document ${externalConflict.fileName}`);
        return;
      }
      await recordDocumentVersion("before-restore", "Before external reload", {
        historyId: documentSnapshot.historyId,
        source: documentSnapshot.source,
        fileName: documentSnapshot.fileName,
        diagramKind: documentSnapshot.diagramKind,
      });
      tabs.replaceDocumentFromFile(externalConflict.documentId, {
        source: externalConflict.external.source,
        fileName: externalConflict.fileName,
        diagramKind: redetectDiagramKind(
          tabs.getDocument(externalConflict.documentId)?.diagramKind,
          externalConflict.external.source,
        ),
      });
      fileSnapshots.current.set(externalConflict.documentId, externalConflict.external);
      externalCheckSnoozedUntil.current.delete(externalConflict.documentId);
      setExternalConflict(undefined);
      setInteractionMessage(`Reloaded external changes from ${externalConflict.fileName}`);
    } catch (error) {
      reportError(error);
    }
  }, [
    externalCheckSnoozedUntil,
    externalConflict,
    fileSnapshots,
    recordDocumentVersion,
    reportError,
    setInteractionMessage,
    tabs,
  ]);

  const openExternalConflictCopy = useCallback(async () => {
    if (!externalConflict) return;
    const diagramKind = redetectDiagramKind(
      tabs.getDocument(externalConflict.documentId)?.diagramKind,
      externalConflict.external.source,
    );
    const historyId = `history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const fileName = `External copy of ${externalConflict.fileName}`;
    tabs.addDocument({
      historyId,
      diagramKind,
      source: externalConflict.external.source,
      fileName,
      dirty: true,
      cursor: { line: 1, column: 1 },
    });
    await recordDocumentVersion("opened", "External conflict copy", {
      historyId,
      source: externalConflict.external.source,
      fileName,
      diagramKind,
    });
    fileSnapshots.current.set(externalConflict.documentId, externalConflict.external);
    externalCheckSnoozedUntil.current.delete(externalConflict.documentId);
    setExternalConflict(undefined);
    setInteractionMessage(`Opened external changes from ${externalConflict.fileName} as a copy`);
  }, [externalCheckSnoozedUntil, externalConflict, fileSnapshots, recordDocumentVersion, setInteractionMessage, tabs]);

  const applyExternalConflictMerge = useCallback(
    async (source: string) => {
      if (!externalConflict) return;
      const documentSnapshot = tabs.documents.find((item) => item.id === externalConflict.documentId);
      if (!documentSnapshot) return setExternalConflict(undefined);
      try {
        await recordDocumentVersion("before-restore", "Before external merge", {
          historyId: documentSnapshot.historyId,
          source: documentSnapshot.source,
          fileName: documentSnapshot.fileName,
          diagramKind: documentSnapshot.diagramKind,
        });
        tabs.replaceDocumentFromFile(
          externalConflict.documentId,
          {
            source,
            fileName: externalConflict.fileName,
            diagramKind: redetectDiagramKind(tabs.getDocument(externalConflict.documentId)?.diagramKind, source),
          },
          true,
        );
        fileSnapshots.current.set(externalConflict.documentId, externalConflict.external);
        externalCheckSnoozedUntil.current.delete(externalConflict.documentId);
        setExternalConflict(undefined);
        setInteractionMessage(`Merged local and external changes from ${externalConflict.fileName}`);
      } catch (error) {
        reportError(error);
      }
    },
    [
      externalCheckSnoozedUntil,
      externalConflict,
      fileSnapshots,
      recordDocumentVersion,
      reportError,
      setInteractionMessage,
      tabs,
    ],
  );

  const savingNow = fileSaveState?.status === "saving" && fileSaveState.documentId === tabs.activeId;
  const disconnected: FileSaveState | undefined = reconnectIds.has(tabs.activeId)
    ? {
        documentId: tabs.activeId,
        status: "error",
        label: "File disconnected",
        message: "The browser no longer lets this tab write to its file. Choose Reconnect to give access again.",
        reconnect: true,
      }
    : undefined;
  const followWithReconnect = useMemo(() => ({ ...follow, reconnect }), [follow, reconnect]);
  return {
    fileSaveState: disconnected ?? (savingNow ? undefined : follow.failureState(tabs.activeId)) ?? fileSaveState,
    follow: followWithReconnect,
    externalConflict,
    openDocument,
    importDocumentFile: addOpenedFile,
    saveDocument,
    saveDocumentAs,
    dismissExternalConflict,
    keepLocalExternalConflict,
    reloadExternalConflict,
    openExternalConflictCopy,
    applyExternalConflictMerge,
    configureDocumentFormat,
  };
}
