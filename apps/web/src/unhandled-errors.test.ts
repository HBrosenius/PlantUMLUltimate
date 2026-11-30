// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { describeUnhandledError, installUnhandledErrorReporting } from "./unhandled-errors";

function rejection(reason: unknown): Event {
  const event = new Event("unhandledrejection");
  Object.defineProperty(event, "reason", { value: reason });
  return event;
}

describe("describeUnhandledError", () => {
  it("reads Error, string and error-like reasons and ignores browser noise", () => {
    expect(describeUnhandledError(new Error("Browser save timed out"))).toBe("Browser save timed out");
    expect(describeUnhandledError("QuotaExceededError")).toBe("QuotaExceededError");
    expect(describeUnhandledError({ message: "Renderer worker failed" })).toBe("Renderer worker failed");
    expect(
      describeUnhandledError(new Error("ResizeObserver loop completed with undelivered notifications.")),
    ).toBeUndefined();
    expect(describeUnhandledError(new DOMException("The user aborted a request.", "AbortError"))).toBeUndefined();
    expect(describeUnhandledError(new TypeError("Failed to fetch dynamically imported module: x.js"))).toBeUndefined();
    expect(describeUnhandledError(undefined)).toBeUndefined();
    expect(describeUnhandledError("")).toBeUndefined();
  });

  it("collapses whitespace and truncates long messages", () => {
    expect(describeUnhandledError("a\n  b\t c")).toBe("a b c");
    expect(describeUnhandledError("x".repeat(500))!.length).toBe(200);
  });
});

describe("installUnhandledErrorReporting", () => {
  it("reports uncaught errors and unhandled rejections once per message per ten seconds", () => {
    const report = vi.fn();
    let time = 0;
    const uninstall = installUnhandledErrorReporting(report, window, () => time);
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("Browser save timed out") }));
    window.dispatchEvent(rejection(new Error("Browser save timed out")));
    expect(report).toHaveBeenCalledOnce();
    expect(report.mock.calls[0]![0]).toBe(
      "Something went wrong in the background: Browser save timed out. Your work is kept in browser recovery; reload if the editor stops responding.",
    );
    window.dispatchEvent(rejection(new Error("Collaboration reconnect failed")));
    expect(report).toHaveBeenCalledTimes(2);
    time = 10_001;
    window.dispatchEvent(rejection(new Error("Browser save timed out")));
    expect(report).toHaveBeenCalledTimes(3);
    uninstall();
    window.dispatchEvent(rejection(new Error("After uninstall")));
    expect(report).toHaveBeenCalledTimes(3);
  });

  it("falls back to the event message when an error event carries no Error object", () => {
    const report = vi.fn();
    const uninstall = installUnhandledErrorReporting(report);
    window.dispatchEvent(new ErrorEvent("error", { message: "Uncaught TypeError: x is not a function" }));
    expect(report.mock.calls[0]![0]).toContain("x is not a function.");
    uninstall();
  });
});
