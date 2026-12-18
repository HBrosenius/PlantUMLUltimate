// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseSvgDocument, reuseEqualSvg } from "./svg-document";
import { applyTaskMarkers } from "./task-markers";

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg"><g data-task-id="a&quot;b" style="opacity:1"><rect/></g><g data-task-id="a&quot;b"/><g data-task-id="c"/></svg>';

describe("applyTaskMarkers", () => {
  it("marks the first group of each task and keeps hostile values as attribute text", () => {
    const document = parseSvgDocument(svg)!;
    const color = 'red" onload="alert(1)';
    applyTaskMarkers(document, {
      remoteEdit: { taskId: 'a"b', color },
      jiraStatuses: [["c", '"><script>x</script>']],
      projectLinkedTaskIds: ["c", "missing"],
    });
    const groups = [...document.querySelectorAll("g")];
    expect(groups[0]!.getAttribute("data-remote-edit")).toBe("true");
    expect(groups[0]!.getAttribute("style")).toBe(`opacity:1;--remote-edit-color: ${color}`);
    expect(groups[0]!.hasAttribute("onload")).toBe(false);
    expect(groups[1]!.attributes).toHaveLength(1);
    expect(groups[2]!.getAttribute("data-jira-status")).toBe('"><script>x</script>');
    expect(groups[2]!.getAttribute("data-project-linked")).toBe("true");
    expect(document.querySelector("script")).toBeNull();
  });
});

describe("parseSvgDocument and reuseEqualSvg", () => {
  it("rejects malformed SVG and reuses an equal document", () => {
    expect(parseSvgDocument("<svg><g></svg>")).toBeUndefined();
    const first = parseSvgDocument(svg)!;
    expect(reuseEqualSvg(first, parseSvgDocument(svg)!)).toBe(first);
    const changed = parseSvgDocument(svg.replace('"c"', '"d"'))!;
    expect(reuseEqualSvg(first, changed)).toBe(changed);
  });
});
