import { describe, expect, it } from "vitest";
import { loadMaterialFile } from "./material-file";
import { MAX_AI_MATERIAL_BYTES } from "./prompt";

const load = (content: BlobPart, current = "") => loadMaterialFile(new Blob([content]), () => current);

describe("loadMaterialFile", () => {
  it("fills an empty field, with line endings as a field shows them", async () => {
    expect(await load("a\r\nb\n")).toEqual({ ok: true, material: "a\nb\n" });
    expect(await load("x", "  \n")).toEqual({ ok: true, material: "x" });
  });

  it("appends after a blank line", async () => {
    expect(await load("second", "first\n")).toEqual({ ok: true, material: "first\n\nsecond" });
  });

  it("reads UTF-8 and UTF-16 with a byte order mark", async () => {
    expect(await load(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toEqual({ ok: true, material: "a" });
    expect(await load(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x62, 0]))).toEqual({ ok: true, material: "ab" });
    expect(await load(new Uint8Array([0xfe, 0xff, 0, 0x61]))).toEqual({ ok: true, material: "a" });
  });

  it.each([
    ["a NUL byte", new Uint8Array([0x61, 0, 0x62])],
    ["bytes that are not UTF-8", new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
  ])("refuses %s", async (_name, bytes) => {
    expect(await load(bytes)).toEqual({ ok: false, message: "That file is not a text file. Nothing was added." });
  });

  it("refuses an empty file and one that cannot be read", async () => {
    expect(await load("")).toMatchObject({ ok: false, message: "That file is empty. Nothing was added." });
    const broken = { size: 3, arrayBuffer: () => Promise.reject(new Error("gone")) } as unknown as Blob;
    expect(await loadMaterialFile(broken, () => "")).toMatchObject({
      ok: false,
      message: "That file could not be read. Nothing was added.",
    });
  });

  it("refuses a file that would pass the limit, alone or appended", async () => {
    expect(await load("x".repeat(MAX_AI_MATERIAL_BYTES))).toMatchObject({ ok: true });
    for (const result of [
      await load("x".repeat(MAX_AI_MATERIAL_BYTES + 1)),
      await load("x".repeat(3 * MAX_AI_MATERIAL_BYTES)),
      await load("more", "x".repeat(MAX_AI_MATERIAL_BYTES - 2)),
    ]) {
      expect(result).toMatchObject({ ok: false });
      expect(result.ok ? "" : result.message).toMatch(/over the 100 KB limit/);
    }
  });
});
