import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { deflateRaw } from "./deflate";
import { decodeDiagramLink, diagramLinkService, MAX_DECODED_BYTES } from "./diagram-link-decode";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
/** PlantUML's own encoder: pads the last group with zero bytes, so output length is a multiple of 4. */
function plantumlEncode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i]!, bytes[i + 1] ?? 0, bytes[i + 2] ?? 0];
    out += [a >> 2, ((a & 3) << 4) | (b >> 4), ((b & 15) << 2) | (c >> 6), c & 63].map((n) => ALPHABET[n]).join("");
  }
  return out;
}
const body = "Bob -> Alice : héllo\nAlice --> Bob : ok";
const full = `@startuml\n${body}\n@enduml\n`;
const code = (text: string) => plantumlEncode(deflateRaw(new TextEncoder().encode(text)));
const kroki = (text: string) =>
  Buffer.from(deflateSync(Buffer.from(text), { level: 9 }))
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

describe("decodeDiagramLink", () => {
  it("decodes a real plantuml.com link", async () => {
    const decoded = await decodeDiagramLink("https://www.plantuml.com/plantuml/uml/SyfFKj2rKt3CoKnELR1Io4ZDoSa70000");
    expect(decoded?.service).toBe("plantuml.com");
    expect(decoded?.source).toBe("@startuml\nBob -> Alice : hello\n@enduml\n");
  });
  it("round-trips the encoder through every plantuml.com path form", async () => {
    for (const path of ["uml", "png", "svg", "txt", "svg/0", "png/1"]) {
      const decoded = await decodeDiagramLink(`https://plantuml.com/plantuml/${path}/${code(body)}`);
      expect(decoded?.source).toBe(full);
    }
    expect((await decodeDiagramLink(`https://www.plantuml.com/plantuml/svg/~1${code(body)}`))?.source).toBe(full);
  });
  it("keeps an existing @start block unchanged", async () => {
    expect((await decodeDiagramLink(`https://www.plantuml.com/plantuml/uml/${code(full)}`))?.source).toBe(full);
  });
  it("decodes ~h hexadecimal links", async () => {
    const hex = Buffer.from(body).toString("hex");
    expect((await decodeDiagramLink(`https://www.plantuml.com/plantuml/svg/~h${hex}`))?.source).toBe(full);
  });
  it("decodes PlantText links", async () => {
    const decoded = await decodeDiagramLink(`https://www.planttext.com/?text=${code(body)}`);
    expect(decoded).toEqual({ service: "PlantText", source: full });
  });
  it("decodes Kroki links, which are zlib wrapped", async () => {
    const decoded = await decodeDiagramLink(`https://kroki.io/plantuml/svg/${kroki(body)}`);
    expect(decoded).toEqual({ service: "Kroki", source: full });
    expect((await decodeDiagramLink(`https://kroki.io/c4plantuml/png/${kroki(body)}`))?.source).toBe(full);
  });
  it("ignores text that is not a recognised link", async () => {
    for (const text of [
      "",
      "@startuml\nA -> B\n@enduml",
      "https://example.com/plantuml/svg/abc",
      "http://www.plantuml.com/plantuml/svg/abc",
      "https://kroki.io/mermaid/svg/abc",
      "https://www.planttext.com/",
      "https://user:pw@kroki.io/plantuml/svg/abc",
    ])
      expect(await decodeDiagramLink(text)).toBeUndefined();
    expect(diagramLinkService("https://kroki.io/plantuml/svg/abc")).toBe("Kroki");
    expect(diagramLinkService("hello")).toBeUndefined();
  });
  it("rejects malformed links with a readable error", async () => {
    await expect(decodeDiagramLink("https://www.plantuml.com/plantuml/svg/!!!!")).rejects.toThrow(/characters/);
    await expect(decodeDiagramLink("https://www.plantuml.com/plantuml/svg/AAAAAAAA")).rejects.toThrow(/decoded/);
    await expect(decodeDiagramLink("https://www.plantuml.com/plantuml/svg/~0abcd")).rejects.toThrow(/variant/);
    await expect(decodeDiagramLink("https://www.plantuml.com/plantuml/svg/~hzz")).rejects.toThrow(/hex/);
    await expect(decodeDiagramLink("https://kroki.io/plantuml/svg/@@@")).rejects.toThrow(/base64/);
  });
  it("refuses a decompression bomb", async () => {
    const bomb = deflateSync(Buffer.alloc(MAX_DECODED_BYTES + 1, "a"));
    await expect(decodeDiagramLink(`https://kroki.io/plantuml/svg/${bomb.toString("base64url")}`)).rejects.toThrow(
      /larger than 500 kB/,
    );
  });
});
