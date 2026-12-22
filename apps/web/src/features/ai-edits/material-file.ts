import { MAX_AI_MATERIAL_BYTES, utf8Length } from "./prompt";

export type MaterialLoad = { ok: true; material: string } | { ok: false; message: string };

const LIMIT_KB = MAX_AI_MATERIAL_BYTES / 1024;
const NOT_TEXT = "That file is not a text file. Nothing was added.";
const tooLarge = (bytes: number) =>
  `That would make the material ${Math.ceil(bytes / 1024)} KB, over the ${LIMIT_KB} KB limit. Nothing was added.`;

/** UTF-8, or UTF-16 with a byte order mark (some database tools save that). Throws for anything else. */
function decode(bytes: Uint8Array): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  // Control characters other than tab, line breaks, form feed and escape mean binary data.
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0e-\x1a\x1c-\x1f]/.test(text)) throw new Error("binary");
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Reads a local text file into the material: it fills an empty field and is otherwise appended after a blank
 * line. Only the text is kept, never the file's name. `current` is read after the file, so typing meanwhile is
 * not lost.
 */
export async function loadMaterialFile(file: Blob, current: () => string): Promise<MaterialLoad> {
  // UTF-16 takes up to twice the bytes of the same UTF-8 text; anything bigger cannot fit, so it is not read.
  if (file.size > 2 * MAX_AI_MATERIAL_BYTES + 2) return { ok: false, message: tooLarge(file.size) };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { ok: false, message: "That file could not be read. Nothing was added." };
  }
  let text: string;
  try {
    text = decode(bytes);
  } catch {
    return { ok: false, message: NOT_TEXT };
  }
  if (!text.trim()) return { ok: false, message: "That file is empty. Nothing was added." };
  const before = current();
  const material = before.trim() ? `${before.replace(/\n+$/, "")}\n\n${text}` : text;
  const size = utf8Length(material);
  return size > MAX_AI_MATERIAL_BYTES ? { ok: false, message: tooLarge(size) } : { ok: true, material };
}
