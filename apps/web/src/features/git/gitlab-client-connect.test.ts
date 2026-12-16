import { afterEach, describe, expect, it, vi } from "vitest";
import { createGitLabClient } from "./gitlab-client";

describe("a GitLab server the build's page policy does not allow", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is explained before any request is made", async () => {
    vi.stubGlobal("__CONNECT_SRC__", ["https://gitlab.com"]);
    const fetchSpy = vi.fn();
    const client = createGitLabClient({
      server: "https://gitlab.example.com",
      token: "glpat-unit-test-token-0000",
      fetch: fetchSpy,
    });
    await expect(client.getUser()).rejects.toThrow(
      /can't connect to gitlab\.example\.com.*PLANTUML_ULTIMATE_EXTRA_CONNECT_SRC/,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
