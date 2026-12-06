// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { activityAiEditRange, activityAiSelectionRange } from "../activity/activity-ai";
import { checkProposal, reviewProposal } from "./proposal-checks";

const DIAGRAM = [
  "@startuml",
  "start",
  "partition Checkout {",
  ":Pick items;",
  "if (In stock?) then (yes)",
  ":Reserve;",
  "else (no)",
  ":Back-order;",
  "endif",
  "}",
  ":Ship;",
  "stop",
  "@enduml",
].join("\n");
const REVISED = DIAGRAM.replace(":Reserve;", ":Reserve items;");
const selection = { startLine: 4, endLine: 9 };
const check = (proposal: string, original = DIAGRAM) =>
  checkProposal({ kind: "activity", original, current: original, proposal, selection });

describe("Activity proposals", () => {
  it("accepts a valid change and reviews it per change", () => {
    expect(check(REVISED)).toMatchObject({ ok: true, source: REVISED });
    expect(check(DIAGRAM)).toMatchObject({ ok: false, reason: "unchanged" });
    expect(reviewProposal("activity", DIAGRAM, REVISED, selection).groups.length).toBeGreaterThan(0);
  });

  it("refuses a proposal without the @startuml / @enduml frame", () => {
    expect(check(REVISED.replace("@enduml", ""))).toMatchObject({ ok: false, reason: "invalid" });
    expect(check(REVISED.replace("@startuml\n", ""))).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses a flow block, partition or note that is never closed", () => {
    expect(check(REVISED.replace("endif\n", ""))).toMatchObject({ ok: false, reason: "invalid" });
    expect(check(REVISED.replace("}\n:Ship;", ":Ship;"))).toMatchObject({ ok: false, reason: "invalid" });
    const loop = REVISED.replace(":Ship;", "while (more?)\n:Ship;");
    expect(check(loop)).toMatchObject({ ok: false, reason: "invalid" });
    const fork = REVISED.replace(":Ship;", "fork\n:Ship;\nfork again\n:Mail;");
    expect(check(fork)).toMatchObject({ ok: false, reason: "invalid" });
    const note = REVISED.replace(":Ship;", ":Ship;\nnote right\nlong text");
    expect(check(note)).toMatchObject({ ok: false, reason: "invalid" });
    const closed = REVISED.replace(":Ship;", "while (more?)\n:Ship;\nendwhile");
    expect(check(closed)).toMatchObject({ ok: true });
  });

  it("refuses a closing line that matches nothing", () => {
    expect(check(REVISED.replace(":Ship;", ":Ship;\nendwhile"))).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("keeps an unclosed block that was already broken in the original", () => {
    const broken = DIAGRAM.replace("endif\n", "");
    expect(check(broken.replace(":Ship;", ":Deliver;"), broken)).not.toMatchObject({ reason: "invalid" });
  });

  it("refuses a proposal that drops every step", () => {
    expect(check("@startuml\n@enduml")).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("refuses edits inside a preprocessor block and to include lines", () => {
    const withIf = [
      "@startuml",
      "!include common.puml",
      "start",
      "!if %true()",
      ":Conditional;",
      "!endif",
      ":B;",
      "stop",
      "@enduml",
    ].join("\n");
    expect(check(withIf.replace(":Conditional;", ":Changed;"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace("common.puml", "other.puml"), withIf)).toMatchObject({ ok: false });
    expect(check(withIf.replace(":B;", ":B2;"), withIf)).toMatchObject({ ok: true });
  });
});

describe("Activity AI edit range", () => {
  const document = parseActivity(DIAGRAM);
  const lines = (range: { from: number; to: number } | undefined) =>
    range ? DIAGRAM.slice(range.from, range.to).split("\n") : undefined;

  it("sends an action or a whole partition by its id", () => {
    const action = document.nodes.find((item) => item.label === "Ship")!;
    expect(lines(activityAiEditRange(document, action.id))).toEqual([":Ship;"]);
    const partition = document.partitions[0]!;
    const partitionLines = lines(activityAiEditRange(document, partition.id));
    expect(partitionLines?.[0]).toBe("partition Checkout {");
    expect(partitionLines?.at(-1)).toBe("}");
    expect(activityAiEditRange(document, "missing")).toBeUndefined();
  });

  it("takes the first selected object", () => {
    const action = document.nodes[0]!;
    const partition = document.partitions[0]!;
    expect(activityAiSelectionRange({})).toBeUndefined();
    expect(activityAiSelectionRange({ partition })).toEqual(partition.sourceRange);
    expect(activityAiSelectionRange({ action, partition })).toEqual(action.sourceRange);
  });
});
