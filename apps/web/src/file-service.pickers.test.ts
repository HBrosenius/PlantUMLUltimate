// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  downloadBlob,
  downloadSvgAsPng,
  downloadText,
  openDocumentFile,
  openPlantUmlDocument,
  openWorkspaceBackupFile,
  plantUmlFileName,
  rasterizeSvg,
  readDocumentFile,
  readFileSnapshot,
  readPlantUmlDocument,
  registerDocumentLaunchConsumer,
  registerLaunchFileConsumer,
  savePlantUmlDocumentAs,
  savePortableDocumentAs,
  writeDocumentBytes,
  type WritableFileHandle,
} from "./file-service";

const MAGIC = new TextEncoder().encode("PUMLUDOC");

function fakeFile(content: Uint8Array | string, name = "a.puml", size?: number): File {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return {
    name,
    size: size ?? bytes.length,
    lastModified: 42,
    text: async () => new TextDecoder().decode(bytes),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  } as unknown as File;
}

function fakeHandle(file: File, name = file.name) {
  const write = vi.fn(async () => undefined);
  const close = vi.fn(async () => undefined);
  const abort = vi.fn(async () => undefined);
  const handle: WritableFileHandle = {
    name,
    getFile: async () => file,
    createWritable: vi.fn(async () => ({ write, close, abort })),
  };
  return { handle, write, close, abort };
}

const abortError = () => new DOMException("cancelled", "AbortError");
const win = window as unknown as Record<string, unknown>;

afterEach(() => {
  delete win.showOpenFilePicker;
  delete win.showSaveFilePicker;
  delete win.launchQueue;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("readDocumentFile limits", () => {
  it("refuses documents over 64 MiB without reading them", async () => {
    const file = fakeFile("x", "big.pumlu", 64 * 1024 * 1024 + 1);
    const spy = vi.spyOn(file, "arrayBuffer");
    await expect(readDocumentFile(file)).rejects.toThrow("64 MiB");
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuses plain-text source over 500 kB but allows native containers of that size", async () => {
    await expect(readDocumentFile(fakeFile(new Uint8Array(500_001).fill(97)))).rejects.toThrow("500 kB");
    const native = new Uint8Array(500_001);
    native.set(MAGIC);
    const opened = await readDocumentFile(fakeFile(native, "big.pumlu"));
    expect(opened.kind).toBe("native");
    expect(opened.source).toBeUndefined();
  });

  it("rejects bytes that are not valid UTF-8 instead of silently corrupting them", async () => {
    await expect(readDocumentFile(fakeFile(new Uint8Array([0xff, 0xfe, 0x41])))).rejects.toThrow();
  });

  it("returns decoded legacy source, metadata and the handle", async () => {
    const { handle } = fakeHandle(fakeFile("@startuml\n@enduml"));
    const opened = await readDocumentFile(fakeFile("@startuml\n@enduml"), handle);
    expect(opened).toMatchObject({
      kind: "legacy",
      source: "@startuml\n@enduml",
      fileName: "a.puml",
      lastModified: 42,
    });
    expect(opened.handle).toBe(handle);
    expect((await readDocumentFile(fakeFile("x"))).handle).toBeUndefined();
  });

  it("bounds text snapshots and documents at 500 kB", async () => {
    const big = fakeHandle(fakeFile("x", "a.puml", 500_001)).handle;
    await expect(readFileSnapshot(big)).rejects.toThrow("500 kB text limit");
    await expect(readPlantUmlDocument(big)).rejects.toThrow("500 kB text limit");
    const ok = fakeHandle(fakeFile("hello")).handle;
    expect(await readFileSnapshot(ok)).toEqual({ source: "hello", lastModified: 42, size: 5 });
  });
});

describe("launch queue", () => {
  it("reports no support without a launchQueue", () => {
    expect(registerLaunchFileConsumer(vi.fn(), vi.fn())).toBe(false);
    expect(registerDocumentLaunchConsumer(vi.fn(), vi.fn(), vi.fn())).toBe(false);
  });

  it("delivers bytes for launched files and routes read failures to onError", async () => {
    let consumer: (params: { files: WritableFileHandle[] }) => void = () => undefined;
    win.launchQueue = { setConsumer: (fn: typeof consumer) => (consumer = fn) };
    const onOpen = vi.fn();
    const onError = vi.fn();
    expect(registerDocumentLaunchConsumer(onOpen, onError, vi.fn())).toBe(true);
    consumer({
      files: [fakeHandle(fakeFile("ok")).handle, fakeHandle(fakeFile("x", "a.puml", 65 * 1024 * 1024)).handle],
    });
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  it("hands launched Mermaid files over unread", async () => {
    let consumer: (params: { files: WritableFileHandle[] }) => void = () => undefined;
    win.launchQueue = { setConsumer: (fn: typeof consumer) => (consumer = fn) };
    const onOpen = vi.fn();
    const onMermaid = vi.fn();
    registerDocumentLaunchConsumer(onOpen, vi.fn(), onMermaid);
    const files = ["a.mmd", "b.MERMAID"].map((name) => fakeHandle(fakeFile("x", name)).handle);
    consumer({ files: files.map((handle, index) => ({ ...handle, name: ["a.mmd", "b.MERMAID"][index]! })) });
    expect(onMermaid.mock.calls.map(([handle]) => handle.name)).toEqual(["a.mmd", "b.MERMAID"]);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("routes oversized launched text files to onError", async () => {
    let consumer: (params: { files: WritableFileHandle[] }) => void = () => undefined;
    win.launchQueue = { setConsumer: (fn: typeof consumer) => (consumer = fn) };
    const onError = vi.fn();
    registerLaunchFileConsumer(vi.fn(), onError);
    consumer({ files: [fakeHandle(fakeFile("x", "a.puml", 600_000)).handle] });
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
  });
});

describe("open pickers", () => {
  it("openDocumentFile reads the chosen handle, tolerates cancel and no selection, and rethrows other errors", async () => {
    const { handle } = fakeHandle(fakeFile("@startuml\n@enduml"));
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([handle]);
    expect((await openDocumentFile())?.handle).toBe(handle);
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([]);
    expect(await openDocumentFile()).toBeUndefined();
    win.showOpenFilePicker = vi.fn().mockRejectedValueOnce(abortError());
    expect(await openDocumentFile()).toBeUndefined();
    win.showOpenFilePicker = vi.fn().mockRejectedValueOnce(new DOMException("denied", "SecurityError"));
    await expect(openDocumentFile()).rejects.toThrow("denied");
  });

  it("openPlantUmlDocument mirrors that behaviour for text sources", async () => {
    const { handle } = fakeHandle(fakeFile("src"));
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([handle]);
    expect((await openPlantUmlDocument())?.source).toBe("src");
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([]);
    expect(await openPlantUmlDocument()).toBeUndefined();
    win.showOpenFilePicker = vi.fn().mockRejectedValueOnce(abortError());
    expect(await openPlantUmlDocument()).toBeUndefined();
    win.showOpenFilePicker = vi.fn().mockRejectedValueOnce(new Error("boom"));
    await expect(openPlantUmlDocument()).rejects.toThrow("boom");
  });

  it("openWorkspaceBackupFile reads through the picker with a 32 MB cap", async () => {
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([fakeHandle(fakeFile("{}", "b.json")).handle]);
    expect(await openWorkspaceBackupFile()).toBe("{}");
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([fakeHandle(fakeFile("{}", "b.json", 32_000_001)).handle]);
    await expect(openWorkspaceBackupFile()).rejects.toThrow("32000 kB");
    win.showOpenFilePicker = vi.fn().mockResolvedValueOnce([]);
    expect(await openWorkspaceBackupFile()).toBeUndefined();
    win.showOpenFilePicker = vi.fn().mockRejectedValueOnce(abortError());
    expect(await openWorkspaceBackupFile()).toBeUndefined();
    win.showOpenFilePicker = vi.fn().mockRejectedValueOnce(new Error("nope"));
    await expect(openWorkspaceBackupFile()).rejects.toThrow("nope");
  });
});

describe("fallback uploads (no File System Access API)", () => {
  /** Intercepts the hidden <input type=file> the service creates and lets the test choose a file. */
  function interceptInput(choose: (input: HTMLInputElement) => void) {
    return vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
      choose(this);
    });
  }
  const pick = (input: HTMLInputElement, file: File | undefined) => {
    Object.defineProperty(input, "files", { configurable: true, value: file ? [file] : [] });
    input.onchange?.(new Event("change"));
  };

  it("openDocumentFile resolves bytes, undefined on empty selection and on cancel", async () => {
    interceptInput((input) => pick(input, fakeFile("src", "x.puml")));
    expect((await openDocumentFile())?.fileName).toBe("x.puml");
    vi.restoreAllMocks();
    interceptInput((input) => pick(input, undefined));
    expect(await openDocumentFile()).toBeUndefined();
    vi.restoreAllMocks();
    interceptInput((input) => input.oncancel?.(new Event("cancel")));
    expect(await openDocumentFile()).toBeUndefined();
    vi.restoreAllMocks();
    interceptInput((input) => pick(input, fakeFile("x", "x.puml", 65 * 1024 * 1024)));
    await expect(openDocumentFile()).rejects.toThrow("64 MiB");
  });

  it("openPlantUmlDocument resolves text, undefined, and rejects oversized files", async () => {
    interceptInput((input) => pick(input, fakeFile("src", "y.puml")));
    expect(await openPlantUmlDocument()).toEqual({ source: "src", fileName: "y.puml" });
    vi.restoreAllMocks();
    interceptInput((input) => pick(input, undefined));
    expect(await openPlantUmlDocument()).toBeUndefined();
    vi.restoreAllMocks();
    interceptInput((input) => pick(input, fakeFile("x", "y.puml", 500_001)));
    await expect(openPlantUmlDocument()).rejects.toThrow("500 kB");
  });

  it("openWorkspaceBackupFile accepts json only and caps oversized backups", async () => {
    let accept = "";
    interceptInput((input) => {
      accept = input.accept;
      pick(input, fakeFile("{}", "b.json"));
    });
    expect(await openWorkspaceBackupFile()).toBe("{}");
    expect(accept).toContain(".json");
    vi.restoreAllMocks();
    interceptInput((input) => pick(input, undefined));
    expect(await openWorkspaceBackupFile()).toBeUndefined();
    vi.restoreAllMocks();
    interceptInput((input) => pick(input, fakeFile("{}", "b.json", 33_000_000)));
    await expect(openWorkspaceBackupFile()).rejects.toThrow("text limit");
  });
});

describe("saving", () => {
  function stubUrl() {
    const create = vi.fn(() => "blob:x");
    const revoke = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: create, revokeObjectURL: revoke });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    return { create, revoke, click };
  }

  it("writeDocumentBytes aborts the staged write when the signal fires mid-write", async () => {
    const { handle, write, close, abort } = fakeHandle(fakeFile(""));
    const controller = new AbortController();
    write.mockImplementationOnce(async () => {
      controller.abort();
    });
    await expect(writeDocumentBytes(handle, new Uint8Array([1]), controller.signal)).rejects.toThrow();
    expect(close).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalled();
  });

  it("writeDocumentBytes does not open a writable when already aborted, and survives a failing abort()", async () => {
    const first = fakeHandle(fakeFile(""));
    const controller = new AbortController();
    controller.abort();
    await expect(writeDocumentBytes(first.handle, new Uint8Array(), controller.signal)).rejects.toThrow();
    expect(first.handle.createWritable).not.toHaveBeenCalled();
    const second = fakeHandle(fakeFile(""));
    second.close.mockRejectedValueOnce(new Error("disk full"));
    second.abort.mockRejectedValueOnce(new Error("abort failed"));
    await expect(writeDocumentBytes(second.handle, new Uint8Array())).rejects.toThrow("disk full");
  });

  it("savePortableDocumentAs downloads a .pumlu when there is no save picker", async () => {
    const { create, click } = stubUrl();
    const result = await savePortableDocumentAs(new Uint8Array([1, 2]), "plan.puml");
    expect(result).toEqual({ fileName: "plan.pumlu", downloaded: true });
    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });

  it("savePortableDocumentAs checks abort before opening a picker", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(savePortableDocumentAs(new Uint8Array(), "a", controller.signal)).rejects.toThrow();
  });

  it("savePortableDocumentAs writes through the picker handle, maps cancel to undefined and rethrows others", async () => {
    const { handle, write } = fakeHandle(fakeFile(""), "chosen.pumlu");
    const picker = vi.fn().mockResolvedValueOnce(handle);
    win.showSaveFilePicker = picker;
    const result = await savePortableDocumentAs(new Uint8Array([9]), "chosen.plantuml");
    expect(picker.mock.calls[0]?.[0].suggestedName).toBe("chosen.pumlu");
    expect(result).toEqual({ fileName: "chosen.pumlu", handle, downloaded: false });
    expect(write).toHaveBeenCalled();
    win.showSaveFilePicker = vi.fn().mockRejectedValueOnce(abortError());
    expect(await savePortableDocumentAs(new Uint8Array(), "a")).toBeUndefined();
    win.showSaveFilePicker = vi.fn().mockRejectedValueOnce(new Error("quota"));
    await expect(savePortableDocumentAs(new Uint8Array(), "a")).rejects.toThrow("quota");
  });

  it("savePlantUmlDocumentAs downloads text without a picker, and otherwise uses the picker", async () => {
    const { create } = stubUrl();
    expect(await savePlantUmlDocumentAs("src", "a.puml")).toEqual({ fileName: "a.puml" });
    expect(create).toHaveBeenCalled();
    const { handle, write } = fakeHandle(fakeFile(""), "b.puml");
    win.showSaveFilePicker = vi.fn().mockResolvedValueOnce(handle);
    expect(await savePlantUmlDocumentAs("src", "b.puml")).toEqual({ fileName: "b.puml", handle });
    expect(write).toHaveBeenCalledWith("src");
    win.showSaveFilePicker = vi.fn().mockRejectedValueOnce(abortError());
    expect(await savePlantUmlDocumentAs("src", "c.puml")).toBeUndefined();
    win.showSaveFilePicker = vi.fn().mockRejectedValueOnce(new Error("bad"));
    await expect(savePlantUmlDocumentAs("src", "c.puml")).rejects.toThrow("bad");
  });

  it("downloadText and downloadBlob set the download name and revoke the object URL", () => {
    vi.useFakeTimers();
    const { revoke } = stubUrl();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    downloadText("t", "t.txt", "text/plain");
    downloadBlob(new Blob(["b"]), "b.bin");
    vi.runAllTimers();
    vi.useRealTimers();
    expect(names).toEqual(["t.txt", "b.bin"]);
    expect(revoke).toHaveBeenCalledTimes(2);
  });

  it("derives file names", () => {
    expect(plantUmlFileName("x.pumlu")).toBe("x.puml");
    expect(plantUmlFileName("x")).toBe("x.puml");
  });
});

describe("rasterizeSvg and PNG download", () => {
  function stubImage(w = 100, h = 50) {
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = w;
        naturalHeight = h;
        src = "";
        async decode() {}
      },
    );
    vi.stubGlobal("URL", { createObjectURL: () => "blob:r", revokeObjectURL: vi.fn() });
  }

  it.each([0, -1, 11, Number.NaN, Infinity])("rejects invalid scale %s", async (scale) => {
    await expect(rasterizeSvg("<svg/>", { scale })).rejects.toThrow("Invalid image export scale");
  });

  it("fills the background for JPEG and scales the canvas", async () => {
    stubImage();
    const context = { scale: vi.fn(), drawImage: vi.fn(), fillRect: vi.fn(), fillStyle: "" };
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(context as unknown as CanvasRenderingContext2D);
    let seenType = "";
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb, type) => {
      seenType = type ?? "";
      cb(new Blob(["j"]));
    });
    const result = await rasterizeSvg("<svg/>", { scale: 3, type: "image/jpeg", background: "#fff" });
    expect(result).toMatchObject({ width: 100, height: 50 });
    expect(context.fillStyle).toBe("#fff");
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 300, 150);
    expect(context.scale).toHaveBeenCalledWith(3, 3);
    expect(seenType).toBe("image/jpeg");
    expect(getContext).toHaveBeenCalled();
  });

  it("reports browsers without a 2d context", async () => {
    stubImage();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await expect(rasterizeSvg("<svg/>")).rejects.toThrow("not supported");
  });

  it("downloadSvgAsPng saves the PNG under a .png name", async () => {
    stubImage();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      scale: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((cb) => cb(new Blob(["p"])));
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    await downloadSvgAsPng("<svg/>", "plan.puml");
    expect(names).toEqual(["plan.png"]);
  });
});
