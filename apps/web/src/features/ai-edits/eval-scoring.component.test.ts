import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scoreResponse, type EvalTask } from "./eval-scoring";

const usage = { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 };
const response = (revisedSource: string) => ({ revisedSource, summary: "x", questions: [] });

const here = path.dirname(fileURLToPath(import.meta.url));
const tasksPath = path.join(path.resolve(here, "../../../../.."), "scripts/ai-edit-eval-tasks.mjs");
const loadComponentTasks = async () => {
  const module = (await import(/* @vite-ignore */ new URL(`file:///${tasksPath.replace(/\\/g, "/")}`).href)) as {
    tasks: EvalTask[];
  };
  return module.tasks.filter((entry) => entry.kind === "component");
};

describe("Component eval tasks", () => {
  it("has six tasks, all framed by @startuml and @enduml", async () => {
    const tasks = await loadComponentTasks();
    expect(tasks).toHaveLength(6);
    for (const entry of tasks) {
      expect(entry.source.startsWith("@startuml"), entry.id).toBe(true);
      expect(entry.source.endsWith("@enduml"), entry.id).toBe(true);
    }
  });

  it("scores a correct rename as valid and rejects a proposal with the wrong frame", async () => {
    const rename = (await loadComponentTasks()).find((entry) => entry.id === "component-rename")!;
    const good = rename.source.replace('"Order service"', '"Checkout service"');
    const score = scoreResponse(rename, response(good), usage, "claude-opus-5-5");
    expect(score.checks.filter((check) => !check.pass)).toEqual([]);
    expect(score).toMatchObject({ outcome: "valid", valid: true });
    expect(score.checks.some((check) => check.name === "has @startuml/@enduml")).toBe(true);

    const wrongFrame = good.replace("@startuml", "@startgantt").replace("@enduml", "@endgantt");
    expect(scoreResponse(rename, response(wrongFrame), usage, "claude-opus-5-5").valid).toBe(false);
    const unclosed = good.replace("@enduml", "");
    expect(scoreResponse(rename, response(unclosed), usage, "claude-opus-5-5").valid).toBe(false);
  });

  it("scores removing the queue only when its connection goes too, without touching other lines", async () => {
    const remove = (await loadComponentTasks()).find((entry) => entry.id === "component-remove-queue")!;
    const lines = remove.source.split("\n").filter((line) => !line.includes("Events"));
    const good = lines.join("\n");
    expect(scoreResponse(remove, response(good), usage, "claude-opus-5-5")).toMatchObject({ valid: true });
    const keepsConnection = remove.source.replace('queue "Events" as Events\n', "");
    expect(scoreResponse(remove, response(keepsConnection), usage, "claude-opus-5-5").valid).toBe(false);
  });
});
