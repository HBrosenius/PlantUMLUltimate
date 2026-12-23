// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PageHeadingAndSkipLinks } from "./SkipLinks";
import { SplitDivider } from "./SplitDivider";

afterEach(cleanup);

describe("PageHeadingAndSkipLinks", () => {
  it("renders one h1 and two skip links, in order", () => {
    render(<PageHeadingAndSkipLinks title="PlantUML Ultimate: plan.puml" />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("PlantUML Ultimate: plan.puml");
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Skip to editor", "Skip to diagram"]);
  });

  it("puts the links in a navigation landmark and targets ids the page provides", () => {
    render(<PageHeadingAndSkipLinks title="App" />);
    const nav = screen.getByRole("navigation", { name: "Skip links" });
    expect(nav.querySelectorAll("a")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Skip to editor" }).getAttribute("href")).toBe("#editor");
    expect(screen.getByRole("link", { name: "Skip to diagram" }).getAttribute("href")).toBe("#diagram");
  });

  it("moves focus to the editor and the diagram", () => {
    render(
      <>
        <PageHeadingAndSkipLinks title="App" />
        <main className="workspace">
          <div className="cm-content" tabIndex={0} />
          <div className="preview" />
        </main>
      </>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Skip to editor" }));
    expect(document.activeElement).toBe(document.querySelector(".cm-content"));
    fireEvent.click(screen.getByRole("link", { name: "Skip to diagram" }));
    expect(document.activeElement).toBe(document.querySelector(".preview"));
  });
});

describe("Skip to diagram", () => {
  it("lands on the diagram's tab stop, not on the preview around it", () => {
    render(
      <>
        <PageHeadingAndSkipLinks title="App" />
        <main className="workspace">
          <div className="preview">
            <div className="diagram class-diagram">
              <svg aria-describedby="diagram-arrow-keys-help">
                <rect tabIndex={-1} />
                <rect tabIndex={0} data-testid="stop" />
              </svg>
            </div>
          </div>
        </main>
      </>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Skip to diagram" }));
    expect(document.activeElement).toBe(screen.getByTestId("stop"));
  });
});

describe("SplitDivider", () => {
  const setup = (percent: number) => {
    const changes: number[] = [];
    render(
      <SplitDivider
        label="Code and diagram divider"
        percent={percent}
        onChange={(n) => changes.push(n)}
        onPointerDown={() => {}}
      />,
    );
    return { changes, separator: screen.getByRole("separator", { name: "Code and diagram divider" }) };
  };

  it("is a focusable vertical separator exposing its value", () => {
    const { separator } = setup(50);
    expect(separator.tabIndex).toBe(0);
    expect(separator.getAttribute("aria-orientation")).toBe("vertical");
    expect(separator.getAttribute("aria-valuenow")).toBe("50");
    expect(separator.getAttribute("aria-valuemin")).toBe("20");
    expect(separator.getAttribute("aria-valuemax")).toBe("80");
  });

  it("resizes with arrows, Home and End within 20 to 80", () => {
    const { changes, separator } = setup(50);
    fireEvent.keyDown(separator, { key: "ArrowLeft" });
    fireEvent.keyDown(separator, { key: "ArrowRight" });
    fireEvent.keyDown(separator, { key: "Home" });
    fireEvent.keyDown(separator, { key: "End" });
    expect(changes).toEqual([45, 55, 20, 80]);
  });

  it("does nothing at the limits", () => {
    const { changes, separator } = setup(80);
    fireEvent.keyDown(separator, { key: "ArrowRight" });
    expect(changes).toEqual([]);
  });
});
