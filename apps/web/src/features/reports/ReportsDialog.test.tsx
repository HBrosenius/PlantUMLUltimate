// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ReportsDialog } from "./ReportsDialog";
import { copyChart, copyPlain, copyReport } from "./report-clipboard";
const files = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock("../../file-service", () => ({ downloadBlob: files.downloadBlob }));
const charts = vi.hoisted(() => ({ renderReportCharts: vi.fn() }));
vi.mock("./report-gantt-chart", () => ({ renderReportCharts: charts.renderReportCharts }));
vi.mock("./report-clipboard", () => ({
  copyReport: vi.fn().mockResolvedValue(undefined),
  copyPlain: vi.fn().mockResolvedValue(undefined),
  copyChart: vi.fn().mockResolvedValue(undefined),
}));
const source =
  "@startgantt\n[A] on {Alice} starts 2026-10-01\n[A] lasts 3 days\n[B] on {Bob} starts 2026-10-01\n[B] lasts 3 days\n@endgantt";
const props = {
  source,
  sourceIdentity: "doc",
  documentName: "Document",
  diagramName: "Roadmap",
  timeZone: "Europe/Stockholm",
  onClose: vi.fn(),
};
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});
describe("reports builder", () => {
  it("starts forecast reports with saved status date and estimates, and blocks exports when estimates change", async () => {
    const forecastSettings = { asOf: "2026-10-08", remainingDays: { a: 7 } };
    const view = render(<ReportsDialog {...props} forecastSettings={forecastSettings} />);
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "forecast" } });
    expect((screen.getByLabelText("As-of date") as HTMLInputElement).value).toBe("2026-10-08");
    expect((screen.getByLabelText("Report text") as HTMLTextAreaElement).value).toContain(
      "7 working days (saved estimate)",
    );
    const copy = screen.getByRole("button", { name: "Copy for email" }) as HTMLButtonElement;
    await waitFor(() => expect(copy.disabled).toBe(false));
    view.rerender(<ReportsDialog {...props} forecastSettings={{ ...forecastSettings, remainingDays: { a: 8 } }} />);
    expect(copy.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Refresh report" }));
    await waitFor(() => expect(copy.disabled).toBe(false));
    expect((screen.getByLabelText("Report text") as HTMLTextAreaElement).value).toContain(
      "8 working days (saved estimate)",
    );
  });
  it("does not record observations when changing report types or rendering a preview", () => {
    const record = vi.fn();
    render(<ReportsDialog {...props} onRecordProgress={record} />);
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "history" } });
    expect(record).not.toHaveBeenCalled();
  });
  it("remembers wording across reopening and saves restored defaults", () => {
    const first = render(<ReportsDialog {...props} />);
    fireEvent.change(screen.getByLabelText("Introduction"), { target: { value: "Please send your update." } });
    fireEvent.change(screen.getByLabelText("Sign-off"), { target: { value: "Tack,\nHenri" } });
    first.unmount();
    const second = render(<ReportsDialog {...props} />);
    expect((screen.getByLabelText("Introduction") as HTMLTextAreaElement).value).toBe("Please send your update.");
    expect((screen.getByLabelText("Sign-off") as HTMLTextAreaElement).value).toBe("Tack,\nHenri");
    fireEvent.click(screen.getByRole("button", { name: "Restore default wording" }));
    const restored = (screen.getByLabelText("Introduction") as HTMLTextAreaElement).value;
    second.unmount();
    render(<ReportsDialog {...props} />);
    expect((screen.getByLabelText("Introduction") as HTMLTextAreaElement).value).toBe(restored);
    expect(restored).not.toBe("Please send your update.");
  });
  it("keeps intentionally empty wording across reopening", () => {
    const view = render(<ReportsDialog {...props} />);
    fireEvent.change(screen.getByLabelText("Sign-off"), { target: { value: "" } });
    view.unmount();
    render(<ReportsDialog {...props} />);
    expect((screen.getByLabelText("Sign-off") as HTMLTextAreaElement).value).toBe("");
  });
  it("copies only the visible recipient and invalidates copied state on option changes", async () => {
    render(<ReportsDialog {...props} />);
    const copy = screen.getByRole("button", { name: "Copy for email" });
    await waitFor(() => expect((copy as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(copy);
    await waitFor(() => expect(copyReport).toHaveBeenCalled());
    expect(vi.mocked(copyReport).mock.calls[0]![1]).toContain("Hi Alice");
    expect(vi.mocked(copyReport).mock.calls[0]![1]).not.toContain("[b]");
    await waitFor(() => expect(screen.getByRole("option", { name: /Alice.*Copied/ })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Introduction"), { target: { value: "New request" } });
    expect(screen.queryByRole("option", { name: /Copied/ })).toBeNull();
  });
  it("blocks stale exports until an explicit refresh", async () => {
    const view = render(<ReportsDialog {...props} />);
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Copy for email" }) as HTMLButtonElement).disabled).toBe(false),
    );
    view.rerender(<ReportsDialog {...props} source={source.replace("[A] lasts 3", "[A] lasts 4")} />);
    expect((screen.getByRole("button", { name: "Copy for email" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Refresh report" }));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Copy for email" }) as HTMLButtonElement).disabled).toBe(false),
    );
  });
});

it("opens Issues and preserves report options while the dialog is suspended", () => {
  const onOpenIssues = vi.fn();
  const invalid = { ...props, source: "@startgantt\n[A] lasts -2 days\n@endgantt", onOpenIssues };
  const view = render(<ReportsDialog {...invalid} />);
  fireEvent.change(screen.getByLabelText("Introduction"), { target: { value: "Keep my report draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Open Issues" }));
  expect(onOpenIssues).toHaveBeenCalledOnce();
  view.rerender(<ReportsDialog {...invalid} suspended />);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(props.onClose).not.toHaveBeenCalled();
  view.rerender(<ReportsDialog {...invalid} source={source} />);
  expect((screen.getByLabelText("Introduction") as HTMLTextAreaElement).value).toBe("Keep my report draft");
});

it("offers an explicit coordinator preset for unassigned work without changing the source", () => {
  const unassigned = "@startgantt\n[A] starts 2099-10-01\n[A] lasts 3 days\n@endgantt";
  render(<ReportsDialog {...props} source={unassigned} documentName="Roadmap" />);
  expect(screen.getByText(/No people are assigned/)).toBeTruthy();
  expect((screen.getByLabelText("Report type") as HTMLSelectElement).value).toBe("check-in");
  expect(document.querySelector(".reports-source")?.textContent).toBe("Roadmap");
  fireEvent.click(screen.getByRole("button", { name: "Create coordinator summary" }));
  expect((screen.getByLabelText("Report text") as HTMLTextAreaElement).value).toContain("A");
  expect((screen.getByLabelText("Output") as HTMLSelectElement).value).toBe("combined");
  expect((screen.getByLabelText("Tasks") as HTMLSelectElement).value).toBe("All tasks");
  fireEvent.click(screen.getByLabelText("A", { selector: "input" }));
  expect(screen.getByText("All candidate tasks are individually excluded.")).toBeTruthy();
});

it("distinguishes dates from individual exclusions and restores the selected scope", () => {
  render(<ReportsDialog {...props} />);
  fireEvent.change(screen.getByLabelText("As-of date"), { target: { value: "2026-09-01" } });
  expect(screen.getByText(/No tasks match the selected dates/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Coordinator summary · all tasks" }));
  fireEvent.click(screen.getByLabelText("A", { selector: "input" }));
  fireEvent.click(screen.getByLabelText("B", { selector: "input" }));
  expect(screen.getByText("All candidate tasks are individually excluded.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reset exclusions" }));
  expect(screen.getByLabelText("Report text")).toBeTruthy();
});

const ready = async () =>
  waitFor(() =>
    expect((screen.getByRole("button", { name: "Copy for email" }) as HTMLButtonElement).disabled).toBe(false),
  );

describe("reports footer actions", () => {
  it("copies the subject and plain text, downloads HTML and selects the fallback text", async () => {
    render(<ReportsDialog {...props} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Copy subject" }));
    await waitFor(() => expect(copyPlain).toHaveBeenCalledWith(expect.stringContaining("")));
    await waitFor(() => expect(screen.getByRole("status", { name: "" }).textContent).toBe("Subject copied"));
    fireEvent.click(screen.getByRole("button", { name: "Copy plain text" }));
    await waitFor(() =>
      expect(screen.getAllByRole("status").some((e) => e.textContent === "Plain text copied")).toBe(true),
    );
    fireEvent.click(screen.getByRole("button", { name: "Download HTML" }));
    expect(files.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), "task-check-in.html");
    fireEvent.click(screen.getByRole("button", { name: "Select report text" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Report text", { selector: "textarea" }));
    expect(document.querySelector("details")!.open).toBe(true);
  });

  it("tells the user to use another route when copying fails", async () => {
    vi.mocked(copyReport).mockRejectedValueOnce(new Error("Clipboard blocked."));
    render(<ReportsDialog {...props} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Copy for email" }));
    expect(await screen.findByText(/Copy failed: Clipboard blocked\. Use plain text, HTML download/)).toBeTruthy();
  });
});

describe("reports options", () => {
  it("filters people, selects all or none, and reports when nobody is selected", () => {
    render(<ReportsDialog {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText(/No tasks match the selected people/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Search people"), { target: { value: "bo" } });
    expect(screen.queryByLabelText(/Alice/)).toBeNull();
    fireEvent.click(screen.getByLabelText(/Bob/));
    expect(screen.queryByText(/No tasks match the selected people/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Search people"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect((screen.getByLabelText(/Alice/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText(/Alice/));
    expect((screen.getByLabelText(/Alice/) as HTMLInputElement).checked).toBe(false);
  });

  it("toggles content options, the scope filter and the combined output", () => {
    render(<ReportsDialog {...props} />);
    for (const name of [
      "Include milestones",
      "Include notes",
      "Include task links",
      "Compact layout",
      "Include schedule needing clarification",
    ]) {
      const box = screen.getByLabelText(name) as HTMLInputElement;
      const before = box.checked;
      fireEvent.click(box);
      expect(box.checked).toBe(!before);
    }
    fireEvent.change(screen.getByLabelText("Tasks"), { target: { value: "Completed" } });
    expect((screen.getByLabelText("Tasks") as HTMLSelectElement).value).toBe("Completed");
    fireEvent.change(screen.getByLabelText("Output"), { target: { value: "combined" } });
    fireEvent.click(screen.getByLabelText("Include unassigned tasks"));
    fireEvent.change(screen.getByLabelText("Reply by (optional)"), { target: { value: "2026-10-20" } });
    expect((screen.getByLabelText("Reply by (optional)") as HTMLInputElement).value).toBe("2026-10-20");
    fireEvent.click(screen.getByRole("button", { name: "Delivery outlook · all tasks" }));
    expect((screen.getByLabelText("Report type") as HTMLSelectElement).value).toBe("milestones");
  });

  it("offers type-specific settings for critical path and history reports", () => {
    render(<ReportsDialog {...props} />);
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "critical-path" } });
    fireEvent.change(screen.getByLabelText("Near-critical threshold (days)"), { target: { value: "4" } });
    expect((screen.getByLabelText("Near-critical threshold (days)") as HTMLInputElement).value).toBe("4");
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "history" } });
    fireEvent.change(screen.getByLabelText("History scope"), { target: { value: "dynamic" } });
    expect((screen.getByLabelText("History scope") as HTMLSelectElement).value).toBe("dynamic");
    expect(screen.getByLabelText("Baseline reference segment")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "progress" } });
    expect(screen.getByLabelText("Include progress chart")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "forecast" } });
    expect(screen.getByLabelText("Include plan and forecast chart")).toBeTruthy();
  });

  it("lets the user pick the baseline reference from recorded history", () => {
    const history = [
      { id: "h2", effectiveDate: "2026-10-05", capturedAt: "2026-10-05T10:00:00Z" },
      { id: "h1", effectiveDate: "2026-10-01", capturedAt: "2026-10-01T10:00:00Z" },
    ] as never;
    render(<ReportsDialog {...props} history={history} />);
    fireEvent.change(screen.getByLabelText("Report type"), { target: { value: "history" } });
    const select = screen.getByLabelText("Baseline reference segment") as HTMLSelectElement;
    expect(select.value).toBe("h1");
    fireEvent.change(select, { target: { value: "h2" } });
    expect(select.value).toBe("h2");
  });
});

describe("reports chart", () => {
  const panel = { blob: new Blob(["png"]), dataUrl: "data:image/png;base64,AAAA", caption: "Plan chart" };

  it("renders, copies and downloads chart panels", async () => {
    charts.renderReportCharts.mockResolvedValue([panel]);
    render(<ReportsDialog {...props} />);
    fireEvent.click(screen.getByLabelText("Include Gantt chart"));
    expect(await screen.findByText(/Chart ready/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy chart 1" }));
    await waitFor(() => expect(copyChart).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Download chart PNG 1" }));
    expect(files.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), "task-check-in-1.png");
  });

  it("explains a chart failure and can retry or continue without the chart", async () => {
    charts.renderReportCharts.mockRejectedValueOnce(new Error("Renderer offline")).mockResolvedValue([panel]);
    render(<ReportsDialog {...props} />);
    fireEvent.click(screen.getByLabelText("Include Gantt chart"));
    expect(await screen.findByText(/Renderer offline/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Copy for email" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Retry chart" }));
    expect(await screen.findByText(/Chart ready/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue without chart" }));
    expect(screen.queryByText(/Chart ready/)).toBeNull();
  });
});

describe("recording progress snapshots", () => {
  const aliased =
    "@startgantt\n[A] as [a] on {Alice} starts 2026-10-01\n[A] lasts 3 days\n[B] as [b] on {Bob} starts 2026-10-01\n[B] lasts 3 days\n@endgantt";

  it("records an observation and reports it", async () => {
    const onRecordProgress = vi.fn();
    render(<ReportsDialog {...props} source={aliased} onRecordProgress={onRecordProgress} history={[]} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Record progress snapshot" }));
    await waitFor(() => expect(onRecordProgress).toHaveBeenCalledOnce());
    expect(await screen.findByText(/Progress snapshot recorded/)).toBeTruthy();
  });

  it("explains that tasks need stable aliases before a snapshot can be recorded", async () => {
    const onRecordProgress = vi.fn();
    render(<ReportsDialog {...props} onRecordProgress={onRecordProgress} history={[]} />);
    await ready();
    fireEvent.click(screen.getByRole("button", { name: "Record progress snapshot" }));
    expect(await screen.findByText(/require a unique stable alias/)).toBeTruthy();
    expect(onRecordProgress).not.toHaveBeenCalled();
  });
});
