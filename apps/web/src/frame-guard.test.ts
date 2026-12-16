// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { blockIfFramed, isFramedByOtherOrigin } from "./frame-guard";

function fakeWindow(origin: string, parent?: unknown): Window {
  const win: Record<string, unknown> = { location: { origin }, document };
  win.parent = parent ?? win;
  return win as unknown as Window;
}
const crossOriginParent = () => ({
  get location(): never {
    throw new DOMException("Blocked a frame", "SecurityError");
  },
});

describe("frame guard", () => {
  it("allows a top-level page", () => {
    expect(isFramedByOtherOrigin(fakeWindow("https://app.test"))).toBe(false);
  });

  it("allows a same-origin parent, however deep", () => {
    const top = fakeWindow("https://app.test");
    const middle = fakeWindow("https://app.test", top);
    expect(isFramedByOtherOrigin(fakeWindow("https://app.test", middle))).toBe(false);
  });

  it("blocks a parent whose location cannot be read (cross-origin)", () => {
    expect(isFramedByOtherOrigin(fakeWindow("https://app.test", crossOriginParent()))).toBe(true);
  });

  it("blocks a readable parent on another origin and a cross-origin grandparent", () => {
    expect(isFramedByOtherOrigin(fakeWindow("https://app.test", fakeWindow("https://evil.test")))).toBe(true);
    const outer = crossOriginParent();
    const middle = fakeWindow("https://app.test", outer);
    expect(isFramedByOtherOrigin(fakeWindow("https://app.test", middle))).toBe(true);
  });

  it("replaces the page with a notice linking to the app in its own tab, and does nothing otherwise", () => {
    document.body.innerHTML = '<div id="root">app</div>';
    expect(blockIfFramed(fakeWindow("https://app.test"))).toBe(false);
    expect(document.getElementById("root")).not.toBeNull();
    expect(blockIfFramed(fakeWindow("https://app.test", crossOriginParent()))).toBe(true);
    expect(document.getElementById("root")).toBeNull();
    const link = document.querySelector<HTMLAnchorElement>('[data-testid="framed-notice"] a')!;
    expect(link.getAttribute("href")).toBe("https://app.test/");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });
});
