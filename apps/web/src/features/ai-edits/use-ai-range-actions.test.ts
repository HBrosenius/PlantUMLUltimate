import { describe, expect, it } from "vitest";
import { buildAiRangeContext, type AiRangeInputs } from "./use-ai-range-actions";

describe("buildAiRangeContext", () => {
  it("lifts the selected task's source range and passes the rest through", () => {
    const rest = { c4: { document: {}, selectedKey: "k" }, sequence: { messages: [], participants: [] } };
    const inputs = { selectedTask: { sourceRange: { from: 3, to: 9 } }, ...rest } as unknown as AiRangeInputs;
    const context = buildAiRangeContext(inputs);
    expect(context.selectedTaskRange).toEqual({ from: 3, to: 9 });
    expect(context.c4).toBe(rest.c4);
    expect("selectedTask" in context).toBe(false);
  });

  it("has no task range without a selected task", () => {
    const inputs = { selectedTask: undefined } as unknown as AiRangeInputs;
    expect(buildAiRangeContext(inputs).selectedTaskRange).toBeUndefined();
  });
});
