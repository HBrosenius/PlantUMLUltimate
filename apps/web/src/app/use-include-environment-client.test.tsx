// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveGitHubToken } from "../features/github/github-settings";
import { includeContextFor } from "../render/include-environment";
import { expandIncludes, prepareIncludes, refreshIncludes } from "../render/includes";
import type { DocumentSnapshot } from "../workspace-storage";
import { useIncludeEnvironment, useIncludeTabs } from "./use-include-environment";

afterEach(() => vi.unstubAllGlobals());

describe("include environment with the real Git client", () => {
  it("loads the client on demand and reads a repository include with the saved token", async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            type: "file",
            name: "style.puml",
            path: "style.puml",
            sha: "abc",
            size: 17,
            encoding: "base64",
            content: btoa("participant Carol"),
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await saveGitHubToken("github_pat_unit_test_token", false);
    refreshIncludes();
    const tabs = [
      {
        id: "tab",
        historyId: "history",
        source: "",
        fileName: "flow.puml",
        githubOrigin: {
          owner: "octo",
          repo: "diagrams",
          ref: "main",
          path: "flow.puml",
          sha: "1",
          htmlUrl: "https://github.com/octo/diagrams",
        },
      } as DocumentSnapshot,
    ];
    renderHook(() => {
      useIncludeTabs(tabs);
      useIncludeEnvironment({
        portable: undefined,
        project: undefined,
        isProjectMemberTab: () => false,
        activeTab: tabs[0]!,
        addProjectDiagram: vi.fn(async () => true),
        openMember: vi.fn(),
        notify: vi.fn(),
      });
    });
    const source = "@startuml\n!include style.puml\n@enduml";
    const context = includeContextFor("tab");
    await prepareIncludes(source, context);
    expect(expandIncludes(source, context).text).toContain("participant Carol");
    expect(String(fetchMock.mock.calls[0]![0])).toContain("/repos/octo/diagrams/contents/style.puml");
  });
});
