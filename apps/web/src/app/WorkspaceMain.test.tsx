// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceMain, type WorkspaceMainProps } from "./WorkspaceMain";

const paneRenders = vi.fn();
vi.mock("./WorkspaceDiagramPane", () => ({
  WorkspaceDiagramPane: () => {
    paneRenders();
    return null;
  },
}));
vi.mock("../stage/StageView", () => ({ StageView: () => null }));
vi.mock("../MobileWorkList", () => ({ MobileWorkList: () => null }));
vi.mock("../GanttTaskTable", () => ({ GanttTaskTable: () => null }));

const noop = () => undefined;

/** The props a memoised `WorkspaceMain` receives from App when nothing relevant changed: same identities each render. */
const stableProps = {
  activeDocument: { id: "d1", revision: 0 },
  gantt: { selection: { selectedTaskId: undefined, setSelectedTaskId: noop }, actions: { selectTask: noop } },
  diagramMulti: { onClickCapture: noop, onKeyDownCapture: noop, onPointerDownCapture: noop },
  workspace: { diagramKind: "gantt", source: "", splitPercent: 50, zoom: 1 },
  tabs: { activeId: "d1" },
  viewMode: "split",
  renderSourceEditor: () => <span />,
  workspaceElement: { current: null },
  commandReadOnly: false,
  mobileListActive: false,
  taskViewActive: false,
  stageActive: false,
  taskRowDrafts: {},
  taskTablePercent: 50,
} as unknown as WorkspaceMainProps;

/** Stands in for App: re-renders for a reason `WorkspaceMain` does not care about, passing the same props. */
function Parent({ props }: { props: WorkspaceMainProps }) {
  const [unrelated, setUnrelated] = useState(0);
  return (
    <>
      <button onClick={() => setUnrelated((value) => value + 1)}>{unrelated}</button>
      <WorkspaceMain {...props} />
    </>
  );
}

describe("WorkspaceMain", () => {
  beforeEach(() => paneRenders.mockClear());

  it("does not re-render when its parent re-renders with the same props", () => {
    const { getByRole } = render(<Parent props={stableProps} />);
    expect(paneRenders).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) act(() => getByRole("button").click());
    expect(getByRole("button").textContent).toBe("3");
    expect(paneRenders).toHaveBeenCalledTimes(1);
  });

  it("re-renders when a prop it uses changes", () => {
    const { rerender } = render(<Parent props={stableProps} />);
    expect(paneRenders).toHaveBeenCalledTimes(1);
    rerender(<Parent props={{ ...stableProps, viewMode: "diagram" } as WorkspaceMainProps} />);
    expect(paneRenders).toHaveBeenCalledTimes(2);
  });

  it("re-renders when the source editor renderer changes, as it does after an editor-state change", () => {
    const { rerender } = render(<Parent props={stableProps} />);
    rerender(<Parent props={{ ...stableProps, renderSourceEditor: () => <span /> } as WorkspaceMainProps} />);
    expect(paneRenders).toHaveBeenCalledTimes(2);
  });
});
