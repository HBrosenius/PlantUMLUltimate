// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CollaborationDialog } from "./CollaborationDialog";

afterEach(cleanup);

const DEFAULT = "https://collab.default.example";
const room = "r".repeat(43);

function joinDialog(pendingEndpoint: string, onStart = vi.fn()) {
  render(
    <CollaborationDialog
      pendingRoom={room}
      pendingAccessToken="a"
      pendingEndpoint={pendingEndpoint}
      defaultEndpoint={DEFAULT}
      onStart={onStart}
      onRotate={vi.fn()}
      onLeave={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ada" } });
  return onStart;
}

it("keeps Join disabled until the visitor trusts a link's non-default service", () => {
  const onStart = joinDialog("https://collab.other.example");
  const join = screen.getByRole("button", { name: "Join as editor" }) as HTMLButtonElement;
  const trust = screen.getByRole("checkbox", { name: "I trust this collaboration service: collab.other.example" });
  expect(join.disabled).toBe(true);
  fireEvent.submit(join.closest("form")!);
  expect(onStart).not.toHaveBeenCalled();
  fireEvent.click(trust);
  expect(join.disabled).toBe(false);
  fireEvent.click(join);
  expect(onStart).toHaveBeenCalledWith("Ada", "https://collab.other.example", room, "a", "editor");
});

it("asks for nothing when the link uses the default service", () => {
  joinDialog(DEFAULT);
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect((screen.getByRole("button", { name: "Join as editor" }) as HTMLButtonElement).disabled).toBe(false);
});

it("withdraws trust when the service address is edited", () => {
  joinDialog("https://collab.other.example");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));
  fireEvent.change(screen.getByLabelText("Collaboration service"), { target: { value: "https://evil.example" } });
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole("button", { name: "Join as editor" }) as HTMLButtonElement).disabled).toBe(true);
});
