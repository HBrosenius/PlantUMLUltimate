import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WritableFileHandle } from "./file-service";
import {
  hasWritePermission,
  isPermissionError,
  loadDocumentFileLinks,
  saveDocumentFileLinks,
  writePermission,
  type DocumentFileLink,
} from "./document-file-links";

beforeEach(() => {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, "IDBKeyRange", { configurable: true, value: IDBKeyRange });
});

// Plain objects stand in for handles: functions cannot be cloned into the fake database.
const stored = (name: string, following = false): DocumentFileLink => ({
  handle: { name } as unknown as WritableFileHandle,
  snapshot: { source: `text of ${name}`, lastModified: 1, size: 1 },
  following,
});

describe("stored document file links", () => {
  it("keeps the links over a reload, with whether follow was on", async () => {
    await saveDocumentFileLinks("window-1", new Map([["a", stored("a.puml", true)]]));
    const loaded = await loadDocumentFileLinks("window-1");
    expect(loaded.get("a")).toMatchObject({ handle: { name: "a.puml" }, following: true });
    expect(loaded.get("a")?.snapshot?.source).toBe("text of a.puml");
  });

  it("keeps and removes the links of each window on its own", async () => {
    await saveDocumentFileLinks("window-1", new Map([["a", stored("one.puml")]]));
    await saveDocumentFileLinks("window-2", new Map([["a", stored("two.puml")]]));
    await saveDocumentFileLinks("window-2", new Map());
    expect([...(await loadDocumentFileLinks("window-1")).values()].map((link) => link.handle.name)).toEqual([
      "one.puml",
    ]);
    expect((await loadDocumentFileLinks("window-2")).size).toBe(0);
    await saveDocumentFileLinks("window-1", new Map([["b", stored("b.puml")]]));
    expect([...(await loadDocumentFileLinks("window-1")).keys()]).toEqual(["b"]);
  });
});

const handle = (query: string, request = "granted") =>
  ({
    name: "a.puml",
    queryPermission: vi.fn().mockResolvedValue(query),
    requestPermission: vi.fn().mockResolvedValue(request),
  }) as unknown as WritableFileHandle;

describe("document file links", () => {
  it("asks for permission again only when it has lapsed", async () => {
    const granted = handle("granted");
    expect(await writePermission(granted)).toBe(true);
    expect(granted.requestPermission).not.toHaveBeenCalled();
    const lapsed = handle("prompt");
    expect(await writePermission(lapsed)).toBe(true);
    expect(lapsed.requestPermission).toHaveBeenCalled();
    expect(await writePermission(handle("prompt", "denied"))).toBe(false);
  });

  it("reports a lapsed permission without asking", async () => {
    const lapsed = handle("prompt");
    expect(await hasWritePermission(lapsed)).toBe(false);
    expect(lapsed.requestPermission).not.toHaveBeenCalled();
  });

  it("recognises permission errors", () => {
    expect(isPermissionError(new DOMException("x", "NotAllowedError"))).toBe(true);
    expect(isPermissionError(new Error("x"))).toBe(false);
  });
});
