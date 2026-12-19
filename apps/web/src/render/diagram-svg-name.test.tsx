// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import { diagramSummaryName, useDiagramSvgName } from "./diagram-svg-name";

describe("diagramSummaryName", () => {
  it("counts elements and relationships, with singular forms", () => {
    expect(diagramSummaryName("Class diagram", 5, 2)).toBe("Class diagram, 5 elements, 2 relationships");
    expect(diagramSummaryName("State diagram", 1, 1)).toBe("State diagram, 1 element, 1 relationship");
    expect(diagramSummaryName("Class diagram", 0, 0)).toBe("Class diagram, 0 elements, 0 relationships");
  });
  it("leaves relationships out for kinds that have none", () => {
    expect(diagramSummaryName("Mindmap", 12)).toBe("Mindmap, 12 elements");
  });
});

describe("useDiagramSvgName", () => {
  function Host({ name, markup }: { name: string; markup: string }) {
    const host = useRef<HTMLDivElement>(null);
    useDiagramSvgName(host, name);
    return <div ref={host} dangerouslySetInnerHTML={{ __html: markup }} />;
  }
  it("names the root svg as a group and follows a changed name", () => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg"><g><svg></svg></g></svg>';
    const view = render(<Host name="Mindmap, 1 element" markup={markup} />);
    const svg = view.container.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("group");
    expect(svg.getAttribute("aria-label")).toBe("Mindmap, 1 element");
    view.rerender(<Host name="Mindmap, 2 elements" markup={markup} />);
    expect(view.container.querySelector("svg")!.getAttribute("aria-label")).toBe("Mindmap, 2 elements");
    expect(view.container.querySelectorAll("[role]").length).toBe(1);
  });
});
