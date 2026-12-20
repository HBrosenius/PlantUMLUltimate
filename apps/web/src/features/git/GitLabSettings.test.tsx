// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitLabSettings } from "./GitLabSettings";
import { getGitLabToken, gitLabHasToken, resetGitLabForTests } from "./gitlab-settings";

const TOKEN = "glpat-settings-test-token-123456";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function tokenField() {
  return screen.getByLabelText("GitLab token") as HTMLInputElement;
}
function status() {
  return screen.getByRole("status").textContent;
}
function button(name: string) {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

beforeEach(() => {
  localStorage.clear();
  resetGitLabForTests();
});
afterEach(() => {
  cleanup();
  resetGitLabForTests();
});

describe("GitLabSettings", () => {
  it("starts with no token and disabled actions", () => {
    render(<GitLabSettings />);
    expect(status()).toBe("No token set.");
    expect(button("Save token").disabled).toBe(true);
    expect(button("Test connection").disabled).toBe(true);
    expect(button("Forget token").disabled).toBe(true);
    expect(tokenField().type).toBe("password");
    expect(tokenField().placeholder).toBe("glpat-…");
  });

  it("saves a token for the session, clears the field and never echoes the token", async () => {
    const { container } = render(<GitLabSettings />);
    fireEvent.change(tokenField(), { target: { value: `  ${TOKEN}  ` } });
    expect(button("Save token").disabled).toBe(false);
    await act(async () => fireEvent.click(button("Save token")));
    await waitFor(() => expect(status()).toBe("Token saved for this session."));
    expect(getGitLabToken("https://gitlab.com")).toBe(TOKEN);
    expect(tokenField().value).toBe("");
    expect(tokenField().placeholder).toMatch(/A token is set/);
    expect(container.textContent).not.toContain(TOKEN);
    expect(container.innerHTML).not.toContain(TOKEN);
    expect(button("Forget token").disabled).toBe(false);
  });

  it("remembers the token on the device when asked and says so", async () => {
    render(<GitLabSettings />);
    expect(screen.getByText(/gone when you close or reload/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Remember on this device" }));
    expect(screen.getByText(/stored in this browser's IndexedDB/)).toBeTruthy();
    fireEvent.change(tokenField(), { target: { value: TOKEN } });
    await act(async () => fireEvent.click(button("Save token")));
    await waitFor(() => expect(status()).toBe("Token saved on this device."));
  });

  it("forgets the token", async () => {
    render(<GitLabSettings />);
    fireEvent.change(tokenField(), { target: { value: TOKEN } });
    await act(async () => fireEvent.click(button("Save token")));
    await waitFor(() => expect(gitLabHasToken("https://gitlab.com")).toBe(true));
    // The store updates before the component re-renders: a click while Forget is still disabled does nothing.
    await waitFor(() => expect(button("Forget token").disabled).toBe(false));
    await act(async () => fireEvent.click(button("Forget token")));
    await waitFor(() => expect(status()).toBe("Token forgotten."));
    expect(gitLabHasToken("https://gitlab.com")).toBe(false);
  });

  it("rejects a server address that is not a plain https origin and disables saving", () => {
    render(<GitLabSettings />);
    const server = screen.getByLabelText("GitLab server");
    fireEvent.change(server, { target: { value: "http://gitlab.example.com" } });
    expect(screen.getByRole("alert").textContent).toMatch(/https address/);
    expect(server.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(tokenField(), { target: { value: TOKEN } });
    expect(button("Save token").disabled).toBe(true);
    expect(button("Test connection").disabled).toBe(true);
    fireEvent.change(server, { target: { value: "https://gitlab.com/group/path" } });
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("keeps Enter in a field from submitting the surrounding form", () => {
    const submit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(
      <form onSubmit={submit}>
        <GitLabSettings />
      </form>,
    );
    const enter = fireEvent.keyDown(tokenField(), { key: "Enter" });
    const enterServer = fireEvent.keyDown(screen.getByLabelText("GitLab server"), { key: "Enter" });
    expect(enter).toBe(false);
    expect(enterServer).toBe(false);
  });

  it("tests the connection with the saved token and reports who it belongs to", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/user")) return json({ username: "ada", name: "Ada" });
      return json([{ path_with_namespace: "g/one" }]);
    }) as unknown as typeof fetch;
    const { container } = render(<GitLabSettings fetchImpl={fetchImpl} />);
    fireEvent.change(tokenField(), { target: { value: TOKEN } });
    await act(async () => fireEvent.click(button("Test connection")));
    await waitFor(() => expect(status()).toBe("Connected as ada. The token reaches 1 project."));
    const calls = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls;
    expect(String(calls[0]![0])).toBe("https://gitlab.com/api/v4/user");
    expect(container.textContent).not.toContain(TOKEN);
  });

  it("shows the provider's message when GitLab refuses the token, without the token in it", async () => {
    const fetchImpl = vi.fn(async () => json({ message: `bad ${TOKEN}` }, 401)) as unknown as typeof fetch;
    const { container } = render(<GitLabSettings fetchImpl={fetchImpl} />);
    fireEvent.change(tokenField(), { target: { value: TOKEN } });
    await act(async () => fireEvent.click(button("Test connection")));
    await waitFor(() => expect(status()).toMatch(/rejected the token/));
    expect(container.textContent).not.toContain(TOKEN);
    expect(button("Test connection").disabled).toBe(false);
  });

  it("explains an unreachable server", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("boom");
    }) as unknown as typeof fetch;
    render(<GitLabSettings fetchImpl={fetchImpl} />);
    fireEvent.change(tokenField(), { target: { value: TOKEN } });
    await act(async () => fireEvent.click(button("Test connection")));
    // A thrown fetch is mapped to a provider network error by the client.
    await waitFor(() => expect(status()).toMatch(/Could not reach gitlab.com/));
  });
});
