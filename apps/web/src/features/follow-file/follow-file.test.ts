import { describe, expect, it } from "vitest";
import {
  decodeDiskText,
  encodeDiskText,
  lineEnding,
  minimalChange,
  planWrite,
  versionDue,
  withLineEnding,
} from "./follow-file";
import { followedDocuments } from "./followed-documents";
import { editorValueChange } from "../../doc-text";

const apply = (text: string, change: { from: number; to: number; insert: string }) =>
  text.slice(0, change.from) + change.insert + text.slice(change.to);

describe("follow file", () => {
  it("plans a write only over the file as last seen, whatever its line endings", () => {
    expect(planWrite("a\r\nb", "a\r\nb", "a\nc")).toBe("write");
    expect(planWrite("a\nb", "a\r\nb", "a\nc")).toBe("write");
    expect(planWrite("a", "c", "c")).toBe("current");
    expect(planWrite("a", "b", "c")).toBe("conflict");
  });

  it("reads the line ending from the file, falling back to what was last seen", () => {
    expect(lineEnding("a\r\nb\r\n")).toBe("\r\n");
    expect(lineEnding("a\nb")).toBe("\n");
    expect(lineEnding("", "a\r\nb")).toBe("\r\n");
    expect(lineEnding("one line")).toBe("\n");
    expect(withLineEnding("a\r\nb\nc", "\r\n")).toBe("a\r\nb\r\nc");
  });

  it("keeps a byte order mark through decode and encode", () => {
    const bytes = Uint8Array.from([0xef, 0xbb, 0xbf, 0x61]);
    expect(decodeDiskText(bytes)).toEqual({ text: "a", bom: true });
    expect(encodeDiskText(decodeDiskText(bytes))).toEqual(bytes);
    expect(decodeDiskText(Uint8Array.from([0x61]))).toEqual({ text: "a", bom: false });
    expect(() => encodeDiskText({ text: "x".repeat(500_001), bom: false })).toThrow("text limit");
  });

  it("allows one version per five minutes", () => {
    expect(versionDue(undefined, 0)).toBe(true);
    expect(versionDue(0, 299_999)).toBe(false);
    expect(versionDue(0, 300_000)).toBe(true);
  });

  it("replaces only the changed part", () => {
    for (const [before, after] of [
      ["abc", "abXc"],
      ["abXc", "abc"],
      ["aaa", "aa"],
      ["", "new"],
      ["same", "same"],
    ] as const)
      expect(apply(before, minimalChange(before, after))).toBe(after);
    expect(minimalChange("one\ntwo\nthree", "one\n2\nthree")).toEqual({ from: 4, to: 7, insert: "2" });
  });

  it("replaces the whole editor text unless the document is followed", () => {
    expect(editorValueChange("a", "one two", "one 2")).toEqual({ from: 0, to: 7, insert: "one 2" });
    followedDocuments.add("a");
    expect(editorValueChange("a", "one two", "one 2")).toEqual({ from: 4, to: 7, insert: "2" });
    expect(editorValueChange("a", "x\ny", "x\r\ny")).toMatchObject({ insert: "" });
    followedDocuments.clear();
  });
});
