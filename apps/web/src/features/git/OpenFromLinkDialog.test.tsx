// @vitest-environment jsdom
import "fake-indexeddb/auto";
import "@testing-library/jest-dom/vitest";
import { parseOpenLinkFragment } from "@plantuml-studio/review-core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OpenFromLinkDialog } from "./OpenFromLinkDialog";
import { resetOpenLinkForTests, startNewDocumentFromShortcut, takeOpenLink } from "./open-link-startup";
import { forgetGitHubToken, resetGitHubForTests, saveGitHubToken } from "../github/github-settings";

const b64 = (text: string) => btoa(unescape(encodeURIComponent(text)));
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const SOURCE = "@startuml\nAlice -> Bob : Grüße\n@enduml\n";

function fakeGitHub() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const ref = url.searchParams.get("ref");
    if (url.pathname === "/repos/octo/diagrams/contents/docs/flow.puml") {
      if (ref !== "feature/x") return json({ message: "No commit found for the ref" }, 404);
      return json({
        type: "file",
        name: "flow.puml",
        path: "docs/flow.puml",
        sha: "sha-1",
        size: SOURCE.length,
        encoding: "base64",
        content: b64(SOURCE),
      });
    }
    return json({ message: "Not Found" }, 404);
  });
}

const good = parseOpenLinkFragment("#open=github&repo=octo/diagrams&ref=feature/x&path=docs/flow.puml")!;

beforeEach(async () => {
  localStorage.clear();
  resetGitHubForTests();
  await forgetGitHubToken();
  resetOpenLinkForTests();
  window.history.replaceState(null, "", "/");
});
afterEach(cleanup);

function renderDialog(
  result: ReturnType<typeof parseOpenLinkFragment> & object,
  fetchImpl: ReturnType<typeof fakeGitHub>,
) {
  const onOpen = vi.fn(async (_opened: unknown) => undefined);
  const onClose = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <OpenFromLinkDialog
      result={result}
      onOpen={onOpen}
      onClose={onClose}
      onOpenSettings={onOpenSettings}
      fetchImpl={fetchImpl as unknown as typeof fetch}
    />,
  );
  return { onOpen, onClose, onOpenSettings };
}

it("opens the named file on the named branch with the saved token, and records its origin", async () => {
  await saveGitHubToken("github_pat_unit_fake", false);
  const fetchImpl = fakeGitHub();
  const { onOpen, onClose } = renderDialog(good, fetchImpl);
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalledWith({
    source: SOURCE,
    fileName: "flow.puml",
    origin: {
      owner: "octo",
      repo: "diagrams",
      ref: "feature/x",
      path: "docs/flow.puml",
      sha: "sha-1",
      htmlUrl: "https://github.com/octo/diagrams/blob/feature/x/docs/flow.puml",
    },
  });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("without a token leads to Settings, calls nothing, and carries on once a token is saved", async () => {
  const fetchImpl = fakeGitHub();
  const { onOpen, onClose, onOpenSettings } = renderDialog(good, fetchImpl);
  expect(await screen.findByText(/connect GitHub/)).toBeVisible();
  expect(screen.getByText("feature/x")).toBeVisible();
  expect(screen.getByText("docs/flow.puml")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open Settings → GitHub" }));
  expect(onOpenSettings).toHaveBeenCalledWith("github");
  expect(onClose).not.toHaveBeenCalled();
  expect(fetchImpl).not.toHaveBeenCalled();
  await act(async () => {
    await saveGitHubToken("github_pat_unit_fake", false);
  });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onOpen).toHaveBeenCalledOnce();
});

it("explains a missing branch or file and opens nothing", async () => {
  await saveGitHubToken("github_pat_unit_fake", false);
  const missing = parseOpenLinkFragment("#open=github&repo=octo/diagrams&ref=gone&path=docs/flow.puml")!;
  const { onOpen, onClose } = renderDialog(missing, fakeGitHub());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(onOpen).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it("shows the message of a malformed link and fetches nothing", async () => {
  await saveGitHubToken("github_pat_unit_fake", false);
  const bad = parseOpenLinkFragment("#open=github&repo=octo/diagrams&ref=main&path=..%2F..%2Fx.puml")!;
  expect(bad.ok).toBe(false);
  const fetchImpl = fakeGitHub();
  const { onOpen, onClose } = renderDialog(bad, fetchImpl);
  expect(screen.getByRole("alert")).toHaveTextContent("file path in the link is not valid");
  expect(fetchImpl).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalled();
  expect(onOpen).not.toHaveBeenCalled();
});

it("reads the link from the address once and takes it out, keeping other fragment keys", () => {
  window.history.replaceState(
    null,
    "",
    "/?x=1#open=github&repo=octo%2Fdiagrams&ref=main&path=a.puml&collaboration=room",
  );
  const first = takeOpenLink();
  expect(first).toMatchObject({ ok: true, target: { repo: "octo/diagrams", ref: "main", path: "a.puml" } });
  expect(window.location.hash).toBe("#collaboration=room");
  expect(window.location.search).toBe("?x=1");
  expect(takeOpenLink()).toBe(first);
});

it("leaves an address without an open link alone", () => {
  window.history.replaceState(null, "", "/#collaboration=room");
  expect(takeOpenLink()).toBeUndefined();
  expect(window.location.hash).toBe("#collaboration=room");
});

it("shortcut ?new=<kind> adds a document of that kind and takes the parameter out of the address", () => {
  window.history.replaceState(null, "", "/?new=sequence&x=1#collaboration=room");
  const addDocument = vi.fn(() => "id");
  expect(startNewDocumentFromShortcut({ addDocument, session })).toBe(true);
  expect(addDocument).toHaveBeenCalledWith(expect.objectContaining({ diagramKind: "sequence", dirty: false }));
  expect(window.location.search).toBe("?x=1");
  expect(window.location.hash).toBe("#collaboration=room");
});

const session = { defaultDiagramTheme: "" };

it("shortcut ?new=<kind> applies the workspace default diagram theme, like the chooser", () => {
  window.history.replaceState(null, "", "/?new=gantt");
  const addDocument = vi.fn((_input?: { source?: string }) => "id");
  expect(startNewDocumentFromShortcut({ addDocument, session: { defaultDiagramTheme: "cerulean" } })).toBe(true);
  expect(addDocument.mock.calls[0]![0]!.source).toContain("!theme cerulean");
});

it("shortcut ?new=<kind> ignores a kind the shortcuts do not offer, but still cleans the address", () => {
  window.history.replaceState(null, "", "/?new=wbs");
  const addDocument = vi.fn(() => "id");
  expect(startNewDocumentFromShortcut({ addDocument, session })).toBe(false);
  expect(addDocument).not.toHaveBeenCalled();
  expect(window.location.search).toBe("");
});

it("shortcut ?new=<kind> does nothing without the parameter", () => {
  window.history.replaceState(null, "", "/");
  const addDocument = vi.fn(() => "id");
  expect(startNewDocumentFromShortcut({ addDocument, session })).toBe(false);
  expect(addDocument).not.toHaveBeenCalled();
});
