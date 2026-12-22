// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  base64Length,
  describeImage,
  headerSize,
  imageAsPng,
  imageDataUrl,
  JPEG_QUALITY,
  MAX_IMAGE_BASE64_CHARS,
  MAX_IMAGE_FILE_BYTES,
  PNG_SWITCH_BYTES,
  prepareImage,
  scaledSize,
  sniffImage,
  type AiImage,
  type ImageCodec,
} from "./image-prep";

// jsdom's Blob has no arrayBuffer.
Blob.prototype.arrayBuffer ??= function (this: Blob) {
  return new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(this);
  });
};

const bytes = (...parts: Array<string | number[]>) =>
  new Uint8Array(parts.flatMap((part) => (typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part)));
const be32 = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
const be16 = (value: number) => [value >> 8, value & 255];
const le16 = (value: number) => [value & 255, value >> 8];
const le24 = (value: number) => [value & 255, (value >> 8) & 255, value >> 16];

const png = (width: number, height: number) =>
  bytes([0x89], "PNG\r\n\x1a\n", be32(13), "IHDR", be32(width), be32(height));
const jpeg = (width: number, height: number) =>
  bytes([0xff, 0xd8, 0xff, 0xe1], be16(6), "Exif", [0xff, 0xc0], be16(17), [8], be16(height), be16(width), [3, 0, 0]);
const gif = (width: number, height: number) => bytes("GIF89a", le16(width), le16(height));
const webpX = (width: number, height: number) =>
  bytes("RIFF", [0, 0, 0, 0], "WEBPVP8X", [10, 0, 0, 0, 0, 0, 0, 0], le24(width - 1), le24(height - 1));
const webpLossy = (width: number, height: number) =>
  bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ", [0, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a], le16(width), le16(height));
const webpLossless = (width: number, height: number) => {
  const bits = ((width - 1) | ((height - 1) << 14)) >>> 0;
  return bytes(
    "RIFF",
    [0, 0, 0, 0],
    "WEBPVP8L",
    [0, 0, 0, 0, 0x2f],
    [bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24],
    [0, 0, 0, 0, 0],
  );
};

/** Decodes to a given size; each encoding is as large as `weigh` says. */
function codec(width: number, height: number, weigh: (type: string, pixels: number) => number = () => 100) {
  const close = vi.fn();
  const encode = vi.fn(
    async (_image, size: { width: number; height: number }, type: AiImage["mediaType"], _quality?: number) =>
      new Blob([new Uint8Array(weigh(type, size.width * size.height))], { type }),
  );
  return { close, encode, decode: vi.fn(async () => ({ width, height, close })) } satisfies ImageCodec & {
    close: unknown;
  };
}
const messageFor = async (file: Blob, with_: ImageCodec = codec(100, 100)) => {
  const result = await prepareImage(file, with_);
  return result.ok ? "" : result.message;
};

describe("image checks", () => {
  it("knows a format by its content, not its name", () => {
    expect(sniffImage(png(1, 1))).toBe("png");
    expect(sniffImage(jpeg(1, 1))).toBe("jpeg");
    expect(sniffImage(gif(1, 1))).toBe("gif");
    expect(sniffImage(webpX(1, 1))).toBe("webp");
    expect(sniffImage(bytes([0, 0, 0, 24], "ftypheic"))).toBe("heic");
    expect(sniffImage(bytes("%PDF-1.7"))).toBe("pdf");
    expect(sniffImage(bytes('<?xml version="1.0"?>\n<svg xmlns="x">'))).toBe("svg");
    expect(sniffImage(bytes("<html>"))).toBe("unknown");
    expect(sniffImage(bytes("BM123456789012"))).toBe("unknown");
  });

  it("reads the declared size from each header", () => {
    for (const [format, make] of [
      ["png", png],
      ["jpeg", jpeg],
      ["gif", gif],
      ["webp", webpX],
      ["webp", webpLossy],
      ["webp", webpLossless],
    ] as const)
      expect(headerSize(make(1234, 567), format)).toEqual({ width: 1234, height: 567 });
    expect(headerSize(bytes([0xff, 0xd8, 0xff, 0xd9]), "jpeg")).toBeUndefined();
  });

  it("scales the long edge down to 2576 and never up", () => {
    expect(scaledSize(3024, 4032)).toEqual({ width: 1932, height: 2576 });
    expect(scaledSize(4032, 3024)).toEqual({ width: 2576, height: 1932 });
    expect(scaledSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(scaledSize(10000, 1)).toEqual({ width: 2576, height: 1 });
    expect(base64Length(4)).toBe(8);
  });

  it("refuses with a plain message and never decodes what it refuses early", async () => {
    const unused = codec(100, 100);
    const big = { size: MAX_IMAGE_FILE_BYTES + 1 } as Blob;
    expect(await messageFor(big, unused)).toBe("That image file is over 20 MB. Nothing was added.");
    expect(await messageFor(new Blob([bytes([0, 0, 0, 24], "ftypheic")]), unused)).toMatch(/^HEIC photos/);
    expect(await messageFor(new Blob(["<svg></svg>"]), unused)).toMatch(/^SVG files/);
    expect(await messageFor(new Blob(["%PDF-1.4"]), unused)).toMatch(/^PDF files/);
    expect(await messageFor(new Blob(["hello"], { type: "image/png" }), unused)).toBe(
      "That file is not a PNG, JPEG, WebP or GIF image. Nothing was added.",
    );
    expect(await messageFor(new Blob([png(40000, 100)]), unused)).toMatch(/40000 × 100 pixels, too large/);
    expect(await messageFor(new Blob([jpeg(20000, 20000)]), unused)).toMatch(/too large to open/);
    expect(unused.decode).not.toHaveBeenCalled();
    const broken = { ...codec(1, 1), decode: vi.fn(async () => Promise.reject(new Error("bad"))) };
    expect(await messageFor(new Blob([png(100, 100)]), broken)).toBe(
      "That image could not be opened. It may be damaged. Nothing was added.",
    );
  });

  it("refuses sides under 32 pixels, before or after scaling, and releases the bitmap", async () => {
    const tiny = codec(31, 200);
    expect(await messageFor(new Blob([png(31, 200)]), tiny)).toMatch(/at least 32 pixels/);
    expect(tiny.close).toHaveBeenCalledOnce();
    expect(await messageFor(new Blob([png(9000, 100)]), codec(9000, 100))).toMatch(/too long and narrow/);
  });

  it("keeps a small PNG, scaled, and releases the bitmap", async () => {
    const phone = codec(3024, 4032);
    const result = await prepareImage(new Blob([jpeg(4032, 3024)]), phone);
    expect(result).toMatchObject({
      ok: true,
      image: { mediaType: "image/png", width: 1932, height: 2576, bytes: 100 },
    });
    expect(phone.close).toHaveBeenCalledOnce();
    expect(phone.decode).toHaveBeenCalledOnce();
  });

  it("uses JPEG when the PNG is over 1.5 MB", async () => {
    const photo = codec(2000, 1000, (type) => (type === "image/png" ? PNG_SWITCH_BYTES + 1 : 3000));
    const result = await prepareImage(new Blob([png(2000, 1000)]), photo);
    expect(result).toMatchObject({ ok: true, image: { mediaType: "image/jpeg", bytes: 3000 } });
    expect(photo.encode.mock.calls[1]![3]).toBe(JPEG_QUALITY);
  });

  it("shrinks further until the base64 is under 5 MB", async () => {
    const noisy = codec(2576, 2576, (_type, pixels) => pixels);
    const result = await prepareImage(new Blob([png(2576, 2576)]), noisy);
    if (!result.ok) throw new Error(result.message);
    expect(result.image.width).toBeLessThan(2576);
    expect(result.image.data.length).toBeLessThan(MAX_IMAGE_BASE64_CHARS);
  });

  it("says so when encoding fails", async () => {
    const failing = { ...codec(100, 100), encode: vi.fn(async () => Promise.reject(new Error("no"))) };
    expect(await messageFor(new Blob([png(100, 100)]), failing)).toMatch(/could not be prepared/);
  });

  it("describes the result and gives PNG for the clipboard", async () => {
    const image: AiImage = { mediaType: "image/png", data: btoa("abc"), width: 64, height: 40, bytes: 3000 };
    expect(describeImage(image)).toBe("PNG, 64 × 40 pixels, 3 KB");
    expect(imageDataUrl(image)).toBe(`data:image/png;base64,${btoa("abc")}`);
    expect((await imageAsPng(image, codec(1, 1))).size).toBe(3);
    const converting = codec(64, 40);
    expect((await imageAsPng({ ...image, mediaType: "image/jpeg" }, converting)).type).toBe("image/png");
    expect(converting.close).toHaveBeenCalledOnce();
  });
});
