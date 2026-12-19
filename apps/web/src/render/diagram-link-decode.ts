// Decodes diagram links from other PlantUML tools back into source. It only parses the text it is given and
// inflates it locally with DecompressionStream; the link is never fetched, so the diagram text goes nowhere.

export type DiagramLinkService = "plantuml.com" | "PlantText" | "Kroki";
export interface DecodedDiagramLink {
  service: DiagramLinkService;
  source: string;
}

/** Decoded text above this is refused, so a small link cannot inflate into something huge. Matches the import limit. */
export const MAX_DECODED_BYTES = 500_000;
const MAX_LINK_LENGTH = 200_000;
const PLANTUML_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const OUTPUT_SEGMENT = /^(uml|png|svg|txt|img|dpng|dsvg|eps|epstext|pdf|ascii|utxt|map|base64)$/i;

export class DiagramLinkError extends Error {}

function parseLink(text: string): URL | undefined {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_LINK_LENGTH || /\s/.test(trimmed) || !/^https:\/\//i.test(trimmed))
    return undefined;
  try {
    return new URL(trimmed);
  } catch {
    return undefined;
  }
}

/** Which service a pasted text is a diagram link for, without decoding it. Cheap enough to run on every keystroke. */
export function diagramLinkService(text: string): DiagramLinkService | undefined {
  return identify(parseLink(text))?.service;
}

function identify(url: URL | undefined): { service: DiagramLinkService; code: string } | undefined {
  if (!url || url.username || url.password) return undefined;
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);
  if (host === "plantuml.com" || host === "www.plantuml.com") {
    // /plantuml/<output>/[<index>/]<code>, e.g. /plantuml/svg/0/SyfFKj2r...
    const at = segments.findIndex((segment, index) => index <= 1 && OUTPUT_SEGMENT.test(segment));
    const code = segments.at(-1);
    if (segments[0]?.toLowerCase() !== "plantuml" || at < 0 || segments.length <= at + 1 || !code) return undefined;
    return { service: "plantuml.com", code: decodeURIComponent(code) };
  }
  if (host === "planttext.com" || host === "www.planttext.com") {
    const code = url.searchParams.get("text");
    return code ? { service: "PlantText", code } : undefined;
  }
  if (host === "kroki.io") {
    if (segments.length !== 3 || !/^(c4)?plantuml$/i.test(segments[0]!)) return undefined;
    return { service: "Kroki", code: decodeURIComponent(segments[2]!) };
  }
  return undefined;
}

function plantumlBase64(code: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let count = 0;
  for (const char of code) {
    const value = PLANTUML_ALPHABET.indexOf(char);
    if (value < 0) throw new DiagramLinkError("The link has characters PlantUML never produces.");
    bits = (bits << 6) | value;
    count += 6;
    if (count >= 8) {
      count -= 8;
      out.push((bits >> count) & 0xff);
      bits &= (1 << count) - 1;
    }
  }
  return Uint8Array.from(out);
}

function base64Url(code: string): Uint8Array {
  const standard = code.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(standard) || standard.length % 4 === 1)
    throw new DiagramLinkError("The Kroki link is not valid base64.");
  const binary = atob(standard);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function inflate(bytes: Uint8Array, format: "deflate" | "deflate-raw"): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DECODED_BYTES) {
      void reader.cancel();
      throw new DiagramLinkError("The diagram in this link is larger than 500 kB, so it was not opened.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function inflateLenient(bytes: Uint8Array, format: "deflate" | "deflate-raw"): Promise<Uint8Array> {
  // PlantUML pads its last base64 group with zero bytes after the end of the stream; some engines reject them.
  let lastError: unknown;
  for (let trim = 0; trim <= 2 && trim < bytes.length; trim++) {
    try {
      return await inflate(bytes.subarray(0, bytes.length - trim), format);
    } catch (error) {
      if (error instanceof DiagramLinkError) throw error;
      lastError = error;
    }
  }
  throw new DiagramLinkError("The link does not hold a PlantUML diagram that could be decoded.", { cause: lastError });
}

function withStartEnd(text: string): string {
  // plantuml.com and Kroki add the @startuml lines themselves, so links usually carry only the body.
  const body = text.replace(/\r\n?/g, "\n").trim();
  return /^\s*@start\w+/im.test(body) ? body + "\n" : `@startuml\n${body}\n@enduml\n`;
}

async function decodeCode(service: DiagramLinkService, code: string): Promise<string> {
  let bytes: Uint8Array;
  if (service === "Kroki") {
    const raw = base64Url(code);
    bytes = await inflateLenient(raw, raw[0] === 0x78 ? "deflate" : "deflate-raw");
  } else if (/^~h/i.test(code)) {
    const hex = code.slice(2);
    if (!/^([0-9a-f]{2})+$/i.test(hex)) throw new DiagramLinkError("The ~h link is not valid hexadecimal.");
    if (hex.length / 2 > MAX_DECODED_BYTES) throw new DiagramLinkError("The diagram in this link is too large.");
    bytes = Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16));
  } else if (/^~[^1]/.test(code)) {
    throw new DiagramLinkError("This link uses an encoding variant that is not supported.");
  } else {
    bytes = await inflateLenient(plantumlBase64(code.replace(/^~1/, "")), "deflate-raw");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new DiagramLinkError("The link does not decode to text.");
  }
  if (!text.trim() || text.includes("\u0000")) throw new DiagramLinkError("The link does not decode to a diagram.");
  return withStartEnd(text);
}

/** Decodes a plantuml.com, PlantText or Kroki diagram link; undefined when the text is not one of those. */
export async function decodeDiagramLink(text: string): Promise<DecodedDiagramLink | undefined> {
  let found: ReturnType<typeof identify>;
  try {
    found = identify(parseLink(text));
  } catch {
    throw new DiagramLinkError("The link could not be read.");
  }
  if (!found) return undefined;
  return { service: found.service, source: await decodeCode(found.service, found.code) };
}
