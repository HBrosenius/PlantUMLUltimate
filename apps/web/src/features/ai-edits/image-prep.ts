/**
 * Turns a chosen, pasted or dropped picture into what a provider is sent: checked by content, turned upright,
 * scaled, put on white and re-encoded. Re-encoding also drops metadata such as where a photo was taken.
 * Nothing here stores or logs anything.
 */
export interface AiImage {
  mediaType: "image/png" | "image/jpeg";
  /** Base64, without a data URL prefix. */
  data: string;
  width: number;
  height: number;
  /** Size of the encoded file. */
  bytes: number;
}

export const MAX_IMAGE_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 2576;
export const MIN_IMAGE_EDGE = 32;
/** Refused from the file header, before decoding: decoding these would take hundreds of megabytes. */
export const MAX_SOURCE_EDGE = 30_000;
export const MAX_SOURCE_PIXELS = 120_000_000;
export const PNG_SWITCH_BYTES = 1.5 * 1024 * 1024;
export const MAX_IMAGE_BASE64_CHARS = 5_000_000;
export const JPEG_QUALITY = 0.9;
const SHRINK_STEP = 0.8;

export type ImageFormat = "png" | "jpeg" | "webp" | "gif";
interface Size {
  width: number;
  height: number;
}

const ascii = (bytes: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...bytes.subarray(from, from + length));

/** The format by content; the file's name and declared type are not trusted. */
export function sniffImage(bytes: Uint8Array): ImageFormat | "heic" | "svg" | "pdf" | "unknown" {
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a") return "gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "webp";
  if (ascii(bytes, 4, 4) === "ftyp" && /^(hei[cxms]|hevc|mif1|msf1)$/.test(ascii(bytes, 8, 4))) return "heic";
  if (ascii(bytes, 0, 5) === "%PDF-") return "pdf";
  const start = new TextDecoder().decode(bytes.subarray(0, 1000)).trimStart();
  if (start.startsWith("<") && /<svg[\s>]/i.test(start)) return "svg";
  return "unknown";
}

/** The size the file header declares, or undefined when it cannot be found (decoding then decides). */
export function headerSize(bytes: Uint8Array, format: ImageFormat): Size | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = (width: number, height: number) => ({ width, height });
  if (format === "png") return bytes.length >= 24 ? size(view.getUint32(16), view.getUint32(20)) : undefined;
  if (format === "gif") return bytes.length >= 10 ? size(view.getUint16(6, true), view.getUint16(8, true)) : undefined;
  if (format === "webp") {
    if (bytes.length < 30) return undefined;
    const chunk = ascii(bytes, 12, 4);
    const uint24 = (at: number) => view.getUint16(at, true) + bytes[at + 2]! * 65536;
    if (chunk === "VP8X") return size(uint24(24) + 1, uint24(27) + 1);
    if (chunk === "VP8 ") return size(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    if (chunk !== "VP8L") return undefined;
    const bits = view.getUint32(21, true);
    return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  // JPEG: walk the segments to the start-of-frame marker.
  let at = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) at += 1;
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return size(view.getUint16(at + 7), view.getUint16(at + 5));
    else at += 2 + view.getUint16(at + 2);
  }
  return undefined;
}

/** Scales down, never up, so that the long edge is at most `maxEdge`. */
export function scaledSize(width: number, height: number, maxEdge = MAX_IMAGE_EDGE): Size {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const base64Length = (bytes: number) => 4 * Math.ceil(bytes / 3);

export interface DecodedImage extends Size {
  close(): void;
}

/** The browser's part, replaced in unit tests: jsdom can neither decode nor draw. */
export interface ImageCodec {
  decode(file: Blob): Promise<DecodedImage>;
  /** Draws the whole picture at `size` on a white background and encodes it. */
  encode(image: DecodedImage, size: Size, type: AiImage["mediaType"], quality?: number): Promise<Blob>;
}

export const browserCodec: ImageCodec = {
  // For a GIF this is its first frame. "from-image" applies a photo's EXIF orientation.
  decode: (file) => createImageBitmap(file, { imageOrientation: "from-image" }),
  async encode(image, { width, height }, type, quality) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, width, height);
      context.imageSmoothingQuality = "high";
      context.drawImage(image as ImageBitmap, 0, 0, width, height);
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Not encoded."))), type, quality),
      );
    } finally {
      // Frees the pixel buffer now rather than at the next collection.
      canvas.width = canvas.height = 0;
    }
  },
};

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => reject(new Error("Not read."));
    reader.readAsDataURL(blob);
  });
}

export type ImagePreparation = { ok: true; image: AiImage } | { ok: false; message: string };

const refuse = (reason: string): ImagePreparation => ({ ok: false, message: `${reason} Nothing was added.` });
const UNSUPPORTED = {
  heic: "HEIC photos are not supported. Save or export the photo as JPEG or PNG and choose that.",
  svg: "SVG files are not supported. Export the diagram as PNG and choose that.",
  pdf: "PDF files are not supported. Take a screenshot of the page and choose that.",
  unknown: "That file is not a PNG, JPEG, WebP or GIF image.",
};
const DAMAGED = "That image could not be opened. It may be damaged.";
const pixels = ({ width, height }: Size) => `${width} × ${height} pixels`;

export async function prepareImage(file: Blob, codec: ImageCodec = browserCodec): Promise<ImagePreparation> {
  if (file.size > MAX_IMAGE_FILE_BYTES)
    return refuse(`That image file is over ${MAX_IMAGE_FILE_BYTES / 1024 / 1024} MB.`);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return refuse("That file could not be read.");
  }
  const format = sniffImage(bytes);
  if (format === "heic" || format === "svg" || format === "pdf" || format === "unknown")
    return refuse(UNSUPPORTED[format]);
  const declared = headerSize(bytes, format);
  if (
    declared &&
    (Math.max(declared.width, declared.height) > MAX_SOURCE_EDGE ||
      declared.width * declared.height > MAX_SOURCE_PIXELS)
  )
    return refuse(`That image is ${pixels(declared)}, too large to open here. Make a smaller copy and choose that.`);
  let decoded: DecodedImage;
  try {
    decoded = await codec.decode(new Blob([bytes], { type: `image/${format}` }));
  } catch {
    return refuse(DAMAGED);
  }
  try {
    if (Math.min(decoded.width, decoded.height) < MIN_IMAGE_EDGE)
      return refuse(`That image is ${pixels(decoded)}. Each side must be at least ${MIN_IMAGE_EDGE} pixels.`);
    let size = scaledSize(decoded.width, decoded.height);
    while (Math.min(size.width, size.height) >= MIN_IMAGE_EDGE) {
      let mediaType: AiImage["mediaType"] = "image/png";
      let blob = await codec.encode(decoded, size, mediaType);
      if (blob.size > PNG_SWITCH_BYTES) {
        mediaType = "image/jpeg";
        blob = await codec.encode(decoded, size, mediaType, JPEG_QUALITY);
      }
      if (base64Length(blob.size) < MAX_IMAGE_BASE64_CHARS)
        return { ok: true, image: { mediaType, data: await toBase64(blob), ...size, bytes: blob.size } };
      size = scaledSize(size.width, size.height, Math.floor(Math.max(size.width, size.height) * SHRINK_STEP));
    }
    return refuse(
      `That image is too long and narrow: scaled to fit, one side would be under ${MIN_IMAGE_EDGE} pixels. Crop it first.`,
    );
  } catch {
    return refuse("That image could not be prepared for sending.");
  } finally {
    decoded.close();
  }
}

export const imageDataUrl = (image: AiImage) => `data:${image.mediaType};base64,${image.data}`;
export const imageTypeName = (image: AiImage) => (image.mediaType === "image/png" ? "PNG" : "JPEG");

/** "PNG, 1200 × 800 pixels, 45 KB" */
export const describeImage = (image: AiImage) =>
  `${imageTypeName(image)}, ${pixels(image)}, ${Math.max(1, Math.round(image.bytes / 1024))} KB`;

/** The clipboard takes PNG only, so a JPEG is converted. */
export async function imageAsPng(image: AiImage, codec: ImageCodec = browserCodec): Promise<Blob> {
  // Not `fetch` of a data URL: the content security policy does not let a page connect to one.
  const bytes = Uint8Array.from(atob(image.data), (character) => character.charCodeAt(0));
  const blob = new Blob([bytes], { type: image.mediaType });
  if (image.mediaType === "image/png") return blob;
  const decoded = await codec.decode(blob);
  try {
    return await codec.encode(decoded, decoded, "image/png");
  } finally {
    decoded.close();
  }
}
