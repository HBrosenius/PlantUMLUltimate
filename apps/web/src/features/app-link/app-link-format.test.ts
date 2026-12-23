import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  cleanName,
  decodeAppLink,
  encodeAppLink,
  MAX_COPIED_LINK_LENGTH,
  MAX_NAME_LENGTH,
  type SharedDiagram,
} from "./app-link-format";

const APP = "https://example.test/tools/puml/?new=gantt#collaboration=abc";
const source = "@startuml\nAlice -> Bob : héllo 👋 日本\n@enduml\n";
const diagram: SharedDiagram = { kind: "sequence", name: "Login flow", source };
const payloadOf = (link: string) => link.slice(link.indexOf("#diagram=") + "#diagram=".length);
const packed = (bytes: Uint8Array | string) => `1.${Buffer.from(deflateRawSync(bytes)).toString("base64url")}`;
const json = (value: unknown) => packed(JSON.stringify(value));
/** Text that does not compress, so the link grows with it. */
function noise(length: number): string {
  let seed = 7;
  return Array.from({ length }, () => {
    seed = (seed * 48271) % 2147483647;
    return String.fromCharCode(33 + (seed % 90));
  }).join("");
}

describe("app link round trip", () => {
  it("is built on the app's own address without query or fragment", () => {
    const link = encodeAppLink(APP, diagram)!;
    expect(link).toMatch(/^https:\/\/example\.test\/tools\/puml\/#diagram=1\.[A-Za-z0-9_-]+$/);
  });

  it.each([
    ["Unicode", diagram],
    ["CRLF and tabs", { ...diagram, source: "@startuml\r\nclass A\r\n\tclass B\r\n@enduml\r\n", kind: "class" }],
    ["a large source", { ...diagram, source: "@startuml\n" + "Alice -> Bob : hello\n".repeat(5000) + "@enduml\n" }],
    ["the generic kind", { ...diagram, kind: "plantuml", name: "" }],
    ["a Kanban board", { kind: "kanban", name: "Board", source: "@startwbs\n* B <<kanban>>\n** To do\n@endwbs\n" }],
  ] as [string, SharedDiagram][])("keeps %s", async (_, value) => {
    await expect(decodeAppLink(payloadOf(encodeAppLink(APP, value)!))).resolves.toEqual(value);
  });

  it("removes control and bidi characters from the name and caps its length", async () => {
    expect(cleanName("  a\u202eb\u0007c\nd\u2066 ")).toBe("ab c d");
    const link = encodeAppLink(APP, { ...diagram, name: "😀".repeat(500) })!;
    expect([...(await decodeAppLink(payloadOf(link))).name]).toHaveLength(MAX_NAME_LENGTH);
  });

  it("makes no link for a diagram that is too large", () => {
    expect(encodeAppLink(APP, { ...diagram, source: noise(MAX_COPIED_LINK_LENGTH) })).toBeUndefined();
    expect(encodeAppLink(APP, { ...diagram, source: "a".repeat(600_000) })).toBeUndefined();
    expect(encodeAppLink(APP, { ...diagram, source: "é".repeat(260_000) })).toBeUndefined();
  });
});

describe("reading a link", () => {
  const whole = payloadOf(encodeAppLink(APP, diagram)!);

  it.each([
    ["an empty value", ""],
    ["no version", "abcd"],
    ["version 0", "0.abcd"],
    ["no data", "1."],
    ["characters outside base64url", "1.ab%20cd"],
    ["an impossible base64 length", "1.abcde"],
    ["a truncated link", whole.slice(0, whole.length - 12)],
    ["a link cut in the middle", whole.slice(0, Math.floor(whole.length / 2))],
    ["data that is not deflate", "1.__________8"],
    ["text that is not JSON", packed("@startuml")],
    ["bytes that are not UTF-8", packed(Uint8Array.from([34, 0xff, 0xfe, 34]))],
    ["JSON that is not an object", json([1])],
    ["null", json(null)],
    ["no source", json({ kind: "class", name: "x" })],
    ["a blank source", json({ source: "  \n" })],
    ["a source that is not text", json({ source: 4 })],
    ["a NUL in the source", json({ source: "a\u0000b" })],
    ["a NUL in the name", json({ source, name: "a\u0000b" })],
    ["a name that is not text", json({ source, name: {} })],
    ["a name that is too long", json({ source, name: "n".repeat(MAX_NAME_LENGTH + 1) })],
    ["a kind that is not text", json({ source, kind: 3 })],
  ])("refuses %s as damaged", async (_, payload) => {
    await expect(decodeAppLink(payload)).rejects.toThrow("damaged or incomplete");
  });

  it("says when a link is from a newer version", async () => {
    await expect(decodeAppLink(`2.${whole.slice(2)}`)).rejects.toThrow("newer version");
  });

  it("refuses links and contents that are too large", async () => {
    await expect(decodeAppLink(`1.${"A".repeat(200_000)}`)).rejects.toThrow("too large");
    await expect(decodeAppLink(json({ source: "a".repeat(500_001) }))).rejects.toThrow("too large");
  });

  it("detects the kind when it is missing or unknown", async () => {
    const value = "@startuml\nclass A\n@enduml\n";
    await expect(decodeAppLink(json({ source: value }))).resolves.toMatchObject({ kind: "class", name: "" });
    await expect(decodeAppLink(json({ source: value, kind: "hologram" }))).resolves.toMatchObject({ kind: "class" });
    await expect(decodeAppLink(json({ source: "hello" }))).resolves.toMatchObject({ kind: "plantuml" });
  });
});
