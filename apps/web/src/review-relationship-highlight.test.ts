// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findRelationshipShapes } from "./review-relationship-highlight";

// Real SVG from the app's renderer (@plantuml/core); the .puml next to each file is its source.
const load = (dir: string, name: string): HTMLElement => {
  const host = document.createElement("div");
  host.innerHTML = readFileSync(join(process.cwd(), "tests/fixtures", dir, `${name}.svg`), "utf8");
  return host;
};
const names = (shapes: { ends: Element[] }) => shapes.ends.map((end) => end.getAttribute("data-qualified-name"));

describe("findRelationshipShapes", () => {
  it("finds both ends and the link of an unlabeled Class relationship", () => {
    const shapes = findRelationshipShapes(load("relationship-svg", "class"), { from: "Order", to: "Customer" });
    expect(names(shapes)).toEqual(["Order", "Customer"]);
    expect(shapes.link?.id).toBe("lnk4");
  });

  it("finds the link of a labeled Class relationship and ignores case", () => {
    const shapes = findRelationshipShapes(load("relationship-svg", "class"), {
      from: "order",
      to: "payment",
      label: "pays",
    });
    expect(names(shapes)).toEqual(["Order", "Payment"]);
    expect(shapes.link?.id).toBe("lnk5");
  });

  it("matches a relationship drawn the other way round", () => {
    const shapes = findRelationshipShapes(load("relationship-svg", "class"), { from: "Customer", to: "Order" });
    expect(shapes.link?.id).toBe("lnk4");
  });

  it("highlights both ends of a Use Case relationship, with an alias and a bracketed name", () => {
    const root = load("relationship-svg", "usecase");
    const plain = findRelationshipShapes(root, { from: "User", to: "UC1" });
    expect(names(plain)).toEqual(["User", "UC1"]);
    expect(plain.link?.id).toBe("lnk3");
    const labeled = findRelationshipShapes(root, { from: "User", to: "(Logout)", label: "bye" });
    expect(names(labeled)).toEqual(["User", "Logout"]);
    expect(labeled.link?.id).toBe("lnk5");
  });

  it("tells apart several C4 links between the same elements by label", () => {
    const root = load("c4-svg", "rels");
    const first = findRelationshipShapes(root, { from: "a", to: "b", label: "first" });
    const second = findRelationshipShapes(root, { from: "a", to: "b", label: "second" });
    expect(names(first)).toEqual(["a", "b"]);
    expect(first.link?.id).toBe("lnk7");
    expect(second.link?.id).toBe("lnk8");
  });

  it("keeps the ends but no link when several links cannot be told apart", () => {
    const shapes = findRelationshipShapes(load("c4-svg", "rels"), { from: "a", to: "b" });
    expect(names(shapes)).toEqual(["a", "b"]);
    expect(shapes.link).toBeUndefined();
  });

  it("finds nothing for an unknown endpoint", () => {
    const shapes = findRelationshipShapes(load("relationship-svg", "class"), { from: "Missing", to: "Order" });
    expect(names(shapes)).toEqual(["Order"]);
    expect(shapes.link).toBeUndefined();
  });
});
