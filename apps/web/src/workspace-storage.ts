import { normalizeGitOrigin, type GitOrigin } from "./features/git/git-origin";
import { withSafeAuthorColor } from "./safe-css-color";
import { MAX_DIAGRAM_ZOOM, MIN_DIAGRAM_ZOOM } from "./diagram-zoom";
import { applySourceEdits, parseGantt, type SourceEdit } from "@plantuml-studio/diagram-gantt";
import { normalizeDiagramKind } from "@plantuml-studio/review-core";
import { DEFAULT_SOURCE, type DiagramKind, type Theme, type ViewMode } from "./model";
import { validForecastTimeZone } from "./forecast-date";
import { repositoryField, stampRepository, type RepositorySessionField } from "./features/repository/repository-entry";
import { pruneDocumentFileLinks } from "./document-file-links";
import { reportRecoveryRead, reportStorageWrite, reportWorkspaceBackend } from "./storage-health";

export interface WorkspaceSnapshot {
  startupMode?: "restore" | "chooser" | undefined;
  diagramKind: DiagramKind;
  source: string;
  fileName: string;
  dirty: boolean;
  viewMode: ViewMode;
  splitPercent: number;
  theme: Theme;
  advancedMode: boolean;
  defaultDiagramTheme: string;
  zoom: number;
  cursor: { line: number; column: number };
}

export interface DocumentSnapshot {
  diagramScroll?: { left: number; top: number } | undefined;
  viewMode?: ViewMode | undefined;
  /** False until the first fit or explicit zoom; older recovery keeps its saved zoom. */
  zoomInitialized?: boolean | undefined;
  displayName?: string | undefined;
  /** Last confirmed file-copy outcome; omitted for older recovery records. */
  fileCopy?: "new" | "file" | "download" | undefined;
  reportingHistory?: import("@plantuml-studio/document-format").ReportingObservation[] | undefined;
  deliveryScenarios?: import("@plantuml-studio/document-format").PortableDeliveryScenario[] | undefined;
  id: string;
  historyId: string;
  diagramKind: DiagramKind;
  source: string;
  fileName: string;
  dirty: boolean;
  zoom: number;
  cursor: { line: number; column: number };
  baselineVersionId?: string | undefined;
  portableDocumentId?: string | undefined;
  native?: boolean | undefined;
  encrypted?: boolean | undefined;
  compression?: "gzip" | "none" | undefined;
  historyMaxVersions?: number | undefined;
  historyMaxLogicalBytes?: number | undefined;
  revision?: number | undefined;
  resourceCapacities?: Record<string, number> | undefined;
  progressForecast?:
    { enabled: boolean; remainingDays: Record<string, number>; asOf?: string; timeZone?: string } | undefined;
  linkedWbsDocumentId?: string | undefined;
  /** Where the file was opened from on GitHub. Not shared with collaborators or written to exported documents. */
  githubOrigin?: GitOrigin | undefined;
  wbsGanttLinks?: Array<{ wbsAlias: string; ganttAlias: string }> | undefined;
  wbsGanttDependencies?: Array<{ from: string; to: string }> | undefined;
}

export interface WorkspaceSession extends RepositorySessionField {
  startupMode?: "restore" | "chooser" | undefined;
  version: 8;
  recoverySavedAt?: number;
  documents: DocumentSnapshot[];
  activeDocumentId: string;
  viewMode: ViewMode;
  splitPercent: number;
  theme: Theme;
  advancedMode: boolean;
  defaultDiagramTheme: string;
  onboarded: boolean;
}

export const DEFAULT_WORKSPACE: WorkspaceSnapshot = {
  startupMode: "restore",
  diagramKind: "gantt",
  source: DEFAULT_SOURCE,
  fileName: "untitled.pumlu",
  dirty: false,
  viewMode: "split",
  splitPercent: 50,
  theme: "system",
  advancedMode: true,
  defaultDiagramTheme: "",
  zoom: 1,
  cursor: { line: 1, column: 1 },
};

export const DEFAULT_SESSION: WorkspaceSession = {
  startupMode: "restore",
  version: 8,
  documents: [
    {
      id: "welcome",
      zoomInitialized: false,
      fileCopy: "new",
      historyId: "history-welcome",
      diagramKind: "gantt",
      source: DEFAULT_SOURCE,
      fileName: "untitled.pumlu",
      dirty: false,
      zoom: 1,
      cursor: { line: 1, column: 1 },
    },
  ],
  activeDocumentId: "welcome",
  viewMode: "split",
  splitPercent: 50,
  theme: "system",
  advancedMode: true,
  defaultDiagramTheme: "",
  onboarded: false,
};

const DATABASE = "plantuml-studio";
const STORE = "workspace";
const VERSION_STORE = "document-versions";
const CURRENT = "current";
const ACTIVE_PROJECT = "active-project";
const LEGACY_KEY = "plantuml-studio.workspace.v1";
const RECOVERY_KEY = "plantuml-studio.workspace.recovery.v6";
const NAVIGATION_KEY = "plantuml-studio.workspace.navigation.v1";
/** Session shell (document order, active tab, layout) of the per-document recovery journal. */
const JOURNAL_SHELL_KEY = "plantuml-studio.workspace.recovery.v7";
/** One record per open document: `${JOURNAL_DOCUMENT_KEY}:${scope}:${documentId}`. */
const JOURNAL_DOCUMENT_KEY = "plantuml-studio.workspace.recovery-doc.v1";
/** The shared (unscoped) copies are only refreshed this often while the tab stays visible. */
const SHARED_COPY_INTERVAL_MS = 30_000;
/** Journal pruning is deferred off the write path and runs at most this often. */
const PRUNE_INTERVAL_MS = 5 * 60_000;
const PRUNE_DELAY_MS = 5_000;
const JOURNAL_LIMIT = 100;
const ACTIVE_PROJECT_LEGACY_KEY = "plantuml-studio.active-project.v1";
export const AUTOMATIC_VERSION_LIMIT = 30;
/** Automatic "before-restore" pins beyond this many become ordinary, prunable versions. */
export const BEFORE_RESTORE_PIN_LIMIT = 10;
const memoryOnlyHistories = new Map<string, DocumentVersion[]>();
const plaintextExcluded = new Set<string>();
export function allowPlaintextPersistence(documentId: string): void {
  plaintextExcluded.delete(documentId);
}
/** Whether anything of the document may be kept in browser storage: encrypted ones may not. */
export function isPersistableDocument(document: { id: string; encrypted?: boolean | undefined }): boolean {
  return !document.encrypted && !plaintextExcluded.has(document.id);
}

function wholeLineRange(source: string, range: { from: number; to: number }): { from: number; to: number } {
  const from = source.lastIndexOf("\n", Math.max(0, range.from - 1)) + 1;
  const lineBreak = source.indexOf("\n", range.to);
  return { from, to: lineBreak < 0 ? source.length : lineBreak + 1 };
}

export function migrateGanttDependencyPlacement(source: string): string {
  const parsed = parseGantt(source);
  const blocks = parsed.document.dependencies
    .filter((dependency) => !/->/.test(source.slice(dependency.sourceRange.from, dependency.sourceRange.to)))
    .map((dependency) => {
      const lastRange = dependency.notes?.at(-1)?.sourceRange ?? dependency.sourceRange;
      return wholeLineRange(source, { from: dependency.sourceRange.from, to: lastRange.to });
    })
    .sort((left, right) => left.from - right.from);
  if (!blocks.length) return source;

  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const endMarker = /(^|\r?\n)([ \t]*)@endgantt\b/i.exec(source);
  if (!endMarker) return source;
  const insertionPoint = endMarker.index + endMarker[1]!.length;
  const dependencyText = blocks.map((range) => source.slice(range.from, range.to).replace(/\r?\n$/, "")).join(newline);
  const edits: SourceEdit[] = [
    ...blocks.map((range) => ({ range, text: "" })),
    { range: { from: insertionPoint, to: insertionPoint }, text: `${dependencyText}${newline}` },
  ];
  return applySourceEdits(source, edits);
}

export function migrateInvalidWbsDirection(source: string): string {
  return source.replace(/^\s*(?:left side|right side|(?:left to right|top to bottom) direction)\s*(?:\r?\n)?/gim, "");
}

export function normalizeWorkspace(value: unknown): WorkspaceSnapshot {
  if (!value || typeof value !== "object") return DEFAULT_WORKSPACE;
  const candidate = value as Partial<WorkspaceSnapshot>;
  return {
    ...DEFAULT_WORKSPACE,
    ...candidate,
    diagramKind: normalizeDiagramKind(
      candidate.diagramKind,
      typeof candidate.source === "string" ? candidate.source : DEFAULT_SOURCE,
    ),
    cursor: { ...DEFAULT_WORKSPACE.cursor, ...candidate.cursor },
    splitPercent: Math.min(80, Math.max(20, Number(candidate.splitPercent) || 50)),
    zoom: Math.min(MAX_DIAGRAM_ZOOM, Math.max(MIN_DIAGRAM_ZOOM, Number(candidate.zoom) || 1)),
    advancedMode: candidate.advancedMode ?? DEFAULT_WORKSPACE.advancedMode,
    defaultDiagramTheme:
      typeof candidate.defaultDiagramTheme === "string"
        ? candidate.defaultDiagramTheme
        : DEFAULT_WORKSPACE.defaultDiagramTheme,
  };
}

export function normalizeSession(value: unknown): WorkspaceSession {
  if (value && typeof value === "object" && Array.isArray((value as Partial<WorkspaceSession>).documents)) {
    const candidate = value as Partial<WorkspaceSession>;
    const migrateDependencies = Number(candidate.version ?? 0) < 5;
    const migrateWbsDirection = Number(candidate.version ?? 0) < 6;
    // Before version 8 zoom was relative to the pane width; fit each document once in natural-size units.
    const migrateZoomUnits = Number(candidate.version ?? 0) < 8;
    const documents = candidate
      .documents!.filter((item): item is DocumentSnapshot =>
        Boolean(item && typeof item.id === "string" && typeof item.source === "string"),
      )
      .map((item) => {
        const diagramKind = normalizeDiagramKind((item as Partial<DocumentSnapshot>).diagramKind, item.source);
        let source =
          migrateDependencies && diagramKind === "gantt" ? migrateGanttDependencyPlacement(item.source) : item.source;
        if (migrateWbsDirection && diagramKind === "wbs") source = migrateInvalidWbsDirection(source);
        return {
          id: item.id,
          historyId: item.historyId || `history-${item.id}`,
          diagramKind,
          source,
          fileName: item.fileName || "untitled.puml",
          ...(typeof item.displayName === "string" && item.displayName.trim()
            ? { displayName: item.displayName.trim() }
            : {}),
          dirty: Boolean(item.dirty) || source !== item.source,
          ...(["new", "file", "download"].includes(item.fileCopy ?? "") ? { fileCopy: item.fileCopy } : {}),
          ...(["code", "split", "diagram", "stage"].includes(item.viewMode as string)
            ? { viewMode: item.viewMode as ViewMode }
            : {}),
          ...(migrateZoomUnits
            ? { zoomInitialized: false }
            : typeof item.zoomInitialized === "boolean"
              ? { zoomInitialized: item.zoomInitialized }
              : {}),
          ...(item.diagramScroll && Number.isFinite(item.diagramScroll.left) && Number.isFinite(item.diagramScroll.top)
            ? {
                diagramScroll: { left: Math.max(0, item.diagramScroll.left), top: Math.max(0, item.diagramScroll.top) },
              }
            : {}),
          zoom: Math.min(MAX_DIAGRAM_ZOOM, Math.max(MIN_DIAGRAM_ZOOM, Number(item.zoom) || 1)),
          cursor: {
            line: Math.max(1, Number(item.cursor?.line) || 1),
            column: Math.max(1, Number(item.cursor?.column) || 1),
          },
          ...(typeof item.baselineVersionId === "string" ? { baselineVersionId: item.baselineVersionId } : {}),
          ...(typeof item.portableDocumentId === "string" ? { portableDocumentId: item.portableDocumentId } : {}),
          ...(item.native === true ? { native: true } : {}),
          ...(item.encrypted === true ? { encrypted: true } : {}),
          ...(item.compression === "none" ? { compression: "none" as const } : {}),
          ...(Number.isSafeInteger(item.historyMaxVersions) ? { historyMaxVersions: item.historyMaxVersions } : {}),
          ...(Number.isSafeInteger(item.historyMaxLogicalBytes)
            ? { historyMaxLogicalBytes: item.historyMaxLogicalBytes }
            : {}),
          ...(Array.isArray(item.reportingHistory) ? { reportingHistory: item.reportingHistory } : {}),
          ...(Array.isArray(item.deliveryScenarios) ? { deliveryScenarios: item.deliveryScenarios } : {}),
          ...(item.resourceCapacities && typeof item.resourceCapacities === "object"
            ? { resourceCapacities: item.resourceCapacities }
            : {}),
          ...(item.progressForecast &&
          typeof item.progressForecast === "object" &&
          typeof item.progressForecast.enabled === "boolean" &&
          item.progressForecast.remainingDays &&
          typeof item.progressForecast.remainingDays === "object" &&
          !Array.isArray(item.progressForecast.remainingDays)
            ? {
                progressForecast: {
                  enabled: item.progressForecast.enabled,
                  remainingDays: Object.fromEntries(
                    Object.entries(item.progressForecast.remainingDays).filter(
                      ([id, days]) => id.length <= 128 && Number.isSafeInteger(days) && days >= 1 && days <= 10_000,
                    ),
                  ),
                  ...(typeof item.progressForecast.asOf === "string" &&
                  /^\d{4}-\d{2}-\d{2}$/.test(item.progressForecast.asOf) &&
                  !Number.isNaN(Date.parse(`${item.progressForecast.asOf}T00:00:00Z`)) &&
                  new Date(`${item.progressForecast.asOf}T00:00:00Z`).toISOString().slice(0, 10) ===
                    item.progressForecast.asOf
                    ? { asOf: item.progressForecast.asOf }
                    : {}),
                  ...(validForecastTimeZone(item.progressForecast.timeZone)
                    ? { timeZone: item.progressForecast.timeZone }
                    : {}),
                },
              }
            : {}),
          ...(typeof item.linkedWbsDocumentId === "string" ? { linkedWbsDocumentId: item.linkedWbsDocumentId } : {}),
          ...(normalizeGitOrigin(item.githubOrigin) ? { githubOrigin: normalizeGitOrigin(item.githubOrigin)! } : {}),
          ...(Array.isArray(item.wbsGanttLinks)
            ? {
                wbsGanttLinks: item.wbsGanttLinks.filter(
                  (link) => link && typeof link.wbsAlias === "string" && typeof link.ganttAlias === "string",
                ),
              }
            : {}),
          ...(Array.isArray(item.wbsGanttDependencies)
            ? {
                wbsGanttDependencies: item.wbsGanttDependencies.filter(
                  (edge) => edge && typeof edge.from === "string" && typeof edge.to === "string",
                ),
              }
            : {}),
          ...(Number.isSafeInteger(item.revision) ? { revision: Math.max(0, Number(item.revision)) } : {}),
        };
      });
    if (documents.length === 0) return { ...DEFAULT_SESSION, ...repositoryField(candidate) };
    const activeDocumentId = documents.some((item) => item.id === candidate.activeDocumentId)
      ? candidate.activeDocumentId!
      : documents[0]!.id;
    return {
      version: 8,
      documents,
      activeDocumentId,
      viewMode:
        candidate.viewMode === "code" || candidate.viewMode === "diagram" || candidate.viewMode === "stage"
          ? candidate.viewMode
          : "split",
      splitPercent: Math.min(80, Math.max(20, Number(candidate.splitPercent) || 50)),
      theme: candidate.theme === "light" || candidate.theme === "dark" ? candidate.theme : "system",
      advancedMode: candidate.advancedMode ?? true,
      defaultDiagramTheme: typeof candidate.defaultDiagramTheme === "string" ? candidate.defaultDiagramTheme : "",
      onboarded: candidate.onboarded ?? true,
      startupMode: candidate.startupMode === "chooser" ? "chooser" : "restore",
      ...repositoryField(candidate),
    };
  }
  const legacy = normalizeWorkspace(value);
  const diagramKind = normalizeDiagramKind(
    (value as Partial<WorkspaceSnapshot> | undefined)?.diagramKind,
    legacy.source,
  );
  const source =
    diagramKind === "gantt"
      ? migrateGanttDependencyPlacement(legacy.source)
      : diagramKind === "wbs"
        ? migrateInvalidWbsDirection(legacy.source)
        : legacy.source;
  return {
    version: 8,
    documents: [
      {
        id: "migrated",
        historyId: "history-migrated",
        diagramKind,
        source,
        fileName: legacy.fileName,
        dirty: legacy.dirty || source !== legacy.source,
        zoom: legacy.zoom,
        zoomInitialized: false,
        cursor: legacy.cursor,
      },
    ],
    activeDocumentId: "migrated",
    viewMode: legacy.viewMode,
    splitPercent: legacy.splitPercent,
    theme: legacy.theme,
    advancedMode: legacy.advancedMode,
    defaultDiagramTheme: legacy.defaultDiagramTheme,
    onboarded: true,
  };
}

export function activeWorkspace(session: WorkspaceSession): WorkspaceSnapshot {
  const document =
    session.documents.find((item) => item.id === session.activeDocumentId) ??
    session.documents[0] ??
    DEFAULT_SESSION.documents[0]!;
  return {
    diagramKind: document.diagramKind,
    source: document.source,
    fileName: document.fileName,
    dirty: document.dirty,
    zoom: document.zoom,
    cursor: document.cursor,
    startupMode: session.startupMode ?? "restore",
    viewMode: document.viewMode ?? session.viewMode,
    splitPercent: session.splitPercent,
    theme: session.theme,
    advancedMode: session.advancedMode,
    defaultDiagramTheme: session.defaultDiagramTheme,
  };
}

export function documentDisplayNames(
  documents: readonly (Pick<DocumentSnapshot, "id" | "fileName"> &
    Partial<Pick<DocumentSnapshot, "displayName" | "fileCopy" | "diagramKind">>)[],
): Map<string, string> {
  const name = (document: (typeof documents)[number]) =>
    document.displayName ||
    (document.fileCopy === "new" &&
    /^untitled\.(?:pumlu|puml|plantuml)$/i.test(document.fileName) &&
    document.diagramKind
      ? `${document.diagramKind === "wbs" ? "WBS" : document.diagramKind === "usecase" ? "Use Case" : document.diagramKind[0]!.toUpperCase() + document.diagramKind.slice(1)} diagram`
      : document.fileName);
  const totals = new Map<string, number>();
  for (const document of documents) totals.set(name(document), (totals.get(name(document)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return new Map(
    documents.map((document) => {
      const label = name(document);
      const occurrence = (seen.get(label) ?? 0) + 1;
      seen.set(label, occurrence);
      return [document.id, (totals.get(label) ?? 0) > 1 ? `${label} (${occurrence})` : label];
    }),
  );
}

const STORAGE_TIMEOUT_MS = 3000;
let recoveryScope: string | undefined;
export function workspaceRecoveryScope(): string {
  if (recoveryScope) return recoveryScope;
  try {
    recoveryScope = globalThis.history?.state?.plantumlRecovery;
    if (!recoveryScope) {
      recoveryScope = crypto.randomUUID();
      globalThis.history?.replaceState({ ...globalThis.history.state, plantumlRecovery: recoveryScope }, "");
    }
  } catch {
    recoveryScope = crypto.randomUUID();
  }
  return recoveryScope!;
}
const scopedKey = (key: string) => `${key}:${workspaceRecoveryScope()}`;
let lastRecoveryTime = 0;
function recoverySnapshot(snapshot: WorkspaceSession): WorkspaceSession {
  lastRecoveryTime = Math.max(Date.now(), lastRecoveryTime + 1);
  return { ...persistableWorkspace(snapshot), recoverySavedAt: lastRecoveryTime };
}

const journalDocumentPrefix = `${JOURNAL_DOCUMENT_KEY}:`;
const journalDocumentKey = (documentId: string) => `${journalDocumentPrefix}${workspaceRecoveryScope()}:${documentId}`;
const journalDocumentParts = (key: string) => {
  const rest = key.slice(journalDocumentPrefix.length);
  const split = rest.indexOf(":");
  return { scope: rest.slice(0, split), documentId: rest.slice(split + 1) };
};

/** What the journal has already written for this tab, so an edit only serializes what changed. */
const journal = {
  documents: new Map<string, DocumentSnapshot>(),
  shell: undefined as string | undefined,
  oldFormatRemoved: false,
};
let lastSharedCopyAt = 0;
let lastPruneAt = 0;
let pruneTimer: ReturnType<typeof setTimeout> | undefined;

function readJson(storage: Storage, key: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(storage.getItem(key) ?? "null");
    return value && typeof value === "object" ? value : undefined;
  } catch {
    return undefined;
  }
}

function pruneLocalJournals(): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    const all = Object.keys(storage);
    const documentKeys = all.filter((key) => key.startsWith(journalDocumentPrefix));
    const own = workspaceRecoveryScope();
    const savedAt = (key: string) => {
      const value = readJson(storage, key);
      if (!value) return 0;
      if (key.startsWith(`${JOURNAL_SHELL_KEY}:`)) {
        const scope = key.slice(JOURNAL_SHELL_KEY.length + 1);
        return Math.max(
          Number(value.recoverySavedAt ?? 0),
          ...documentKeys
            .filter((documentKey) => journalDocumentParts(documentKey).scope === scope)
            .map((documentKey) => Number(readJson(storage, documentKey)?.recoverySavedAt ?? 0)),
        );
      }
      return Number(value.recoverySavedAt ?? value.savedAt ?? 0);
    };
    for (const prefix of [RECOVERY_KEY, LEGACY_KEY, NAVIGATION_KEY, JOURNAL_SHELL_KEY]) {
      const keys = all.filter((key) => key.startsWith(`${prefix}:`));
      if (keys.length <= JOURNAL_LIMIT) continue;
      const ranked = new Map(keys.map((key) => [key, savedAt(key)]));
      keys.sort((a, b) => ranked.get(b)! - ranked.get(a)!);
      for (const key of keys.slice(JOURNAL_LIMIT)) {
        if (key === scopedKey(prefix)) continue;
        storage.removeItem(key);
        if (prefix === JOURNAL_SHELL_KEY) {
          const scope = key.slice(JOURNAL_SHELL_KEY.length + 1);
          for (const documentKey of documentKeys)
            if (journalDocumentParts(documentKey).scope === scope) storage.removeItem(documentKey);
        }
      }
    }
    // A document record whose session shell is gone can never be restored.
    const shells = new Set(
      all
        .filter((key) => key.startsWith(`${JOURNAL_SHELL_KEY}:`))
        .map((key) => key.slice(JOURNAL_SHELL_KEY.length + 1)),
    );
    for (const key of documentKeys) {
      const { scope } = journalDocumentParts(key);
      if (scope !== own && !shells.has(scope)) storage.removeItem(key);
    }
  } catch {
    /* Quota/denial is reported by the save path. */
  }
}

async function pruneIndexedDbSessions(): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        if (keys.result.filter((key) => String(key).startsWith(`${CURRENT}:`)).length <= JOURNAL_LIMIT) return;
        const sessions: Array<{ key: IDBValidKey; savedAt: number }> = [];
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (entry) {
            if (String(entry.key).startsWith(`${CURRENT}:`))
              sessions.push({ key: entry.key, savedAt: entry.value.recoverySavedAt ?? 0 });
            entry.continue();
          } else {
            sessions.sort((a, b) => b.savedAt - a.savedAt);
            for (const old of sessions.slice(JOURNAL_LIMIT)) store.delete(old.key);
          }
        };
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error("Prune aborted"));
    });
  } finally {
    database.close();
  }
}

/** Forgets what the journal has written and cancels a scheduled prune. For tests. */
export function resetRecoveryJournalState(): void {
  journal.documents.clear();
  journal.shell = undefined;
  journal.oldFormatRemoved = false;
  lastSharedCopyAt = 0;
  lastPruneAt = 0;
  clearTimeout(pruneTimer);
  pruneTimer = undefined;
}

/** Runs the journal pruning (localStorage and IndexedDB) now. Exported for tests. */
export function pruneRecoveryJournals(): Promise<void> {
  lastPruneAt = Date.now();
  pruneLocalJournals();
  return pruneIndexedDbSessions()
    .then(pruneFileLinks)
    .catch(() => undefined);
}

/** The scopes (windows) that still have a stored session, in either kind of storage. */
async function storedSessionScopes(): Promise<Set<string>> {
  const scopes = new Set<string>();
  const storage = globalThis.localStorage;
  for (const key of storage ? Object.keys(storage) : [])
    for (const prefix of [RECOVERY_KEY, LEGACY_KEY, JOURNAL_SHELL_KEY])
      if (key.startsWith(`${prefix}:`)) scopes.add(key.slice(prefix.length + 1));
  const database = await openDatabase();
  try {
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const request = database.transaction(STORE, "readonly").objectStore(STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("Keys could not be read"));
    });
    for (const key of keys)
      if (String(key).startsWith(`${CURRENT}:`)) scopes.add(String(key).slice(CURRENT.length + 1));
  } finally {
    database.close();
  }
  return scopes;
}

/** File links hold the text of files, so those of a window with no stored session left are removed. */
async function pruneFileLinks(): Promise<void> {
  const scopes = await storedSessionScopes();
  scopes.add(workspaceRecoveryScope());
  await pruneDocumentFileLinks(scopes);
}

/**
 * Pruning walks every journal, so it never runs on the write path: it is scheduled a few seconds
 * after a save and at most once every few minutes.
 */
function schedulePrune(): void {
  if (pruneTimer !== undefined) return;
  const wait = Math.max(PRUNE_DELAY_MS, lastPruneAt + PRUNE_INTERVAL_MS - Date.now());
  pruneTimer = setTimeout(() => {
    pruneTimer = undefined;
    void pruneRecoveryJournals();
  }, wait);
}

function openDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) return Promise.reject(new Error("Persistent storage is unavailable in this browser"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 2);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
      if (!request.result.objectStoreNames.contains(VERSION_STORE)) {
        const versions = request.result.createObjectStore(VERSION_STORE, { keyPath: "id" });
        versions.createIndex("historyId", "historyId");
        versions.createIndex("historyCreatedAt", ["historyId", "createdAt"]);
      }
    };
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error("Browser storage timed out"));
    }, STORAGE_TIMEOUT_MS);
    request.onblocked = () => {
      expired = true;
      clearTimeout(timer);
      reject(new Error("Browser storage upgrade is blocked"));
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (expired) {
        request.result.close();
        return;
      }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error ?? new Error("Could not open IndexedDB"));
    };
  });
}

export type DocumentVersionReason = "opened" | "saved" | "manual" | "before-restore" | "restored" | "collaboration";

export interface DocumentVersionAuthor {
  id: string;
  name: string;
  color: string;
}

export interface DocumentVersion {
  id: string;
  portableId?: string;
  historyId: string;
  parentVersionId?: string;
  source: string;
  sourceHash: string;
  fileName: string;
  diagramKind: DiagramKind;
  createdAt: string;
  reason: DocumentVersionReason;
  label?: string;
  author?: DocumentVersionAuthor;
  pinned: boolean;
}

async function hashSource(source: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
    return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(16);
}

export async function loadDocumentVersions(historyId: string): Promise<DocumentVersion[]> {
  const memory = memoryOnlyHistories.get(historyId);
  if (memory) return [...memory].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const database = await openDatabase();
  const result = await new Promise<DocumentVersion[]>((resolve, reject) => {
    const request = database
      .transaction(VERSION_STORE, "readonly")
      .objectStore(VERSION_STORE)
      .index("historyId")
      .getAll(historyId);
    request.onsuccess = () => resolve(request.result as DocumentVersion[]);
    request.onerror = () => reject(request.error);
  });
  database.close();
  return result.map(withSafeAuthorColor).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createDocumentVersion(
  input: Omit<DocumentVersion, "id" | "sourceHash" | "createdAt" | "pinned"> & {
    createdAt?: string;
    pinned?: boolean;
  },
): Promise<DocumentVersion> {
  const sourceHash = await hashSource(input.source);
  const version: DocumentVersion = {
    ...input,
    id: `version-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    portableId: crypto.randomUUID(),
    sourceHash,
    createdAt: input.createdAt ?? new Date().toISOString(),
    pinned: input.pinned ?? input.reason === "manual",
  };
  const memory = memoryOnlyHistories.get(input.historyId);
  if (memory) {
    memory.push(version);
    await pruneDocumentVersions(input.historyId);
    return version;
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(VERSION_STORE, "readwrite");
    transaction.objectStore(VERSION_STORE).put(version);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
  });
  database.close();
  await pruneDocumentVersions(input.historyId);
  return version;
}

export async function updateDocumentVersion(
  id: string,
  patch: { label?: string; pinned?: boolean },
): Promise<DocumentVersion> {
  for (const versions of memoryOnlyHistories.values()) {
    const index = versions.findIndex((version) => version.id === id);
    if (index >= 0) {
      const current = versions[index]!;
      const next = { ...current, ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}) };
      if (patch.label !== undefined) {
        if (patch.label.trim()) next.label = patch.label.trim();
        else delete next.label;
      }
      versions[index] = next;
      return next;
    }
  }
  const database = await openDatabase();
  const version = await new Promise<DocumentVersion>((resolve, reject) => {
    const transaction = database.transaction(VERSION_STORE, "readwrite");
    const store = transaction.objectStore(VERSION_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      const current = request.result as DocumentVersion | undefined;
      if (!current) {
        reject(new Error("Document version not found"));
        return;
      }
      const label = patch.label?.trim();
      const next: DocumentVersion = {
        ...current,
        ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
      };
      if (patch.label !== undefined) {
        if (label) next.label = label;
        else delete next.label;
      }
      store.put(next);
      transaction.oncomplete = () => resolve(next);
    };
    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
  });
  database.close();
  return version;
}

export async function deleteDocumentVersion(id: string): Promise<void> {
  for (const versions of memoryOnlyHistories.values()) {
    const index = versions.findIndex((version) => version.id === id);
    if (index >= 0) {
      versions.splice(index, 1);
      return;
    }
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(VERSION_STORE, "readwrite");
    transaction.objectStore(VERSION_STORE).delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
  });
  database.close();
}

export async function pruneDocumentVersions(historyId: string, limit = AUTOMATIC_VERSION_LIMIT): Promise<number> {
  const versions = await loadDocumentVersions(historyId);
  const protectedRestorePoints = new Set(
    versions
      .filter((version) => version.pinned && version.reason === "before-restore")
      .slice(0, BEFORE_RESTORE_PIN_LIMIT)
      .map((version) => version.id),
  );
  const isProtected = (version: DocumentVersion) =>
    version.pinned && (version.reason !== "before-restore" || protectedRestorePoints.has(version.id));
  const expired = versions.filter((version) => !isProtected(version)).slice(Math.max(0, limit));
  if (!expired.length) return 0;
  const memory = memoryOnlyHistories.get(historyId);
  if (memory) {
    const expiredIds = new Set(expired.map((version) => version.id));
    memoryOnlyHistories.set(
      historyId,
      memory.filter((version) => !expiredIds.has(version.id)),
    );
    return expired.length;
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(VERSION_STORE, "readwrite");
    const store = transaction.objectStore(VERSION_STORE);
    expired.forEach((version) => store.delete(version.id));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
  });
  database.close();
  return expired.length;
}

export async function importDocumentVersions(versions: readonly DocumentVersion[]): Promise<void> {
  if (!versions.length) return;
  const memory = memoryOnlyHistories.get(versions[0]!.historyId);
  if (memory) {
    memory.push(...versions);
    return;
  }
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(VERSION_STORE, "readwrite");
    const store = transaction.objectStore(VERSION_STORE);
    versions.forEach((version) => store.put(version));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
  });
  database.close();
}

async function loadWorkspaceSnapshot(): Promise<WorkspaceSession> {
  const own: unknown[] = [];
  const shared: unknown[] = [];
  const damaged = new Set<unknown[]>();
  for (const key of [RECOVERY_KEY, LEGACY_KEY]) {
    for (const [name, list] of [
      [scopedKey(key), own],
      [key, shared],
    ] as const) {
      try {
        const raw = globalThis.localStorage?.getItem(name);
        if (raw) list.push(JSON.parse(raw));
      } catch {
        damaged.add(list);
        /* Try other copies. */
      }
    }
  }
  try {
    const journaled = readJournal();
    if (journaled) own.push(journaled);
  } catch {
    damaged.add(own);
  }
  try {
    const database = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE, "readonly");
        const timer = setTimeout(() => {
          transaction.abort();
          reject(new Error("Browser recovery timed out"));
        }, STORAGE_TIMEOUT_MS);
        for (const [key, list] of [
          [scopedKey(CURRENT), own],
          [CURRENT, shared],
        ] as const) {
          const request = transaction.objectStore(STORE).get(key);
          request.onsuccess = () => {
            if (request.result) list.push(request.result);
          };
        }
        transaction.oncomplete = () => {
          clearTimeout(timer);
          resolve();
        };
        transaction.onerror = transaction.onabort = () => {
          clearTimeout(timer);
          reject(transaction.error ?? new Error("Browser recovery aborted"));
        };
      });
    } finally {
      database.close();
    }
  } catch {
    /* Recovery journals remain available without IndexedDB. */
  }
  for (const copies of [own, shared]) {
    const candidates = copies.flatMap((value) => {
      try {
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid recovery copy");
        const candidate = value as Partial<WorkspaceSession & WorkspaceSnapshot>;
        if (Array.isArray(candidate.documents)) {
          if (
            candidate.documents.length &&
            !candidate.documents.some((item) => item && typeof item.id === "string" && typeof item.source === "string")
          )
            throw new Error("No recoverable documents");
        } else if (typeof candidate.source !== "string") throw new Error("Missing recovery source");
        const session = normalizeSession(value);
        return [{ session, savedAt: Number.isFinite(candidate.recoverySavedAt) ? candidate.recoverySavedAt! : 0 }];
      } catch {
        damaged.add(copies);
        return [];
      }
    });
    candidates.sort((a, b) => b.savedAt - a.savedAt);
    if (candidates.length) {
      reportRecoveryRead(damaged.has(own) || damaged.has(copies) ? "fallback" : undefined);
      return candidates[0]!.session;
    }
  }
  reportRecoveryRead(damaged.size ? "unavailable" : undefined);
  return DEFAULT_SESSION;
}

function persistableWorkspace(snapshot: WorkspaceSession): WorkspaceSession {
  const documents = snapshot.documents.filter(isPersistableDocument);
  return {
    ...snapshot,
    documents,
    activeDocumentId:
      documents.find((document) => document.id === snapshot.activeDocumentId)?.id ?? documents[0]?.id ?? "",
  };
}

export function saveWorkspaceNavigation(snapshot: WorkspaceSession): void {
  const { documents, activeDocumentId, viewMode, splitPercent, theme } = persistableWorkspace(snapshot);
  lastRecoveryTime = Math.max(Date.now(), lastRecoveryTime + 1);
  writeRecoveryItem(
    scopedKey(NAVIGATION_KEY),
    JSON.stringify({
      savedAt: lastRecoveryTime,
      activeDocumentId,
      viewMode,
      splitPercent,
      theme,
      zoomUnits: "natural",
      documents: documents.map(({ id, revision, cursor, zoom, zoomInitialized, diagramScroll, viewMode }) => ({
        id,
        revision,
        cursor,
        zoom,
        zoomInitialized,
        diagramScroll,
        viewMode,
      })),
    }),
  );
}

export async function loadWorkspace(): Promise<WorkspaceSession> {
  const snapshot = await loadWorkspaceSnapshot();
  try {
    const navigation = JSON.parse(globalThis.localStorage?.getItem(scopedKey(NAVIGATION_KEY)) ?? "null");
    if (
      !navigation ||
      typeof navigation.savedAt !== "number" ||
      navigation.savedAt < (snapshot.recoverySavedAt ?? 0) ||
      !Array.isArray(navigation.documents)
    )
      return snapshot;
    return normalizeSession({
      ...snapshot,
      activeDocumentId: navigation.activeDocumentId,
      viewMode: navigation.viewMode,
      splitPercent: navigation.splitPercent,
      theme: navigation.theme,
      documents: snapshot.documents.map((document) => {
        if (document.encrypted || plaintextExcluded.has(document.id)) return document;
        const view = navigation.documents.find(
          (item: { id?: string; revision?: number }) => item?.id === document.id && item.revision === document.revision,
        );
        // A sidecar written before natural-size zoom must not restore a pane-relative zoom.
        const zoomView = navigation.zoomUnits === "natural" ? view : undefined;
        return view
          ? {
              ...document,
              cursor: view.cursor,
              zoom: zoomView ? zoomView.zoom : document.zoom,
              zoomInitialized: zoomView ? zoomView.zoomInitialized : document.zoomInitialized,
              diagramScroll: view.diagramScroll,
              viewMode: view.viewMode,
            }
          : document;
      }),
    });
  } catch {
    return snapshot;
  }
}

/** Writes or clears a synchronous recovery copy. When the write fails (for example over quota), the stale
 * copy is removed so that loading falls through to the newer IndexedDB record. */
function writeRecoveryItem(key: string, value: string): boolean {
  try {
    globalThis.localStorage?.setItem(key, value);
    return true;
  } catch {
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      // Storage may be entirely unavailable; IndexedDB remains the durable copy.
    }
    return false;
  }
}

/**
 * Reads this tab's per-document journal back into one session. Throws when a listed document
 * record is missing or unreadable, so that loading falls through to the other saved copies.
 */
function readJournal(): WorkspaceSession | undefined {
  const storage = globalThis.localStorage;
  const raw = storage?.getItem(scopedKey(JOURNAL_SHELL_KEY));
  if (!storage || !raw) return undefined;
  const { documentIds, ...shell } = JSON.parse(raw) as { documentIds?: unknown; recoverySavedAt?: number };
  if (!Array.isArray(documentIds)) throw new Error("Invalid recovery journal");
  let recoverySavedAt = Number.isFinite(shell.recoverySavedAt) ? shell.recoverySavedAt! : 0;
  const documents = documentIds.map((id) => {
    const record = JSON.parse(storage.getItem(journalDocumentKey(String(id))) ?? "null") as {
      recoverySavedAt?: number;
      document?: DocumentSnapshot;
    } | null;
    if (!record?.document || typeof record.document.source !== "string") throw new Error("Missing recovery document");
    if (Number.isFinite(record.recoverySavedAt)) recoverySavedAt = Math.max(recoverySavedAt, record.recoverySavedAt!);
    return record.document;
  });
  return { ...shell, documents, recoverySavedAt } as unknown as WorkspaceSession;
}

function nextRecoveryTime(): number {
  lastRecoveryTime = Math.max(Date.now(), lastRecoveryTime + 1);
  return lastRecoveryTime;
}

function removeRecoveryItem(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    /* Storage may be unavailable. */
  }
}

/**
 * Writes the synchronous recovery journal for this tab. Only documents whose snapshot changed since
 * the last call are serialized (one record each), and the small session shell (tab order, active tab,
 * layout) is written only when it changed, so an edit costs one document rather than the whole session.
 * Returns false when a record could not be written; the stale journal is then removed so that loading
 * falls through to the newer IndexedDB session.
 */
export function saveWorkspaceRecovery(snapshot: WorkspaceSession): boolean {
  const { documents, activeDocumentId, recoverySavedAt: _previous, ...layout } = persistableWorkspace(snapshot);
  const savedAt = nextRecoveryTime();
  // If something else cleared this tab's journal (the user clearing site data), write everything again.
  try {
    if (journal.shell !== undefined && globalThis.localStorage?.getItem(scopedKey(JOURNAL_SHELL_KEY)) === null) {
      journal.shell = undefined;
      journal.documents.clear();
    }
  } catch {
    /* Storage may be unavailable. */
  }
  let saved = true;
  for (const document of documents) {
    if (journal.documents.get(document.id) === document) continue;
    if (writeRecoveryItem(journalDocumentKey(document.id), JSON.stringify({ recoverySavedAt: savedAt, document })))
      journal.documents.set(document.id, document);
    else {
      saved = false;
      journal.documents.delete(document.id);
    }
  }
  if (!saved) {
    removeRecoveryItem(scopedKey(JOURNAL_SHELL_KEY));
    journal.shell = undefined;
    return false;
  }
  const documentIds = documents.map((document) => document.id);
  const shell = JSON.stringify([documentIds, activeDocumentId, layout], stampRepository);
  if (shell === journal.shell) return true;
  if (
    !writeRecoveryItem(
      scopedKey(JOURNAL_SHELL_KEY),
      JSON.stringify({ ...layout, activeDocumentId, documentIds, recoverySavedAt: savedAt }),
    )
  ) {
    journal.shell = undefined;
    return false;
  }
  journal.shell = shell;
  // The first journal write replaces this tab's old whole-session copy.
  if (!journal.oldFormatRemoved) {
    removeRecoveryItem(scopedKey(RECOVERY_KEY));
    journal.oldFormatRemoved = true;
  }
  const open = new Set(documentIds);
  for (const id of [...journal.documents.keys()])
    if (!open.has(id)) {
      journal.documents.delete(id);
      removeRecoveryItem(journalDocumentKey(id));
    }
  return true;
}

/** Writes the whole session to the unscoped recovery copy that a tab with no copy of its own (a new browser
 * tab) starts from: when the page is hidden or closed and now and then while visible, not on every keystroke.
 */
export function saveSharedWorkspaceRecovery(snapshot: WorkspaceSession): boolean {
  lastSharedCopyAt = Date.now();
  return writeRecoveryItem(RECOVERY_KEY, JSON.stringify(recoverySnapshot(snapshot)));
}

export interface SaveWorkspaceOptions {
  /** Also refresh the shared copies (unscoped localStorage and IndexedDB records). */
  shared?: boolean;
}

/**
 * Backs the session up to IndexedDB with one `put` of this tab's record. The unscoped `current`
 * record is a second copy of the same session, for tabs that have no record of their own, so it is
 * refreshed only when `shared` is set, when the page is hidden, or every `SHARED_COPY_INTERVAL_MS`.
 */
export async function saveWorkspace(
  snapshot: WorkspaceSession,
  writeRecovery = true,
  options: SaveWorkspaceOptions = {},
): Promise<void> {
  const persistable = recoverySnapshot(snapshot);
  const recovered = writeRecovery ? saveWorkspaceRecovery(snapshot) : false;
  const shared = Boolean(options.shared) || writeRecovery || Date.now() - lastSharedCopyAt >= SHARED_COPY_INTERVAL_MS;
  if (shared) saveSharedWorkspaceRecovery(snapshot);
  try {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const timer = setTimeout(() => {
        transaction.abort();
        reject(new Error("Browser save timed out"));
      }, STORAGE_TIMEOUT_MS);
      // Protection can change while opening the database; never commit an obsolete plaintext copy.
      const current = persistableWorkspace(persistable);
      transaction.objectStore(STORE).put(current, scopedKey(CURRENT));
      if (shared) transaction.objectStore(STORE).put(current, CURRENT);
      transaction.oncomplete = () => {
        clearTimeout(timer);
        resolve();
      };
      transaction.onerror = transaction.onabort = () => {
        clearTimeout(timer);
        reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
      };
    });
    database.close();
    reportStorageWrite("workspace", true);
    reportWorkspaceBackend("indexeddb");
  } catch (error) {
    // IndexedDB is unavailable: the per-document journal is the copy, so bring it up to date.
    const saved = saveWorkspaceRecovery(snapshot);
    reportStorageWrite("workspace", saved || recovered);
    reportWorkspaceBackend(saved || recovered ? "localstorage" : "memory");
    if (!saved && !recovered) throw error;
  } finally {
    schedulePrune();
  }
}

/** Persists an active project recovery record alongside the workspace session. */
export async function saveActiveProject(value: unknown): Promise<void> {
  // Write the small recovery record synchronously first, so an immediate reload cannot race IndexedDB.
  // A failed write clears the stale copy so loading cannot prefer an older project state.
  const serialized = JSON.stringify(value);
  const recovered = writeRecoveryItem(scopedKey(ACTIVE_PROJECT_LEGACY_KEY), serialized);
  writeRecoveryItem(ACTIVE_PROJECT_LEGACY_KEY, serialized);
  try {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const timer = setTimeout(() => {
        transaction.abort();
        reject(new Error("Project recovery save timed out"));
      }, STORAGE_TIMEOUT_MS);
      transaction.objectStore(STORE).put(value, ACTIVE_PROJECT);
      transaction.objectStore(STORE).put(value, scopedKey(ACTIVE_PROJECT));
      transaction.oncomplete = () => {
        clearTimeout(timer);
        resolve();
      };
      transaction.onerror = transaction.onabort = () => {
        clearTimeout(timer);
        reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
      };
    });
    database.close();
    reportStorageWrite("project", true);
  } catch (error) {
    // IndexedDB recovery is optional when the synchronous fallback has succeeded.
    reportStorageWrite("project", recovered);
    if (!recovered) throw error;
  }
}

/** Loads the active project recovery record, if there is one. */
export async function loadActiveProject(): Promise<unknown | undefined> {
  try {
    const own = localStorage.getItem(scopedKey(ACTIVE_PROJECT_LEGACY_KEY));
    if (own) return JSON.parse(own) ?? undefined;
  } catch {
    // Fall through to IndexedDB.
  }
  try {
    const database = await openDatabase();
    const value = await new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readonly");
      const timer = setTimeout(() => {
        transaction.abort();
        reject(new Error("Project recovery timed out"));
      }, STORAGE_TIMEOUT_MS);
      const request = transaction.objectStore(STORE).get(scopedKey(ACTIVE_PROJECT));
      request.onsuccess = () => {
        if (request.result !== undefined) {
          clearTimeout(timer);
          resolve(request.result);
        } else {
          const legacyRequest = transaction.objectStore(STORE).get(ACTIVE_PROJECT);
          legacyRequest.onsuccess = () => {
            clearTimeout(timer);
            resolve(legacyRequest.result);
          };
          legacyRequest.onerror = () => {
            clearTimeout(timer);
            reject(legacyRequest.error);
          };
        }
      };
      request.onerror = transaction.onabort = () => {
        clearTimeout(timer);
        reject(request.error ?? transaction.error);
      };
    });
    database.close();
    if (value !== undefined) return value ?? undefined;
  } catch {
    // Fall through to the legacy browser-storage record.
  }
  try {
    const legacy = localStorage.getItem(ACTIVE_PROJECT_LEGACY_KEY);
    if (legacy) return JSON.parse(legacy) ?? undefined;
  } catch {
    /* Recovery may be unavailable. */
  }
  return undefined;
}

/** Removes the active-project recovery record from both supported browser stores. */
export async function clearActiveProject(): Promise<void> {
  writeRecoveryItem(scopedKey(ACTIVE_PROJECT_LEGACY_KEY), "null");
  try {
    globalThis.localStorage?.removeItem(ACTIVE_PROJECT_LEGACY_KEY);
  } catch {
    /* Continue with IndexedDB. */
  }
  try {
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      transaction.objectStore(STORE).delete(ACTIVE_PROJECT);
      transaction.objectStore(STORE).put(null, scopedKey(ACTIVE_PROJECT));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("Browser storage transaction was aborted"));
    });
    database.close();
  } catch {
    // The local-storage copy was already removed. IndexedDB recovery is best effort.
  }
}

/** Removes persisted plaintext before routing all future history operations to memory. */
export async function enableMemoryOnlyHistory(historyId: string): Promise<void> {
  // Route new versions to memory before touching IndexedDB, so a version recorded while the plaintext
  // is being removed cannot be written to disk.
  const created = !memoryOnlyHistories.has(historyId);
  if (created) memoryOnlyHistories.set(historyId, []);
  try {
    const database = await openDatabase();
    const persisted = await new Promise<DocumentVersion[]>((resolve, reject) => {
      const transaction = database.transaction(VERSION_STORE, "readwrite");
      const store = transaction.objectStore(VERSION_STORE);
      let found: DocumentVersion[] = [];
      const request = store.index("historyId").getAll(historyId);
      request.onsuccess = () => {
        found = request.result as DocumentVersion[];
        found.forEach((version) => store.delete(version.id));
      };
      transaction.oncomplete = () => resolve(found);
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not remove plaintext history"));
      transaction.onabort = () => reject(transaction.error ?? new Error("Could not remove plaintext history"));
    });
    database.close();
    const recorded = memoryOnlyHistories.get(historyId) ?? [];
    const persistedIds = new Set(persisted.map((version) => version.id));
    memoryOnlyHistories.set(historyId, [...persisted, ...recorded.filter((version) => !persistedIds.has(version.id))]);
  } catch (error) {
    if (created && !memoryOnlyHistories.get(historyId)?.length) memoryOnlyHistories.delete(historyId);
    throw error;
  }
}

export function startMemoryOnlyHistory(historyId: string): void {
  if (!memoryOnlyHistories.has(historyId)) memoryOnlyHistories.set(historyId, []);
}

export async function removePersistedDocument(documentId: string): Promise<void> {
  plaintextExcluded.add(documentId);
  const withoutDocument = (value: WorkspaceSession) => {
    const documents = value.documents.filter((document) => document.id !== documentId);
    return {
      ...value,
      documents,
      activeDocumentId: documents.some((d) => d.id === value.activeDocumentId)
        ? value.activeDocumentId
        : (documents[0]?.id ?? ""),
    };
  };
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const request = transaction.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        const value = cursor.value as WorkspaceSession;
        if (Array.isArray(value?.documents)) cursor.update(withoutDocument(value));
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error ?? new Error("Could not remove persisted plaintext"));
    });
  } finally {
    database.close();
  }
  try {
    const storage = globalThis.localStorage;
    if (!storage) return;
    journal.documents.delete(documentId);
    for (const key of Object.keys(storage)) {
      if (key.startsWith(journalDocumentPrefix)) {
        if (journalDocumentParts(key).documentId === documentId) storage.removeItem(key);
        continue;
      }
      if (key.startsWith(`${JOURNAL_SHELL_KEY}:`)) {
        const shell = JSON.parse(storage.getItem(key) ?? "null");
        if (Array.isArray(shell?.documentIds)) {
          const documentIds = shell.documentIds.filter((id: unknown) => id !== documentId);
          storage.setItem(
            key,
            JSON.stringify({
              ...shell,
              documentIds,
              activeDocumentId: documentIds.includes(shell.activeDocumentId)
                ? shell.activeDocumentId
                : (documentIds[0] ?? ""),
            }),
          );
        }
        continue;
      }
      if (![LEGACY_KEY, RECOVERY_KEY, NAVIGATION_KEY].some((prefix) => key === prefix || key.startsWith(`${prefix}:`)))
        continue;
      const raw = storage.getItem(key);
      if (raw) storage.setItem(key, JSON.stringify(withoutDocument(JSON.parse(raw))));
    }
  } catch {
    throw new Error("Could not remove plaintext recovery copies; password protection was not completed");
  }
}

export function discardMemoryOnlyHistory(historyId: string): void {
  memoryOnlyHistories.delete(historyId);
}
export async function disableMemoryOnlyHistory(historyId: string): Promise<void> {
  const versions = memoryOnlyHistories.get(historyId);
  if (!versions) return;
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(VERSION_STORE, "readwrite");
    const store = transaction.objectStore(VERSION_STORE);
    versions.forEach((version) => store.put(version));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not restore document history"));
    transaction.onabort = () => reject(transaction.error ?? new Error("Could not restore document history"));
  });
  database.close();
  memoryOnlyHistories.delete(historyId);
}
