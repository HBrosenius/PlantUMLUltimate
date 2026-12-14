import { describe, expect, it } from "vitest";
import { reviewProposal } from "./features/ai-edits/proposal-checks";
import { createReviewMarkdown } from "./features/git/git-propose";
import { applyReviewGroups, buildReviewGroups, type ReviewGroup } from "@plantuml-studio/review-core";

const BASE = `@startuml
title Machine
hide empty description
state "Waiting for work" as Idle
state Running : busy
state Job {
  [*] --> Load
  Load --> Run : go
}
state Check <<choice>>
Idle --> Running : start
Running -[#blue]-> Idle : stop
Running --> Check
Check --> Job
note right of Idle : starts here
Job --> [*]
@enduml`;

const NESTED = `@startuml
state Job {
  state Load
  state Run
  Load --> Run
}
state Other
Other --> Job
@enduml`;

const replace = (source: string, from: string, to: string) => {
  if (!source.includes(from)) throw new Error(`Fixture does not contain ${from}`);
  return source.replace(from, to);
};
const review = (before: string, after: string) => buildReviewGroups(before, after, "state");
const summary = (groups: ReviewGroup[]) => groups.map((group) => `${group.title} [${group.confidence}]`);

/** Each case: the two sources and the review groups the user should see. */
const CASES: [string, () => [string, string], string[]][] = [
  [
    "an added state",
    () => [BASE, replace(BASE, "state Check <<choice>>", "state Check <<choice>>\nstate Failed")],
    ["Add state `Failed` [confirmed]"],
  ],
  [
    "a state added inside a composite",
    () => [NESTED, replace(NESTED, "  state Run\n", "  state Run\n  state Spare\n")],
    ["Add state `Spare` in `Job` [confirmed]"],
  ],
  [
    "a removed state with its transitions",
    () => [
      BASE,
      replace(BASE, "state Running : busy\n", "")
        .replace("Idle --> Running : start\n", "")
        .replace("Running -[#blue]-> Idle : stop\n", "")
        .replace("Running --> Check\n", ""),
    ],
    ["Remove state `Running` [confirmed]", "Remove 3 transitions [confirmed]"],
  ],
  [
    "a renamed state with every reference",
    () => [BASE, BASE.replace(/\bRunning\b/g, "Active")],
    [
      "Possible rename of state `Running` → `Active` (part 1) [probable]",
      "Possible rename of state `Running` → `Active` (part 2) [probable]",
    ],
  ],
  [
    "a renamed state whose label changed too",
    () => [NESTED, replace(NESTED, "state Other\nOther --> Job", 'state "Spare" as Alt\nAlt --> Job')],
    ["Possible rename of state `Other` → `Alt` [probable]"],
  ],
  [
    "a changed label",
    () => [BASE, replace(BASE, '"Waiting for work"', '"Ready"')],
    ["Change state `Idle`: label [confirmed]"],
  ],
  [
    "a changed kind",
    () => [BASE, replace(BASE, "state Check <<choice>>", "state Check <<fork>>")],
    ["Change fork `Check`: kind, stereotype [confirmed]"],
  ],
  [
    "a changed description",
    () => [BASE, replace(BASE, "state Running : busy", "state Running : working")],
    ["Change state `Running`: description [confirmed]"],
  ],
  [
    "a state moved into a composite",
    () => [
      NESTED,
      replace(replace(NESTED, "state Other\n", ""), "  Load --> Run\n}", "  Load --> Run\n  state Other\n}"),
    ],
    ["Move state `Other` into `Job` (part 1) [probable]", "Move state `Other` into `Job` (part 2) [probable]"],
  ],
  [
    "a state moved out of a composite",
    () => [NESTED, replace(replace(NESTED, "  state Run\n", ""), "state Other\n", "state Other\nstate Run\n")],
    ["Move state `Run` out of `Job` (part 1) [probable]", "Move state `Run` out of `Job` (part 2) [probable]"],
  ],
  [
    "a changed transition label",
    () => [BASE, replace(BASE, "Idle --> Running : start", "Idle --> Running : begin")],
    ["Change transition `Idle` → `Running`: label [confirmed]"],
  ],
  [
    "a changed transition direction and colour",
    () => [BASE, replace(BASE, "Idle --> Running : start", "Idle -down[#red]-> Running : start")],
    ["Change transition `Idle` → `Running`: direction, colour [confirmed]"],
  ],
  [
    "a changed transition line style",
    () => [BASE, replace(BASE, "Running -[#blue]-> Idle : stop", "Running -[#blue,dashed]-> Idle : stop")],
    ["Change transition `Running` → `Idle`: line style [confirmed]"],
  ],
  [
    "a reconnected transition",
    () => [BASE, replace(BASE, "Running --> Check", "Running --> Job")],
    ["Reconnect transition `Running` → `Check` to `Running` → `Job` [confirmed]"],
  ],
  [
    "an added and a removed transition",
    () => [BASE, replace(replace(BASE, "Check --> Job\n", ""), "Job --> [*]", "Idle --> Job : again\nJob --> [*]")],
    ["Remove transition `Check` → `Job` [confirmed]", "Add transition `Idle` → `Job` [confirmed]"],
  ],
  [
    "a changed note",
    () => [BASE, replace(BASE, "note right of Idle : starts here", "note right of Idle : begins here")],
    ["Change note on `Idle` [confirmed]"],
  ],
  [
    "an added note",
    () => [BASE, replace(BASE, "Job --> [*]", "note left of Running : hot\nJob --> [*]")],
    ["Add note on `Running` [confirmed]"],
  ],
  [
    "a removed note",
    () => [BASE, replace(BASE, "note right of Idle : starts here\n", "")],
    ["Remove note on `Idle` [confirmed]"],
  ],
  [
    "a changed title",
    () => [BASE, replace(BASE, "title Machine", "title Engine")],
    ['Change title "Machine" → "Engine" [confirmed]'],
  ],
  [
    "a set direction",
    () => [BASE, replace(BASE, "title Machine", "left to right direction\ntitle Machine")],
    ['Set direction "left-to-right" [confirmed]'],
  ],
  [
    "a removed hide empty description",
    () => [BASE, replace(BASE, "hide empty description\n", "")],
    ['Remove empty description display "hidden" [confirmed]'],
  ],
  [
    "comment-only edits",
    () => [BASE, replace(BASE, "state Check <<choice>>", "' decide\nstate Check <<choice>>")],
    ["Edit comments or blank lines [confirmed]"],
  ],
  [
    "an unknown construct",
    () => [BASE, replace(BASE, "title Machine", "title Machine\nskinparam shadowing false")],
    ["Unclassified source change [unclassified]"],
  ],
];

describe("state semantic review", () => {
  it.each(CASES)("describes %s", (_name, make, expected) => {
    const [before, after] = make();
    expect(summary(review(before, after))).toEqual(expected);
  });

  it("targets the states and transitions a group touches", () => {
    const groups = review(BASE, replace(BASE, '"Waiting for work"', '"Ready"'));
    expect(groups[0]!.leftTargets).toEqual([
      { kind: "state-node", id: "Idle", label: "Waiting for work", alias: "Idle" },
    ]);
    expect(groups[0]!.rightTargets).toEqual([{ kind: "state-node", id: "Idle", label: "Ready", alias: "Idle" }]);
    const relabelled = review(BASE, replace(BASE, "Idle --> Running : start", "Idle --> Running : begin"));
    expect(relabelled[0]!.rightTargets).toEqual([
      { kind: "state-transition", from: "Idle", to: "Running", label: "begin" },
    ]);
  });

  it("describes a rename in detail and leaves every referencing line to it", () => {
    const after = BASE.replace(/\bRunning\b/g, "Active");
    const groups = review(BASE, after);
    expect(groups[0]!.detail).toContain("name Running → Active");
    expect(groups[0]!.detail).toContain("lines referring to it were updated");
    expect(groups.every((group) => group.confidence === "probable")).toBe(true);
    // The two parts cannot be taken apart: together they give the renamed source.
    expect(applyReviewGroups(BASE, groups, new Set(groups.map((group) => group.id)))).toBe(after);
  });

  it("applies selected groups to the left source", () => {
    const after = replace(replace(BASE, '"Waiting for work"', '"Ready"'), "note right of Idle : starts here\n", "");
    const groups = review(BASE, after);
    expect(summary(groups)).toEqual(["Change state `Idle`: label [confirmed]", "Remove note on `Idle` [confirmed]"]);
    const label = groups.find((group) => group.title.startsWith("Change state"))!;
    expect(applyReviewGroups(BASE, groups, new Set([label.id]))).toBe(replace(BASE, '"Waiting for work"', '"Ready"'));
  });

  it("matches states by alias when the label changes and a shared label does not", () => {
    const before = '@startuml\nstate "Work" as A\nstate "Work" as B\nA --> B\n@enduml';
    const after = before.replace('"Work" as B', '"Done" as B');
    expect(summary(review(before, after))).toEqual(["Change state `B`: label [confirmed]"]);
  });

  it("marks changes inside an !if as probable", () => {
    const before = "@startuml\nstate A\n!if (%true())\nstate B\n!endif\nA --> B\n@enduml";
    const after = before.replace("state B", "state B : new");
    const groups = review(before, after);
    expect(groups[0]).toMatchObject({ title: "Change state `B`: description", confidence: "probable" });
    expect(groups[0]!.detail).toContain("preprocessor");
  });

  it("falls back to the line review for unusable sources", () => {
    const unparseable = "@startuml\n@enduml";
    const groups = review(unparseable, `${unparseable}\nA --> B`);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.leftTargets).toEqual([]);
    expect(groups[0]!.rightTargets).toEqual([]);
    const included = "@startuml\n!include other.puml\nstate A\nA --> B\n@enduml";
    expect(review(included, included.replace("A --> B", "A --> C"))[0]!.title).not.toMatch(/transition/);
    const tooBig = `@startuml\nstate A : ${"x".repeat(150_000)}\n@enduml`;
    expect(() => review(tooBig, `${tooBig}\nstate B`)).not.toThrow();
  });

  it("reviews an AI proposal and a Git propose description by state", () => {
    const proposal = replace(BASE, "Idle --> Running : start", "Idle --> Running : begin");
    const reviewed = reviewProposal("state", BASE, proposal, undefined);
    expect(summary(reviewed.groups)).toEqual(["Change transition `Idle` → `Running`: label [confirmed]"]);
    expect(reviewed.initiallySelected.size).toBe(1);
    const markdown = createReviewMarkdown("machine.puml", BASE, proposal, reviewed.groups);
    expect(markdown).toContain("Change transition");
    expect(markdown).not.toContain("Unclassified source change");
  });
});
