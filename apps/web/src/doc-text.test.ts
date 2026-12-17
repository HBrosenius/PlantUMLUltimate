import { Text } from "@codemirror/state";
import { expect, it, vi } from "vitest";
import { docText } from "./doc-text";

it("builds the string of a document once and rebuilds it for a changed document", () => {
  const doc = Text.of(["one", "two"]);
  const toString = vi.spyOn(doc, "toString");
  expect(docText(doc)).toBe("one\ntwo");
  expect(docText(doc)).toBe("one\ntwo");
  expect(toString).toHaveBeenCalledTimes(1);
  expect(docText(doc.replace(0, 3, Text.of(["uno"])))).toBe("uno\ntwo");
});
