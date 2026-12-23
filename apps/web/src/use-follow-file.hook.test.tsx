// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./recent-files", () => ({ rememberRecentFile: vi.fn(async () => undefined) }));

import { useDocumentFiles } from "./use-document-files";
import { followedDocuments } from "./features/follow-file/followed-documents";
import type { FileSnapshot, WritableFileHandle } from "./file-service";
import type { DocumentSnapshot } from "./workspace-storage";

const SOURCE = "@startuml\nA -> B\n@enduml\n";
const BOM = [0xef, 0xbb, 0xbf];

/** A file on "disk" that another program can rewrite. A write lands when the stream is closed. */
class FakeDisk {
  bytes: Uint8Array;
  modified = 1;
  writes = 0;
  aborted = 0;
  permission: PermissionState = "granted";
  requested: PermissionState = "granted";
  failWrite: Error | undefined;
  failRead: Error | undefined;
  /** Runs while a write is in progress, before it lands. */
  duringWrite: (() => void | Promise<void>) | undefined;
  handle: WritableFileHandle;

  constructor(
    text = SOURCE,
    readonly name = "board.puml",
  ) {
    this.bytes = new TextEncoder().encode(text);
    this.handle = {
      name,
      queryPermission: vi.fn(async () => this.permission),
      requestPermission: vi.fn(async () => this.requested),
      getFile: async () => {
        if (this.failRead) throw this.failRead;
        return new File([Uint8Array.from(this.bytes)], name, { lastModified: this.modified });
      },
      createWritable: vi.fn(async () => {
        if (this.failWrite) throw this.failWrite;
        let pending = new Uint8Array();
        return {
          write: async (data: string | Uint8Array | Blob) => {
            pending = Uint8Array.from(data as Uint8Array);
            await this.duringWrite?.();
          },
          close: async () => {
            this.writes += 1;
            this.modified += 1;
            this.bytes = pending;
          },
          abort: async () => {
            this.aborted += 1;
          },
        };
      }),
    };
  }
  /** Text including any byte order mark. */
  get raw() {
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(this.bytes);
  }
  get text() {
    return new TextDecoder().decode(this.bytes);
  }
  set(text: string) {
    this.bytes = new TextEncoder().encode(text);
    this.modified += 1;
  }
}

const doc = (id: string, patch: Partial<DocumentSnapshot> = {}): DocumentSnapshot => ({
  id,
  historyId: `history-${id}`,
  diagramKind: "sequence",
  source: SOURCE,
  fileName: `${id}.puml`,
  dirty: false,
  fileCopy: "file",
  zoom: 1,
  cursor: { line: 1, column: 1 },
  revision: 0,
  ...patch,
});

function setup(files: Record<string, FakeDisk> = { a: new FakeDisk() }, docs?: DocumentSnapshot[]) {
  const initial = docs ?? Object.keys(files).map((id) => doc(id, { source: files[id]!.text }));
  const handles = new Map(Object.entries(files).map(([id, disk]) => [id, disk.handle]));
  const snapshots = new Map<string, FileSnapshot>(
    Object.entries(files).map(([id, disk]) => [id, { source: disk.text, lastModified: 1, size: disk.bytes.length }]),
  );
  const spies = {
    recordDocumentVersion: vi.fn(async (..._args: unknown[]) => ({})),
    reportError: vi.fn(),
    setInteractionMessage: vi.fn(),
    notifySuccess: vi.fn(),
  };
  const view = renderHook(() => {
    const [state, setState] = useState({ documents: initial, activeId: initial[0]!.id });
    const store = useRef(state);
    store.current = state;
    const fileHandles = useRef(handles);
    const fileSnapshots = useRef(snapshots);
    const snoozed = useRef(new Map<string, number>());
    const patch = (id: string, change: Partial<DocumentSnapshot>) =>
      setState((s) => ({ ...s, documents: s.documents.map((d) => (d.id === id ? { ...d, ...change } : d)) }));
    const [tabControls] = useState(() => ({
      addDocument: vi.fn(() => "added"),
      setDocumentHistoryId: vi.fn(),
      setDocumentBaselineVersionId: vi.fn(),
      updateDocumentFormat: vi.fn(patch),
      getDocument: (id: string) => store.current.documents.find((d) => d.id === id),
      replaceDocumentFromFile: vi.fn((id: string, input: Partial<DocumentSnapshot>, dirty = false) =>
        patch(id, { ...input, dirty }),
      ),
    }));
    const tabs = { ...tabControls, ...state };
    const active = state.documents.find((d) => d.id === state.activeId) ?? state.documents[0]!;
    const result = useDocumentFiles({
      hydrated: true,
      workspace: { source: active.source, fileName: active.fileName } as never,
      setWorkspace: vi.fn(),
      tabs,
      fileHandles,
      fileSnapshots,
      externalCheckSnoozedUntil: snoozed,
      refreshHistoryControls: vi.fn(),
      resetSelection: vi.fn(),
      ...spies,
    });
    return { ...result, tabs, setState, patch, fileHandles, fileSnapshots, snoozed };
  });
  const h = {
    ...view,
    ...spies,
    get files() {
      return view.result.current;
    },
    doc: (id = "a") => view.result.current.tabs.getDocument(id)!,
    edit(source: string, id = "a") {
      act(() =>
        view.result.current.setState((s) => ({
          ...s,
          documents: s.documents.map((d) =>
            d.id === id ? { ...d, source, dirty: true, revision: (d.revision ?? 0) + 1 } : d,
          ),
        })),
      );
    },
    activate(id: string) {
      act(() => view.result.current.setState((s) => ({ ...s, activeId: id })));
    },
    async follow(id = "a") {
      await act(() => view.result.current.follow.toggle(id));
    },
  };
  return h;
}

const wait = async (ms: number) => {
  // Reading a File takes real event loop turns, so time is advanced in steps.
  for (let passed = 0; passed < ms; passed += 100)
    await act(() => vi.advanceTimersByTimeAsync(Math.min(100, ms - passed)));
  await settle();
};
const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await act(() => new Promise<void>((done) => setImmediate(done)));
};

const visibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};

const edited = (line: string) => SOURCE.replace("@enduml", `${line}\n@enduml`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  followedDocuments.clear();
  Reflect.deleteProperty(document, "visibilityState");
});

describe("turning following on and off", () => {
  it("asks for write permission in the call and stays off when it is denied", async () => {
    const disk = new FakeDisk();
    disk.permission = "prompt";
    disk.requested = "denied";
    const h = setup({ a: disk });
    await h.follow();
    expect(disk.handle.requestPermission).toHaveBeenCalledWith({ mode: "readwrite" });
    expect(h.files.follow.isFollowing("a")).toBe(false);
    expect(h.setInteractionMessage).toHaveBeenCalledWith(expect.stringContaining("permission to write"));
    h.edit(edited("x"));
    await wait(2_000);
    expect(disk.writes).toBe(0);
  });

  it("is offered only for a standalone plain-text tab with a writable handle", async () => {
    const h = setup({ a: new FakeDisk(), b: new FakeDisk(), c: new FakeDisk() }, [
      doc("a"),
      doc("b", { native: true }),
      doc("c", { historyId: "project-history-p-c" }),
      doc("d"),
    ]);
    expect(["a", "b", "c", "d"].map((id) => h.files.follow.available(id))).toEqual([true, false, false, false]);
  });

  it("writes edits that were already unsaved when it was turned on", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    h.edit(edited("early"));
    await h.follow();
    await wait(400);
    expect(disk.text).toBe(edited("early"));
    expect(h.doc().dirty).toBe(false);
  });

  it("forgets the setting when the tab closes, becomes native or loses its handle", async () => {
    const h = setup({ a: new FakeDisk(), b: new FakeDisk(), c: new FakeDisk() });
    for (const id of ["a", "b", "c"]) await h.follow(id);
    act(() => h.files.setState((s) => ({ ...s, documents: s.documents.filter((d) => d.id !== "a") })));
    act(() => h.files.patch("b", { native: true }));
    h.files.fileHandles.current.delete("c");
    act(() => h.files.patch("c", { fileCopy: "new" }));
    expect(["a", "b", "c"].map((id) => h.files.follow.isFollowing(id))).toEqual([false, false, false]);
    expect(followedDocuments.size).toBe(0);
  });

  it("leaves everything as before while off", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    h.edit(edited("local"));
    await wait(3_000);
    expect(disk.writes).toBe(0);
    disk.set(edited("outside"));
    await wait(1_000);
    expect(h.files.externalConflict).toBeUndefined();
    await wait(1_000);
    expect(h.files.externalConflict).toMatchObject({ documentId: "a" });
    await h.follow();
    await h.follow();
    expect(h.files.follow.isFollowing("a")).toBe(false);
  });
});

describe("writing", () => {
  it("writes 400 ms after the last edit and records no version", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("one"));
    await wait(300);
    h.edit(edited("two"));
    await wait(300);
    expect(disk.writes).toBe(0);
    await wait(100);
    expect(disk.writes).toBe(1);
    expect(disk.text).toBe(edited("two"));
    expect(h.doc().dirty).toBe(false);
    expect(h.recordDocumentVersion).not.toHaveBeenCalled();
    expect(h.notifySuccess).not.toHaveBeenCalled();
    expect(h.files.fileSaveState).toBeUndefined();
  });

  it("writes immediately on Save and records a saved version", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("saved"));
    await act(() => h.files.saveDocument());
    await settle();
    expect(disk.text).toBe(edited("saved"));
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "saved",
      undefined,
      expect.objectContaining({ source: edited("saved"), historyId: "history-a" }),
    );
    expect(h.files.fileSaveState).toMatchObject({ status: "saved" });
    await wait(2_000);
    expect(disk.writes).toBe(1);
  });

  it("writes the edited document after another tab was activated", async () => {
    const a = new FakeDisk();
    const b = new FakeDisk(SOURCE, "other.puml");
    const h = setup({ a, b });
    await h.follow("a");
    h.edit(edited("for a"), "a");
    h.activate("b");
    await wait(400);
    expect(a.text).toBe(edited("for a"));
    expect(b.writes).toBe(0);
  });

  it("writes at once when the browser tab is hidden", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("before hiding"));
    visibility("hidden");
    await settle();
    expect(disk.text).toBe(edited("before hiding"));
    h.edit(edited("while hidden"));
    await settle();
    expect(disk.text).toBe(edited("while hidden"));
  });

  it("writes edits made during a write afterwards, one write at a time", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    let release: () => void = () => undefined;
    disk.duringWrite = () => new Promise<void>((done) => (release = done));
    h.edit(edited("first"));
    await wait(400);
    h.edit(edited("second"));
    await wait(2_000);
    expect(disk.handle.createWritable).toHaveBeenCalledTimes(1);
    disk.duringWrite = undefined;
    await act(async () => release());
    await wait(400);
    expect(disk.text).toBe(edited("second"));
    expect(disk.writes).toBe(2);
    expect(h.doc().dirty).toBe(false);
    expect(h.files.externalConflict).toBeUndefined();
  });

  it("does not write over an outside change, and raises the conflict instead", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("local"));
    disk.set(edited("outside"));
    await wait(400);
    expect(disk.writes).toBe(0);
    expect(disk.text).toBe(edited("outside"));
    expect(h.files.externalConflict).toMatchObject({
      documentId: "a",
      baseSource: SOURCE,
      localSource: edited("local"),
      external: { source: edited("outside") },
    });
    expect(h.doc().dirty).toBe(true);
  });

  it("abandons a write when the file changes while it is being prepared", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    disk.duringWrite = () => {
      disk.duringWrite = undefined;
      disk.set(edited("outside"));
    };
    h.edit(edited("local"));
    await wait(1_000);
    expect(disk.aborted).toBe(1);
    expect(disk.text).toBe(edited("outside"));
    expect(h.files.externalConflict).toMatchObject({ localSource: edited("local") });
  });

  it("only marks clean when the file already says what the editor says", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    disk.set(edited("same"));
    h.edit(edited("same"));
    await wait(400);
    expect(disk.writes).toBe(0);
    expect(h.doc().dirty).toBe(false);
    expect(h.files.externalConflict).toBeUndefined();
  });

  it("keeps the edits and shows an error after a failed write, without retrying by itself", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    disk.failWrite = new Error("The file is locked");
    h.edit(edited("kept"));
    await wait(5_000);
    expect(disk.handle.createWritable).toHaveBeenCalledTimes(1);
    expect(h.doc()).toMatchObject({ dirty: true, source: edited("kept") });
    expect(h.files.fileSaveState).toMatchObject({ documentId: "a", status: "error" });
    expect(h.files.fileSaveState?.message).toContain("The file is locked");
    h.edit(edited("kept longer"));
    await wait(400);
    expect(disk.handle.createWritable).toHaveBeenCalledTimes(2);
    expect(h.reportError).toHaveBeenCalledTimes(1);
    disk.failWrite = undefined;
    await act(() => h.files.saveDocument());
    await settle();
    expect(disk.text).toBe(edited("kept longer"));
    expect(h.doc().dirty).toBe(false);
  });

  it("asks for permission again on Save after it was lost", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    disk.permission = "prompt";
    disk.requested = "denied";
    h.edit(edited("x"));
    await act(() => h.files.saveDocument());
    await settle();
    expect(disk.writes).toBe(0);
    expect(h.files.fileSaveState?.message).toContain("Permission to write");
  });

  it("reports a file that cannot be read once, and recovers when it is back", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    disk.failRead = new DOMException("The file is gone", "NotFoundError");
    await wait(5_000);
    expect(h.files.fileSaveState).toMatchObject({ status: "error", label: "Cannot read file" });
    expect(h.reportError).not.toHaveBeenCalled();
    disk.failRead = undefined;
    await wait(1_000);
    expect(h.files.fileSaveState).toBeUndefined();
  });
});

describe("line endings and byte order mark", () => {
  const crlf = SOURCE.replace(/\n/g, "\r\n");

  it("writes CRLF back to a CRLF file, although the editor works with LF", async () => {
    const disk = new FakeDisk(crlf);
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("lf from the editor"));
    await wait(400);
    expect(disk.text).toBe(edited("lf from the editor").replace(/\n/g, "\r\n"));
    expect(h.doc().dirty).toBe(false);
  });

  it("does not see normalised endings as a change", async () => {
    const disk = new FakeDisk(crlf);
    const h = setup({ a: disk });
    await h.follow();
    h.edit(SOURCE);
    await wait(2_000);
    expect(disk.writes).toBe(0);
    expect(h.doc().dirty).toBe(false);
    expect(h.files.externalConflict).toBeUndefined();
  });

  it("keeps a byte order mark, and does not add one", async () => {
    const marked = new FakeDisk();
    marked.bytes = Uint8Array.from([...BOM, ...new TextEncoder().encode(SOURCE)]);
    const plain = new FakeDisk();
    const h = setup({ a: marked, b: plain });
    await h.follow("a");
    await h.follow("b");
    h.edit(edited("x"), "a");
    h.edit(edited("x"), "b");
    await wait(400);
    expect(marked.raw).toBe(`\uFEFF${edited("x")}`);
    expect(plain.raw).toBe(edited("x"));
  });
});

describe("outside changes", () => {
  it("loads them about every second into a clean tab, without a dialog or a message", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.setInteractionMessage.mockClear();
    disk.set(edited("runner"));
    await wait(1_000);
    expect(h.doc()).toMatchObject({ source: edited("runner"), dirty: false });
    expect(h.files.externalConflict).toBeUndefined();
    expect(h.setInteractionMessage).not.toHaveBeenCalled();
    expect(disk.writes).toBe(0);
  });

  it("records at most one version before a reload per five minutes", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    for (const card of ["one", "two", "three"]) {
      disk.set(edited(card));
      await wait(1_000);
    }
    expect(h.doc().source).toBe(edited("three"));
    expect(h.recordDocumentVersion).toHaveBeenCalledTimes(1);
    expect(h.recordDocumentVersion).toHaveBeenCalledWith(
      "before-restore",
      "Before external reload",
      expect.objectContaining({ source: SOURCE }),
    );
    vi.setSystemTime(Date.now() + 5 * 60_000);
    disk.set(edited("four"));
    await wait(1_000);
    expect(h.recordDocumentVersion).toHaveBeenCalledTimes(2);
  });

  it("writes the local version after Keep local changes", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("mine"));
    disk.set(edited("theirs"));
    await wait(400);
    act(() => h.files.keepLocalExternalConflict());
    await wait(1_400);
    expect(disk.text).toBe(edited("mine"));
    expect(h.doc().dirty).toBe(false);
    expect(h.files.externalConflict).toBeUndefined();
  });

  it("writes an applied merge", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("mine"));
    disk.set(edited("theirs"));
    await wait(400);
    await act(() => h.files.applyExternalConflictMerge(edited("theirs\nmine")));
    await wait(400);
    expect(disk.text).toBe(edited("theirs\nmine"));
    expect(h.doc().dirty).toBe(false);
  });

  it("leaves a clean tab after Reload external", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("mine"));
    disk.set(edited("theirs"));
    await wait(400);
    await act(() => h.files.reloadExternalConflict());
    await wait(2_000);
    expect(h.doc()).toMatchObject({ source: edited("theirs"), dirty: false });
    expect(disk.writes).toBe(0);
  });

  it("neither overwrites nor nags after Check again later, then asks again", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("mine"));
    disk.set(edited("theirs"));
    await wait(400);
    act(() => h.files.dismissExternalConflict());
    h.edit(edited("mine, more"));
    await wait(30_000);
    expect(h.files.externalConflict).toBeUndefined();
    expect(disk.text).toBe(edited("theirs"));
    expect(h.doc()).toMatchObject({ source: edited("mine, more"), dirty: true });
    await wait(31_000);
    expect(h.files.externalConflict).toMatchObject({ localSource: edited("mine, more") });
  });

  it("asks at once on Save while the question was put off", async () => {
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    h.edit(edited("mine"));
    disk.set(edited("theirs"));
    await wait(400);
    act(() => h.files.dismissExternalConflict());
    await act(() => h.files.saveDocument());
    await settle();
    expect(h.files.externalConflict).toMatchObject({ documentId: "a" });
    expect(disk.writes).toBe(0);
  });
});

describe("with a second writer", () => {
  /** A repeatable pseudo-random sequence. */
  const random = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const lines = (text: string) => text.split(/\r?\n/).filter((line) => line.startsWith("'"));
  const add = (text: string, line: string) => text.replace("@enduml", `${line}\n@enduml`);

  it.each([1, 2, 3, 4])("loses no edit from either side (seed %i)", async (seed) => {
    const next = random(seed * 7919);
    const disk = new FakeDisk();
    const h = setup({ a: disk });
    await h.follow();
    const made: string[] = [];
    let conflicts = 0;
    const outside = () => {
      const line = `' runner ${made.length}`;
      made.push(line);
      disk.set(add(disk.text, line));
    };
    const resolve = async () => {
      const conflict = h.files.externalConflict;
      if (!conflict) return;
      conflicts += 1;
      const merged = [...new Set([...lines(conflict.external.source), ...lines(conflict.localSource)])];
      await act(() => h.files.applyExternalConflictMerge(merged.reduce(add, SOURCE)));
    };
    for (let step = 0; step < 60; step += 1) {
      const choice = next();
      // The dialog is modal, so the user cannot edit while it is open.
      if (choice < 0.35 && !h.files.externalConflict) {
        const line = `' user ${made.length}`;
        made.push(line);
        h.edit(add(h.doc().source, line));
      } else if (choice < 0.65) outside();
      else if (choice < 0.75) disk.duringWrite = () => ((disk.duringWrite = undefined), outside());
      else if (choice < 0.85) await resolve();
      await wait(100 + Math.floor(next() * 5) * 100);
    }
    disk.duringWrite = undefined;
    for (let round = 0; round < 5; round += 1) {
      await resolve();
      await wait(1_500);
    }
    expect(h.files.externalConflict).toBeUndefined();
    expect(conflicts).toBeGreaterThan(0);
    expect(lines(disk.text).sort()).toEqual([...made].sort());
    expect(h.doc()).toMatchObject({ source: disk.text, dirty: false });
  });
});
