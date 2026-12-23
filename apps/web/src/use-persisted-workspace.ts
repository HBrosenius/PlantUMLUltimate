import { forgetLiveCursor, subscribeToCursors, withLiveCursors } from "./app/cursor-store";
import { loadEditorPreferences } from "./editor-preferences";
import { followBoardMark } from "@plantuml-studio/review-core";
import { migrateSavedScenarios } from "./saved-delivery-scenarios";
import { createCoalescedWriter } from "./coalesced-writer";
import { sameWorkspaceContent } from "./workspace-content";
import { useCallback, useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import {
  activeWorkspace,
  DEFAULT_SESSION,
  documentDisplayNames,
  loadWorkspace,
  normalizeSession,
  saveWorkspace,
  saveWorkspaceRecovery,
  saveSharedWorkspaceRecovery,
  saveWorkspaceNavigation,
  type DocumentSnapshot,
  type WorkspaceSession,
  type WorkspaceSnapshot,
  startMemoryOnlyHistory,
} from "./workspace-storage";

export function usePersistedWorkspace() {
  const [session, setSession] = useState<WorkspaceSession>(DEFAULT_SESSION);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [hydrated, setHydrated] = useState(false);
  const recoveredContent = useRef<WorkspaceSession | undefined>(undefined);
  const contentPending = useRef(false);
  // Recovery serializes the whole session synchronously; bursts of edits are written once per frame
  // and flushed immediately when the page is hidden or closed.
  const recoveryWriter = useRef<ReturnType<typeof createCoalescedWriter<WorkspaceSession>>>(undefined);
  recoveryWriter.current ??= createCoalescedWriter(saveWorkspaceRecovery);

  useEffect(() => {
    let active = true;
    void loadWorkspace()
      .then((saved) => {
        if (!active) return;
        setSession(migrateSavedScenarios(saved));
        setHydrated(true);
      })
      .catch(() => {
        if (active) setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!recoveredContent.current || !sameWorkspaceContent(recoveredContent.current, session)) {
      recoveryWriter.current?.schedule(withLiveCursors(session));
      recoveredContent.current = session;
      contentPending.current = true;
    }
    // The live cursor is not in `session` (see cursor-store); it is written in when saving.
    const navigationTimer = window.setTimeout(() => saveWorkspaceNavigation(withLiveCursors(session)), 150);
    const timer = window.setTimeout(
      () =>
        contentPending.current &&
        void saveWorkspace(withLiveCursors(session), false)
          .then(() => {
            if (sameWorkspaceContent(session, sessionRef.current)) contentPending.current = false;
          })
          .catch(() => {
            // Browser storage is best effort; open documents stay editable and savable to files.
          }),
      350,
    );
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(navigationTimer);
    };
  }, [hydrated, session]);

  // Cursor moves do not change `session`, so they save the navigation state (where the cursor and the view are)
  // themselves, a moment after the last move. Each document's cursor is stored under its own id.
  useEffect(() => {
    if (!hydrated) return;
    let timer: number | undefined;
    const unsubscribe = subscribeToCursors(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => saveWorkspaceNavigation(withLiveCursors(sessionRef.current)), 150);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const writer = recoveryWriter.current;
    const flushRecovery = () => writer?.flush();
    // The unscoped copy that a new browser tab starts from is written only when the page is hidden or
    // closed; the per-document journal above is what protects each keystroke.
    const flush = () => {
      flushRecovery();
      saveSharedWorkspaceRecovery(withLiveCursors(sessionRef.current));
      saveWorkspaceNavigation(withLiveCursors(sessionRef.current));
    };
    const hidden = () => {
      if (document.visibilityState !== "hidden") return;
      flushRecovery();
      void saveWorkspace(withLiveCursors(sessionRef.current), false, { shared: true }).catch(() => undefined);
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
      flushRecovery();
    };
  }, [hydrated]);

  const workspace = useMemo(() => activeWorkspace(session), [session]);
  const setWorkspace = useCallback((action: SetStateAction<WorkspaceSnapshot>) => {
    setSession((current) => {
      const previous = activeWorkspace(current);
      const next = typeof action === "function" ? action(previous) : action;
      if (
        Object.keys(previous).every((key) =>
          key === "cursor"
            ? previous.cursor.line === next.cursor.line && previous.cursor.column === next.cursor.column
            : previous[key as keyof WorkspaceSnapshot] === next[key as keyof WorkspaceSnapshot],
        )
      )
        return current;
      return {
        ...current,
        startupMode: next.startupMode ?? "restore",
        viewMode: next.viewMode,
        splitPercent: next.splitPercent,
        theme: next.theme,
        advancedMode: next.advancedMode,
        defaultDiagramTheme: next.defaultDiagramTheme,
        documents: current.documents.map((item) =>
          item.id === current.activeDocumentId
            ? {
                ...item,
                // Adding or removing `<<kanban>>` turns a WBS into a board and back. A WBS linked to a Gantt stays WBS.
                diagramKind:
                  item.source === next.source ||
                  current.documents.some((other) => other.linkedWbsDocumentId === item.id)
                    ? next.diagramKind
                    : followBoardMark(next.diagramKind, next.source),
                source: next.source,
                fileName: next.fileName,
                dirty: next.dirty,
                viewMode: next.viewMode,
                zoom: next.zoom,
                cursor: next.cursor,
                revision: (item.revision ?? 0) + (item.source === next.source ? 0 : 1),
              }
            : // Keep inactive documents referentially stable so derived work (linked
              // WBS/Gantt analysis, command registries) is not recomputed per keystroke.
              item.viewMode === undefined
              ? { ...item, viewMode: current.viewMode }
              : item,
        ),
      };
    });
  }, []);

  const addDocument = useCallback((input?: Partial<Omit<DocumentSnapshot, "id">>) => {
    const id = `document-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const preferences = loadEditorPreferences();
    const defaultZoom = preferences.defaultZoom;
    const document: DocumentSnapshot = {
      id,
      historyId: input?.historyId ?? `history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      diagramKind: input?.diagramKind ?? DEFAULT_SESSION.documents[0]!.diagramKind,
      source: input?.source ?? DEFAULT_SESSION.documents[0]!.source,
      fileName: input?.fileName ?? "untitled.pumlu",
      dirty: input?.dirty ?? false,
      fileCopy: input?.fileCopy ?? "new",
      ...(input?.displayName ? { displayName: input.displayName } : {}),
      viewMode:
        input?.viewMode ??
        (preferences.defaultView === "current"
          ? activeWorkspace(sessionRef.current).viewMode
          : preferences.defaultView),
      zoom: input?.zoom ?? (defaultZoom === "fit" ? 1 : defaultZoom),
      zoomInitialized: input?.zoomInitialized ?? (input?.zoom !== undefined || defaultZoom !== "fit"),
      cursor: input?.cursor ?? { line: 1, column: 1 },
      ...(input?.baselineVersionId ? { baselineVersionId: input.baselineVersionId } : {}),
      ...(input?.portableDocumentId ? { portableDocumentId: input.portableDocumentId } : {}),
      ...(input?.native ? { native: input.native } : {}),
      ...(input?.encrypted ? { encrypted: input.encrypted } : {}),
      ...(input?.compression ? { compression: input.compression } : {}),
      ...(input?.historyMaxVersions ? { historyMaxVersions: input.historyMaxVersions } : {}),
      ...(input?.historyMaxLogicalBytes ? { historyMaxLogicalBytes: input.historyMaxLogicalBytes } : {}),
      ...(input?.resourceCapacities ? { resourceCapacities: input.resourceCapacities } : {}),
      deliveryScenarios: input?.deliveryScenarios ?? [],
      ...(input?.progressForecast ? { progressForecast: input.progressForecast } : {}),
      ...(input?.linkedWbsDocumentId ? { linkedWbsDocumentId: input.linkedWbsDocumentId } : {}),
      ...(input?.githubOrigin ? { githubOrigin: input.githubOrigin } : {}),
      ...(input?.wbsGanttLinks ? { wbsGanttLinks: input.wbsGanttLinks } : {}),
      ...(input?.wbsGanttDependencies ? { wbsGanttDependencies: input.wbsGanttDependencies } : {}),
    };
    setSession((current) => ({
      ...current,
      documents: [
        ...current.documents.map((item) => ({ ...item, viewMode: item.viewMode ?? current.viewMode })),
        document,
      ],
      activeDocumentId: id,
    }));
    return id;
  }, []);

  const closeDocument = useCallback((id: string) => {
    forgetLiveCursor(id);
    setSession((current) => {
      const index = current.documents.findIndex((item) => item.id === id);
      if (index < 0) return current;
      let documents = current.documents.filter((item) => item.id !== id);
      if (documents.length === 0) documents = [{ ...DEFAULT_SESSION.documents[0]!, id: `document-${Date.now()}` }];
      const activeDocumentId =
        current.activeDocumentId === id
          ? documents[Math.min(index, documents.length - 1)]!.id
          : current.activeDocumentId;
      return { ...current, documents, activeDocumentId };
    });
  }, []);

  const activateDocument = useCallback(
    (id: string) =>
      setSession((current) =>
        current.activeDocumentId !== id && current.documents.some((item) => item.id === id)
          ? { ...current, activeDocumentId: id }
          : current,
      ),
    [],
  );

  const duplicateDocument = useCallback((id: string) => {
    const nextId = `document-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setSession((current) => {
      const index = current.documents.findIndex((item) => item.id === id);
      if (index < 0) return current;
      const original = current.documents[index]!;
      const copy: DocumentSnapshot = {
        ...original,
        id: nextId,
        historyId: `history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        fileName: `Copy of ${original.fileName}`,
        displayName: `Copy of ${documentDisplayNames([original]).get(original.id)}`,
        fileCopy: "new",
        dirty: true,
      };
      // A copy is a new file: it is not the one on GitHub.
      delete copy.githubOrigin;
      if (copy.encrypted) startMemoryOnlyHistory(copy.historyId);
      const documents = [...current.documents];
      documents.splice(index + 1, 0, copy);
      return { ...current, documents, activeDocumentId: nextId };
    });
    return nextId;
  }, []);

  const closeOtherDocuments = useCallback(
    (id: string) =>
      setSession((current) => {
        const document = current.documents.find((item) => item.id === id);
        return document ? { ...current, documents: [document], activeDocumentId: id } : current;
      }),
    [],
  );

  const reorderDocument = useCallback(
    (draggedId: string, targetId: string) =>
      setSession((current) => {
        if (draggedId === targetId) return current;
        const from = current.documents.findIndex((item) => item.id === draggedId);
        const to = current.documents.findIndex((item) => item.id === targetId);
        if (from < 0 || to < 0) return current;
        const documents = [...current.documents];
        const [dragged] = documents.splice(from, 1);
        documents.splice(to, 0, dragged!);
        return { ...current, documents };
      }),
    [],
  );
  // A backup without a repository keeps the open one, so that a restore does not drop its changes.
  const restoreSession = useCallback(
    (next: WorkspaceSession) => setSession(({ repository }) => normalizeSession({ repository, ...next })),
    [],
  );
  const setRepository = useCallback(
    (update: (current: object | undefined) => object | undefined) =>
      setSession(({ repository, ...current }) => {
        const next = update(repository);
        return next ? { ...current, repository: next } : current;
      }),
    [],
  );
  const setOnboarded = useCallback(() => setSession((current) => ({ ...current, onboarded: true })), []);
  const setDocumentHistoryId = useCallback((id: string, historyId: string) => {
    setSession((current) => ({
      ...current,
      documents: current.documents.map((document) => (document.id === id ? { ...document, historyId } : document)),
    }));
  }, []);
  const setDocumentBaselineVersionId = useCallback((id: string, baselineVersionId?: string) => {
    setSession((current) => ({
      ...current,
      documents: current.documents.map((document) =>
        document.id === id ? { ...document, baselineVersionId } : document,
      ),
    }));
  }, []);
  const replaceDocumentFromFile = useCallback(
    (id: string, input: Pick<DocumentSnapshot, "source" | "fileName" | "diagramKind">, dirty = false) => {
      setSession((current) => ({
        ...current,
        documents: current.documents.map((document) =>
          document.id === id ? { ...document, ...input, dirty, cursor: { line: 1, column: 1 } } : document,
        ),
      }));
    },
    [],
  );
  const updateDocumentSource = useCallback(
    (id: string, source: string, diagramKind: DocumentSnapshot["diagramKind"]) => {
      setSession((current) => ({
        ...current,
        documents: current.documents.map((document) =>
          document.id === id && document.source !== source
            ? { ...document, source, diagramKind, dirty: true }
            : document,
        ),
      }));
    },
    [],
  );
  const updateDocumentFormat = useCallback((id: string, patch: Partial<DocumentSnapshot>, flushRecovery = false) => {
    if (flushRecovery) {
      const current = sessionRef.current;
      const next = {
        ...current,
        documents: current.documents.map((document) => (document.id === id ? { ...document, ...patch } : document)),
      };
      sessionRef.current = next;
      if (sameWorkspaceContent(current, next)) saveWorkspaceNavigation(next);
      else recoveryWriter.current?.writeNow(next);
    }
    setSession((current) => ({
      ...current,
      documents: current.documents.map((document) => (document.id === id ? { ...document, ...patch } : document)),
    }));
  }, []);
  const getDocument = useCallback(
    (id: string) => sessionRef.current.documents.find((document) => document.id === id),
    [],
  );

  const controls = useMemo(
    () => ({
      documents: session.documents,
      activeId: session.activeDocumentId,
      addDocument,
      closeDocument,
      activateDocument,
      duplicateDocument,
      closeOtherDocuments,
      reorderDocument,
      restoreSession,
      setRepository,
      setDocumentHistoryId,
      setDocumentBaselineVersionId,
      replaceDocumentFromFile,
      updateDocumentSource,
      updateDocumentFormat,
      getDocument,
      setOnboarded,
      session,
    }),
    [
      activateDocument,
      addDocument,
      closeDocument,
      closeOtherDocuments,
      duplicateDocument,
      reorderDocument,
      restoreSession,
      setRepository,
      setDocumentHistoryId,
      setDocumentBaselineVersionId,
      replaceDocumentFromFile,
      updateDocumentSource,
      updateDocumentFormat,
      getDocument,
      setOnboarded,
      session,
    ],
  );

  return [workspace, setWorkspace, hydrated, controls] as const;
}
