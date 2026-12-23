// The app link: `<app address>#diagram=1.<base64url of raw deflate of UTF-8 JSON {kind, name, source}>`. Everything a
// link holds is untrusted text, so decoding checks all of it. Nothing here fetches anything.

import { detectDiagramKind, reclassifyStoredKind, type DiagramKind } from "@plantuml-studio/review-core";
import { isDiagramKind } from "@plantuml-studio/document-format/diagram-kinds";
import { inflateCapped, MAX_DECODED_BYTES, MAX_LINK_LENGTH } from "../../render/capped-inflate";
import { deflateRaw } from "../../render/deflate";
import { APP_LINK_KEY } from "./app-link-store";

export const APP_LINK_VERSION = 1;
/** Longer links are copied with a warning: some chat and email apps cut them. */
export const LONG_LINK_LENGTH = 8_000;
/** Longer links are not copied. */
export const MAX_COPIED_LINK_LENGTH = 32_000;
export const MAX_NAME_LENGTH = 200;

export interface SharedDiagram {
  kind: DiagramKind;
  name: string;
  source: string;
}

export class AppLinkError extends Error {}

const damaged = () =>
  new AppLinkError(
    "This link is damaged or incomplete, so nothing was opened. Some chat and email apps cut long links: ask the sender to copy it again, or to send a snapshot file.",
  );
const tooLarge = () => new AppLinkError("The diagram in this link is too large, so it was not opened.");

/** A name as plain text: no control characters and nothing that reorders the text around it. */
export const cleanName = (name: string) =>
  name
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[\p{Cc}\u2028\u2029]+/gu, " ")
    .trim();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) throw damaged();
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/**
 * The link for a diagram, built on the address the app runs at (so it works self-hosted and under a sub-path).
 * Undefined when the diagram is too large for a link at all.
 */
export function encodeAppLink(appAddress: string, diagram: SharedDiagram): string | undefined {
  const name = [...cleanName(diagram.name)].slice(0, MAX_NAME_LENGTH).join("");
  const json = JSON.stringify({ kind: diagram.kind, name, source: diagram.source });
  if (json.length > MAX_DECODED_BYTES) return undefined;
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > MAX_DECODED_BYTES) return undefined;
  const url = new URL(appAddress);
  url.search = "";
  url.hash = "";
  const link = `${url.href}#${APP_LINK_KEY}${APP_LINK_VERSION}.${toBase64Url(deflateRaw(bytes))}`;
  return link.length > MAX_COPIED_LINK_LENGTH ? undefined : link;
}

/** `payload` is what follows `diagram=`. */
export async function decodeAppLink(payload: string): Promise<SharedDiagram> {
  if (payload.length > MAX_LINK_LENGTH) throw tooLarge();
  const match = /^(\d{1,6})\.(.*)$/s.exec(payload);
  if (!match) throw damaged();
  if (Number(match[1]) > APP_LINK_VERSION)
    throw new AppLinkError(
      "This link was made by a newer version of PlantUML Ultimate, so it was not opened. Reload to update the app, then open the link again.",
    );
  if (Number(match[1]) !== APP_LINK_VERSION) throw damaged();
  const packed = fromBase64Url(match[2]!);
  if (typeof DecompressionStream === "undefined") throw new AppLinkError("This browser cannot read app links.");
  let value: unknown;
  try {
    const bytes = await inflateCapped(packed, "deflate-raw", tooLarge);
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    if (error instanceof AppLinkError) throw error;
    throw damaged();
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw damaged();
  const { kind, name = "", source } = value as Record<string, unknown>;
  if (typeof source !== "string" || !source.trim() || source.includes("\u0000")) throw damaged();
  if (typeof name !== "string" || name.length > 2 * MAX_NAME_LENGTH || name.includes("\u0000")) throw damaged();
  if ([...name].length > MAX_NAME_LENGTH) throw damaged();
  if (kind !== undefined && typeof kind !== "string") throw damaged();
  return {
    kind: isDiagramKind(kind) ? reclassifyStoredKind(kind, source) : (detectDiagramKind(source) ?? "plantuml"),
    name: cleanName(name),
    source,
  };
}
