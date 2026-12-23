import { openLaunchedAppLink } from "./features/app-link/app-link-store";
import type { GitOrigin } from "./features/git/git-origin";
import { MERMAID_FILE } from "./mermaid-events";
import type { DiagramKind } from "./model";
import { rasterExportError, svgRasterDimensions } from "./raster-export-limits";

export interface WritableFileHandle {
  readonly name: string;
  queryPermission?(options: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  isSameEntry?(other: WritableFileHandle): Promise<boolean>;
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: string | Uint8Array | Blob): Promise<void>;
    close(): Promise<void>;
    abort?(): Promise<void>;
  }>;
}

interface FilePickerWindow extends Window {
  showOpenFilePicker?: (options: object) => Promise<WritableFileHandle[]>;
  showSaveFilePicker?: (options: object) => Promise<WritableFileHandle>;
  launchQueue?: {
    setConsumer(consumer: (params: { files: WritableFileHandle[]; targetURL?: string }) => void): void;
  };
}

export interface OpenedDocument {
  importedSource?: boolean;
  /** Set when the source was opened from GitHub; the tab remembers it. */
  githubOrigin?: GitOrigin;
  /** Given when the kind is already known; otherwise it is read from the source, which must then be complete. */
  diagramKind?: DiagramKind;
  source: string;
  fileName: string;
  handle?: WritableFileHandle;
  lastModified?: number;
  size?: number;
}

export interface FileSnapshot {
  source: string;
  lastModified: number;
  size: number;
  rawDigest?: string;
  native?: boolean;
}

export interface OpenedFileBytes {
  importedSource?: boolean;
  githubOrigin?: GitOrigin;
  diagramKind?: DiagramKind;
  kind: "native" | "legacy";
  bytes: Uint8Array;
  source?: string;
  fileName: string;
  handle?: WritableFileHandle;
  lastModified: number;
  size: number;
}

const NATIVE_MAGIC = new TextEncoder().encode("PUMLUDOC");
async function readBoundedText(file: File, limit = 500_000): Promise<string> {
  if (file.size > limit) throw new Error(`File exceeds the ${Math.round(limit / 1000)} kB text limit`);
  return file.text();
}

export function isPortableDocument(bytes: Uint8Array): boolean {
  return bytes.length >= NATIVE_MAGIC.length && NATIVE_MAGIC.every((byte, index) => bytes[index] === byte);
}

export async function readDocumentFile(file: File, handle?: WritableFileHandle): Promise<OpenedFileBytes> {
  if (file.size > 64 * 1024 * 1024) throw new Error("Document exceeds the 64 MiB file limit");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const native = isPortableDocument(bytes);
  if (!native && bytes.length > 500_000) throw new Error("PlantUML source exceeds the 500 kB text limit");
  return {
    kind: native ? "native" : "legacy",
    bytes,
    ...(native ? {} : { source: new TextDecoder("utf-8", { fatal: true }).decode(bytes) }),
    fileName: file.name,
    ...(handle ? { handle } : {}),
    lastModified: file.lastModified,
    size: file.size,
  };
}
export async function readDocumentBytes(handle: WritableFileHandle): Promise<OpenedFileBytes> {
  return readDocumentFile(await handle.getFile(), handle);
}

export async function readFileSnapshot(handle: WritableFileHandle): Promise<FileSnapshot> {
  const file = await handle.getFile();
  return { source: await readBoundedText(file), lastModified: file.lastModified, size: file.size };
}

export async function readPlantUmlDocument(handle: WritableFileHandle): Promise<OpenedDocument> {
  const file = await handle.getFile();
  return {
    source: await readBoundedText(file),
    fileName: file.name,
    handle,
    lastModified: file.lastModified,
    size: file.size,
  };
}

export function registerLaunchFileConsumer(
  onOpen: (document: OpenedDocument) => void | Promise<void>,
  onError: (error: unknown) => void,
): boolean {
  const launchQueue = (window as FilePickerWindow).launchQueue;
  if (!launchQueue) return false;
  launchQueue.setConsumer((params) => {
    for (const handle of params.files) void readPlantUmlDocument(handle).then(onOpen).catch(onError);
  });
  return true;
}

export function registerDocumentLaunchConsumer(
  onOpen: (document: OpenedFileBytes) => void | Promise<void>,
  onError: (error: unknown, fileName: string) => void,
  /** Mermaid files are handed over unread: they are converted, never opened as they are. */
  onMermaid: (handle: WritableFileHandle) => unknown,
): boolean {
  const launchQueue = (window as FilePickerWindow).launchQueue;
  if (!launchQueue) return false;
  launchQueue.setConsumer((params) => {
    // An installed app that reuses its window gets a followed link here instead of navigating to it.
    if (params.targetURL) openLaunchedAppLink(params.targetURL);
    for (const handle of params.files)
      if (MERMAID_FILE.test(handle.name)) void onMermaid(handle);
      else
        void readDocumentBytes(handle)
          .then(onOpen)
          .catch((error) => onError(error, handle.name));
  });
  return true;
}

const pickerTypes = [
  {
    description: "PlantUML Ultimate document",
    accept: { "application/octet-stream": [".pumlu"] },
  },
  {
    description: "PlantUML source",
    accept: { "text/plain": [".puml", ".plantuml"] },
  },
  {
    description: "Mermaid source (converted on open)",
    accept: { "text/plain": [".mmd", ".mermaid"] },
  },
];

function cancelled(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function fallbackUpload(): Promise<OpenedDocument | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".puml,.plantuml,text/plain";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(undefined);
        return;
      }
      void readBoundedText(file).then((source) => resolve({ source, fileName: file.name }), reject);
    };
    input.click();
  });
}

function fallbackDocumentUpload(): Promise<OpenedFileBytes | undefined> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pumlu,.puml,.plantuml,.mmd,.mermaid,application/octet-stream,text/plain";
    input.oncancel = () => resolve(undefined);
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(undefined);
      void readDocumentFile(file).then(resolve, reject);
    };
    input.click();
  });
}

export async function openDocumentFile(): Promise<OpenedFileBytes | undefined> {
  const pickerWindow = window as FilePickerWindow;
  if (!pickerWindow.showOpenFilePicker) return fallbackDocumentUpload();
  try {
    const [handle] = await pickerWindow.showOpenFilePicker({ multiple: false, types: pickerTypes });
    return handle ? await readDocumentBytes(handle) : undefined;
  } catch (error) {
    if (cancelled(error)) return undefined;
    throw error;
  }
}

export async function openPlantUmlDocument(): Promise<OpenedDocument | undefined> {
  const pickerWindow = window as FilePickerWindow;
  if (!pickerWindow.showOpenFilePicker) return fallbackUpload();
  try {
    const [handle] = await pickerWindow.showOpenFilePicker({ multiple: false, types: pickerTypes });
    if (!handle) return undefined;
    return await readPlantUmlDocument(handle);
  } catch (error) {
    if (cancelled(error)) return undefined;
    throw error;
  }
}

export async function openWorkspaceBackupFile(): Promise<string | undefined> {
  const pickerWindow = window as FilePickerWindow;
  if (!pickerWindow.showOpenFilePicker) {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(undefined);
          return;
        }
        void readBoundedText(file, 32_000_000).then(resolve, reject);
      };
      input.click();
    });
  }
  try {
    const [handle] = await pickerWindow.showOpenFilePicker({
      multiple: false,
      types: [{ description: "PlantUML Ultimate backup", accept: { "application/json": [".json"] } }],
    });
    if (!handle) return undefined;
    return await readBoundedText(await handle.getFile(), 32_000_000);
  } catch (error) {
    if (cancelled(error)) return undefined;
    throw error;
  }
}

export async function writePlantUmlDocument(handle: WritableFileHandle, source: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(source);
  await writable.close();
}

export async function writeDocumentBytes(
  handle: WritableFileHandle,
  bytes: Uint8Array,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const writable = await handle.createWritable();
  try {
    signal?.throwIfAborted();
    await writable.write(bytes);
    signal?.throwIfAborted();
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => undefined);
    throw error;
  }
}

export async function savePortableDocumentAs(
  bytes: Uint8Array,
  suggestedName: string,
  signal?: AbortSignal,
): Promise<{ fileName: string; handle?: WritableFileHandle; downloaded: boolean } | undefined> {
  const name = suggestedName.replace(/\.(?:pumlu|puml|plantuml)$/i, "") + ".pumlu";
  signal?.throwIfAborted();
  const pickerWindow = window as FilePickerWindow;
  if (!pickerWindow.showSaveFilePicker) {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type: "application/octet-stream" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    return { fileName: name, downloaded: true };
  }
  try {
    const handle = await pickerWindow.showSaveFilePicker({
      suggestedName: name,
      types: [pickerTypes[0]],
    });
    await writeDocumentBytes(handle, bytes, signal);
    return { fileName: handle.name, handle, downloaded: false };
  } catch (error) {
    if (cancelled(error)) return undefined;
    throw error;
  }
}

export function downloadText(contents: string, fileName: string, type: string): void {
  downloadBlob(new Blob([contents], { type }), fileName);
}

export async function savePlantUmlDocumentAs(
  source: string,
  suggestedName: string,
): Promise<{ fileName: string; handle?: WritableFileHandle } | undefined> {
  const pickerWindow = window as FilePickerWindow;
  if (!pickerWindow.showSaveFilePicker) {
    downloadText(source, suggestedName, "text/plain;charset=utf-8");
    return { fileName: suggestedName };
  }
  try {
    const handle = await pickerWindow.showSaveFilePicker({ suggestedName, types: pickerTypes });
    await writePlantUmlDocument(handle, source);
    return { fileName: handle.name, handle };
  } catch (error) {
    if (cancelled(error)) return undefined;
    throw error;
  }
}

export function svgFileName(fileName: string): string {
  return fileName.replace(/\.(pumlu|puml|plantuml)$/i, "") + ".svg";
}

export function plantUmlFileName(fileName: string): string {
  return fileName.replace(/\.(pumlu|puml|plantuml)$/i, "") + ".puml";
}

export function pngFileName(fileName: string): string {
  return fileName.replace(/\.(pumlu|puml|plantuml)$/i, "") + ".png";
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export interface RasterizedSvg {
  blob: Blob;
  /** Diagram size in CSS pixels, before the raster scale is applied. */
  width: number;
  height: number;
}

/** Draws an SVG onto a canvas and encodes it. JPEG has no alpha, so pass a background for it. */
export async function rasterizeSvg(
  svg: string,
  { scale = 2, type = "image/png", background }: { scale?: number; type?: string; background?: string } = {},
): Promise<RasterizedSvg> {
  if (!Number.isFinite(scale) || scale <= 0 || scale > 10) throw new Error("Invalid image export scale");
  const dimensions = svgRasterDimensions(svg);
  const preflightError = dimensions && rasterExportError(dimensions.width, dimensions.height, scale);
  if (preflightError) throw new Error(preflightError);
  const blobUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  let canvas: HTMLCanvasElement | undefined;
  try {
    const image = new Image();
    image.src = blobUrl;
    await image.decode();
    const width = Math.max(1, image.naturalWidth || image.width);
    const height = Math.max(1, image.naturalHeight || image.height);
    const sizeError = rasterExportError(width, height, scale);
    if (sizeError) throw new Error(sizeError);
    canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image export is not supported by this browser");
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas!.toBlob(
        (value) =>
          value ? resolve(value) : reject(new Error("Could not create image. Try a lower scale or export SVG.")),
        type,
        0.92,
      ),
    );
    return { blob, width, height };
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(blobUrl);
  }
}

export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  return (await rasterizeSvg(svg, { scale, type: "image/png" })).blob;
}

export async function downloadSvgAsPng(svg: string, fileName: string, scale = 2): Promise<void> {
  downloadBlob(await svgToPngBlob(svg, scale), pngFileName(fileName));
}
