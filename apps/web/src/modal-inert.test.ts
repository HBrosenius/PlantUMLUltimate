// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { flattenDialogLandmarks, makeOutsideInert } from "./modal-inert";

afterEach(() => {
  document.body.innerHTML = "";
});

const build = () => {
  document.body.innerHTML = `<div id="root"><div class="app"><button id="page">Page</button>
    <div id="first" aria-modal="true" role="dialog"><button>One</button></div>
    <div id="second" aria-modal="true" role="dialog"><button>Two</button></div></div><div id="toast"></div></div>`;
  return {
    page: document.getElementById("page")!,
    first: document.getElementById("first")!,
    second: document.getElementById("second")!,
    toast: document.getElementById("toast")!,
    app: document.querySelector(".app")!,
  };
};

describe("makeOutsideInert", () => {
  it("inerts everything outside the modal but not the modal or its ancestors, and restores it", () => {
    const { page, first, second, toast, app } = build();
    const release = makeOutsideInert(first);
    expect(page.hasAttribute("inert")).toBe(true);
    expect(second.hasAttribute("inert")).toBe(true);
    expect(toast.hasAttribute("inert")).toBe(true);
    expect(first.hasAttribute("inert")).toBe(false);
    expect(app.hasAttribute("inert")).toBe(false);
    release();
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
  });

  it("keeps the page inert until the outermost of nested dialogs closes", () => {
    const { page, first, second } = build();
    second.remove();
    const releaseFirst = makeOutsideInert(first);
    // The second dialog opens after the first, so it was not in the DOM when the first inerted its siblings.
    page.parentElement!.append(second);
    const releaseSecond = makeOutsideInert(second);
    expect(first.hasAttribute("inert")).toBe(true);
    expect(second.hasAttribute("inert")).toBe(false);
    releaseSecond();
    expect(first.hasAttribute("inert")).toBe(false);
    expect(page.hasAttribute("inert")).toBe(true);
    releaseFirst();
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
  });

  it("closing the outer dialog first still leaves the inner one modal", () => {
    const { page, first, second } = build();
    second.remove();
    const releaseFirst = makeOutsideInert(first);
    page.parentElement!.append(second);
    const releaseSecond = makeOutsideInert(second);
    releaseFirst();
    expect(page.hasAttribute("inert")).toBe(true);
    expect(first.hasAttribute("inert")).toBe(true);
    releaseSecond();
    expect(document.querySelectorAll("[inert]")).toHaveLength(0);
  });

  it("leaves an element that was inert before the dialog opened as it was", () => {
    const { page, first } = build();
    page.setAttribute("inert", "");
    const release = makeOutsideInert(first);
    release();
    expect(page.hasAttribute("inert")).toBe(true);
  });
});

describe("flattenDialogLandmarks", () => {
  it("removes the banner and contentinfo semantics of headers and footers, including ones added later", async () => {
    document.body.innerHTML = `<div id="d" role="dialog"><header>H</header><footer role="group">F</footer></div>`;
    const dialog = document.getElementById("d")!;
    const stop = flattenDialogLandmarks(dialog);
    expect(dialog.querySelector("header")?.getAttribute("role")).toBe("presentation");
    expect(dialog.querySelector("footer")?.getAttribute("role")).toBe("group");
    const late = document.createElement("div");
    late.innerHTML = "<footer>late</footer>";
    dialog.append(late);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(late.querySelector("footer")?.getAttribute("role")).toBe("presentation");
    stop();
  });
});
