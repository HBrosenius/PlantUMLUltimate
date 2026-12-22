// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerDocumentLaunchConsumer } from "../../file-service";
import {
  adoptAppLink,
  closeAppLink,
  openLaunchedAppLink,
  resetAppLinkForTests,
  splitAppLink,
  useAppLink,
} from "./app-link-store";

const go = (hash: string) => window.history.replaceState(null, "", `/app/${hash}`);
const changeHash = (hash: string) =>
  act(() => {
    go(hash);
    window.dispatchEvent(new Event("hashchange"));
  });
beforeEach(() => {
  resetAppLinkForTests();
  go("");
});
afterEach(cleanup);

describe("the app link in the address", () => {
  it("takes only its own part and leaves other links alone", () => {
    expect(
      splitAppLink("https://x.test/a/#collaboration=r&diagram=1.abc&server=https%3A%2F%2Fy.test&access=t"),
    ).toEqual({
      payload: "1.abc",
      rest: "https://x.test/a/#collaboration=r&server=https%3A%2F%2Fy.test&access=t",
    });
    expect(splitAppLink("https://x.test/#open=github&repo=a%2Fb")).toBeUndefined();
    expect(splitAppLink("not an address")).toBeUndefined();
  });

  it("is read once at startup and removed", () => {
    go("#collaboration=r&diagram=1.abc");
    const { result } = renderHook(useAppLink);
    expect(result.current.link?.payload).toBe("1.abc");
    expect(window.location.hash).toBe("#collaboration=r");
    act(closeAppLink);
    expect(result.current).toEqual({ link: undefined, adopted: false });
  });

  it("opens a later link pasted into the same tab, the last one winning", () => {
    const { result } = renderHook(useAppLink);
    expect(result.current.link).toBeUndefined();
    changeHash("#diagram=1.first");
    const first = result.current.link!.id;
    changeHash("#diagram=1.second");
    expect(result.current.link?.payload).toBe("1.second");
    expect(result.current.link!.id).toBeGreaterThan(first);
    expect(window.location.hash).toBe("");
    changeHash("#somewhere");
    expect(result.current.link?.payload).toBe("1.second");
    act(adoptAppLink);
    expect(result.current).toEqual({ link: undefined, adopted: true });
  });

  it("takes a link handed to the running installed app, but not the one it was started with again", () => {
    go("#diagram=1.start");
    const { result } = renderHook(useAppLink);
    act(closeAppLink);
    act(() => openLaunchedAppLink("https://x.test/#diagram=1.start"));
    expect(result.current.link).toBeUndefined();
    act(() => openLaunchedAppLink("https://x.test/#diagram=1.other"));
    expect(result.current.link?.payload).toBe("1.other");
    act(() => openLaunchedAppLink("https://x.test/?new=gantt"));
    expect(result.current.link?.payload).toBe("1.other");
  });

  it("is handed over by the installed app's launch queue", () => {
    let consume: (params: { files: []; targetURL?: string }) => void = () => undefined;
    vi.stubGlobal("launchQueue", { setConsumer: (next: typeof consume) => (consume = next) });
    registerDocumentLaunchConsumer(vi.fn(), vi.fn(), vi.fn());
    const { result } = renderHook(useAppLink);
    act(() => consume({ files: [], targetURL: "https://x.test/#diagram=1.launched" }));
    expect(result.current.link?.payload).toBe("1.launched");
    vi.unstubAllGlobals();
  });
});
