import { describe, expect, it, vi } from "vitest";
import type { WritableFileHandle } from "./file-service";
import { hasWritePermission, isPermissionError, writePermission } from "./document-file-links";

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
