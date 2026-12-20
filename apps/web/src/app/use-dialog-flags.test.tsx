// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useDialogFlags } from "./use-dialog-flags";

describe("useDialogFlags", () => {
  it("keeps the returned object identical across a re-render with no changes", () => {
    const { result, rerender } = renderHook(() => useDialogFlags());
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it("returns a new object when a flag changes", () => {
    const { result } = renderHook(() => useDialogFlags());
    const first = result.current;
    act(() => first.setSettingsOpen(true));
    expect(result.current).not.toBe(first);
    expect(result.current.settingsOpen).toBe(true);
    expect(result.current.setSettingsOpen).toBe(first.setSettingsOpen);
  });

  it("opens reports with a clean state and keeps the opener stable", () => {
    const { result } = renderHook(() => useDialogFlags());
    const opener = result.current.openReports;
    act(() => {
      result.current.setReportResource("Ada");
      result.current.setReportCoordinator(true);
      result.current.setReportsSuspended(true);
    });
    act(() => result.current.openReports());
    expect(result.current.reportsOpen).toBe(true);
    expect(result.current.reportResource).toBeUndefined();
    expect(result.current.reportCoordinator).toBe(false);
    expect(result.current.reportsSuspended).toBe(false);
    expect(result.current.openReports).toBe(opener);
  });

  it("opens the presentation and remembers the focused opener", () => {
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    const { result } = renderHook(() => useDialogFlags());
    act(() => result.current.openPresentation());
    expect(result.current.presentationOpen).toBe(true);
    expect(result.current.presentationReturnFocus.current).toBe(button);
    button.remove();
  });
});
