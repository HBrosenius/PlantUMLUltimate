import { describe, expect, it } from "vitest";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "./semantic-review";

const wrap = (body: string) => `@startuml\n${body}\n@enduml`;

const BASE = [
  "start",
  ":Receive order;",
  "if (In stock?) then (yes)",
  "  :Ship order;",
  "else (no)",
  "  :Notify customer;",
  "endif",
  "while (More items?)",
  "  :Pack item;",
  "endwhile",
  "stop",
].join("\n");

const run = (before: string, after: string): ReviewGroup[] => buildReviewGroups(wrap(before), wrap(after), "activity");
const titles = (groups: ReviewGroup[]) => groups.map((group) => group.title);
const applyAll = (before: string, groups: ReviewGroup[]) =>
  applyReviewGroups(wrap(before), groups, new Set(groups.map((group) => group.id)));

describe("activity review", () => {
  it("adds and removes an action", () => {
    const after = BASE.replace(":Receive order;", ":Receive order;\n:Check payment;");
    const added = run(BASE, after);
    expect(titles(added)).toEqual(["Add action `Check payment`"]);
    expect(added[0]!.confidence).toBe("confirmed");
    expect(added[0]!.rightTargets).toEqual([{ kind: "activity-node", label: "Check payment" }]);
    expect(applyAll(BASE, added)).toBe(wrap(after));
    const removed = run(BASE, BASE.replace("  :Pack item;\n", ""));
    expect(titles(removed)).toEqual(["Remove action `Pack item` in loop `More items?`"]);
  });

  it("names the branch an action is added to", () => {
    const groups = run(BASE, BASE.replace("  :Notify customer;", "  :Notify customer;\n  :Refund;"));
    expect(titles(groups)).toEqual(["Add action `Refund` in the else branch of decision `In stock?`"]);
  });

  it("describes a changed action text", () => {
    const groups = run(BASE, BASE.replace(":Ship order;", ":Ship the order;"));
    expect(titles(groups)).toEqual(["Change action `Ship order` to `Ship the order`"]);
    expect(groups[0]!.detail).toBe('text "Ship order" → "Ship the order".');
    expect(groups[0]!.leftTargets).toEqual([{ kind: "activity-node", label: "Ship order" }]);
  });

  it("describes a changed decision condition and branch label", () => {
    const condition = run(BASE, BASE.replace("In stock?", "Available?"));
    expect(titles(condition)).toEqual(["Change condition of decision `In stock?` to `Available?`"]);
    const label = run(BASE, BASE.replace("else (no)", "else (out of stock)"));
    expect(titles(label)).toEqual(["Change label of branch `no` to `out of stock`"]);
  });

  it("adds a whole decision with its branches and its end", () => {
    const block = ["if (Paid?) then (yes)", "  :Ship;", "else (no)", "  :Remind;", "endif"].join("\n");
    const after = BASE.replace(":Receive order;", `:Receive order;\n${block}`);
    const groups = run(BASE, after);
    expect(groups.every((group) => group.confidence === "confirmed")).toBe(true);
    expect(titles(groups)).toEqual(["Add 1 decision and 2 actions"]);
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("describes an added branch of an existing decision", () => {
    const groups = run(BASE, BASE.replace("else (no)", "elseif (Backorder?) then (yes)\n  :Order stock;\nelse (no)"));
    expect(titles(groups)).toEqual(["Add 1 branch and 1 action"]);
    expect(groups[0]!.detail).toContain("Add branch `elseif (Backorder?)`");
  });

  it("removes a loop with its end", () => {
    const after = BASE.replace("while (More items?)\n  :Pack item;\nendwhile\n", "");
    const groups = run(BASE, after);
    expect(titles(groups)).toEqual(["Remove 1 loop and 1 action"]);
    expect(groups[0]!.detail).toContain("Remove loop `More items?`");
    expect(applyAll(BASE, groups)).toBe(wrap(after));
  });

  it("describes forks and repeat loops", () => {
    const fork = ["fork", "  :Pack;", "fork again", "  :Invoice;", "end fork"].join("\n");
    const forked = run(BASE, BASE.replace("stop", `${fork}\nstop`));
    expect(titles(forked)).toEqual(["Add 1 fork and 2 actions"]);
    expect(forked[0]!.detail).toContain("Add fork (parallel branches)");
    const repeated = run(BASE, BASE.replace("stop", "repeat\n  :Retry;\nrepeat while (Failed?)\nstop"));
    expect(repeated[0]!.detail).toContain("Add repeat loop `Failed?`");
    const condition = run(
      BASE.replace("stop", "repeat\n  :Retry;\nrepeat while (Failed?)\nstop"),
      BASE.replace("stop", "repeat\n  :Retry;\nrepeat while (Failed twice?)\nstop"),
    );
    expect(titles(condition)).toEqual(["Change condition of loop `Failed?` to `Failed twice?`"]);
  });

  it("describes partitions and swimlanes", () => {
    const added = run(BASE, `partition Shipping {\n${BASE}\n}`);
    expect(added.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(titles(added).join("|")).toContain("partition");
    const withPartition = BASE.replace("  :Pack item;", "partition Warehouse {\n  :Pack item;\n}");
    const renamed = run(withPartition, withPartition.replace("Warehouse", "Depot"));
    expect(titles(renamed)).toEqual(["Possible rename of partition `Warehouse` → `Depot`"]);
    const lanes = "|Sales|\nstart\n:Quote;\n|Ops|\n:Ship;\nstop";
    const addedLane = run(lanes, lanes.replace(":Ship;", ":Ship;\n|Billing|\n:Invoice;"));
    expect(addedLane.every((group) => group.confidence !== "unclassified")).toBe(true);
    expect(titles(addedLane)).toEqual(["Add 1 swimlane and 1 action"]);
    const renamedLane = run(lanes, lanes.replace("|Ops|", "|Operations|"));
    expect(titles(renamedLane)).toEqual(["Possible rename of swimlane `Ops` → `Operations`"]);
  });

  it("reports a changed repeat exit label", () => {
    const loop = (exit: string) =>
      BASE.replace("stop", `repeat\n  :Retry;\nrepeat while (Failed?) is (yes) not (${exit})\nstop`);
    const changes = run(loop("no"), loop("done"));
    expect(changes[0]!.title).toBe("Change exit label of loop `Failed?`");
    expect(changes[0]!.detail).toContain("exit label");
  });

  it("describes notes and arrows", () => {
    const base = BASE.replace(":Receive order;", ":Receive order;\nnote right: Check ID");
    expect(titles(run(BASE, base))).toEqual(["Add note `Check ID`"]);
    const edited = run(base, base.replace("Check ID", "Check passport"));
    expect(titles(edited)).toEqual(["Edit note"]);
    const arrow = run(BASE, BASE.replace("stop", "-[#red]-> done;\nstop"));
    expect(arrow.length).toBeGreaterThan(0);
  });

  it("describes a changed colour", () => {
    const groups = run(BASE, BASE.replace(":Ship order;", "#pink:Ship order;"));
    expect(titles(groups)).toEqual(["Change action `Ship order`: colour"]);
  });

  it("keeps unknown lines unclassified and comments confirmed", () => {
    expect(titles(run(BASE, `${BASE}\n:A\nB;`))[0]).toBe("Unclassified source change");
    expect(titles(run(BASE, `${BASE}\n' later`))).toEqual(["Edit comments or blank lines"]);
  });

  it("falls back to the line review for sources with includes", () => {
    const groups = run(
      `!include shared.puml\n${BASE}`,
      `!include shared.puml\n${BASE.replace(":Pack item;", ":Pack;")}`,
    );
    expect(titles(groups)).not.toContain("Change action `Pack item` to `Pack`");
  });
});
