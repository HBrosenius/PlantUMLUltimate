// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { closeStartScreen } from "./close-start-screen";

afterEach(() => document.body.replaceChildren());

it.each(["", '<input value="  "><textarea></textarea><input type="date" value="2026-01-01">'])(
  "closes a start screen with nothing typed (%s)",
  (fields) => {
    document.body.innerHTML = `<div class="new-document-dialog">${fields}</div><input value="elsewhere">`;
    const close = vi.fn();
    closeStartScreen(close);
    expect(close).toHaveBeenCalled();
  },
);

it.each(['<input value="Roadmap">', "<textarea>Customers order</textarea>"])(
  "keeps a start screen, and what was typed in %s",
  (field) => {
    document.body.innerHTML = `<div class="new-document-dialog">${field}</div>`;
    const close = vi.fn();
    closeStartScreen(close);
    expect(close).not.toHaveBeenCalled();
  },
);
