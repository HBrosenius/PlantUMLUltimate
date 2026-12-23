import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "./fixture-repo";
import type { CheckResult, ReviewResult } from "./model";
import { applyRules, ConfigError, parseRules, type RuleSet } from "./rules";
import { run } from "./run";

vi.setConfig({ testTimeout: 30_000 });

const config = (rules: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ version: 1, rules, ...extra });

function problemsOf(text: string): string[] {
  try {
    parseRules(text);
  } catch (error) {
    if (error instanceof ConfigError) return [...error.problems];
    throw error;
  }
  throw new Error("expected the configuration to be refused");
}

describe("the configuration file", () => {
  it("reads every rule with its options, and defaults the severity to warning", () => {
    expect(
      parseRules(
        config({
          "require-title": {},
          "forbid-skinparam": { severity: "error", names: ["handwritten", "Shadowing"], kinds: ["sequence", "class"] },
          "forbid-include": { severity: "note", targets: ["https://", "secret/"] },
          "max-elements": { severity: "error", max: 40 },
        }),
      ),
    ).toEqual({
      requireTitle: { severity: "warning" },
      forbidSkinparam: { severity: "error", names: ["handwritten", "Shadowing"], kinds: ["sequence", "class"] },
      forbidInclude: { severity: "note", targets: ["https://", "secret/"] },
      maxElements: { severity: "error", max: 40 },
    });
  });

  it("accepts a file with no rules switched on, and a byte order mark", () => {
    expect(parseRules(config({}))).toEqual({});
    expect(parseRules(`${String.fromCharCode(0xfeff)}${config({ "require-title": {} })}`)).toEqual({
      requireTitle: { severity: "warning" },
    });
  });

  it.each([
    ["not JSON", "{ rules:", "not valid JSON"],
    ["an array", "[]", "must hold one JSON object"],
    ["a string", '"x"', "must hold one JSON object"],
    ["no version", JSON.stringify({ rules: {} }), "version: is required"],
    ["another version", config({}, { version: 2 }), "version: is required and must be 1 (got 2)"],
    ["a string version", config({}, { version: "1" }), 'got "1"'],
    ["no rules", JSON.stringify({ version: 1 }), "rules: is required"],
    ["rules as a list", JSON.stringify({ version: 1, rules: [] }), "rules: is required"],
    ["an unknown top-level key", config({}, { extends: "x" }), "extends: unknown key"],
    ["an unknown rule", config({ "no-cycles": {} }), "rules.no-cycles: unknown key"],
    ["a rule that is not an object", config({ "require-title": true }), "rules.require-title: must be an object"],
    [
      "an unknown rule option",
      config({ "require-title": { level: "error" } }),
      "rules.require-title.level: unknown key",
    ],
    ["a bad severity", config({ "require-title": { severity: "fatal" } }), "rules.require-title.severity"],
    [
      "a bad kind",
      config({ "require-title": { kinds: ["pie"] } }),
      'rules.require-title.kinds[0]: unknown diagram kind "pie"',
    ],
    ["an empty kinds list", config({ "require-title": { kinds: [] } }), "rules.require-title.kinds"],
    ["no skinparam names", config({ "forbid-skinparam": {} }), "rules.forbid-skinparam.names"],
    ["an empty names list", config({ "forbid-skinparam": { names: [] } }), "rules.forbid-skinparam.names"],
    ["a non-string name", config({ "forbid-skinparam": { names: [1] } }), "rules.forbid-skinparam.names[0]"],
    ["a blank name", config({ "forbid-skinparam": { names: [" "] } }), "rules.forbid-skinparam.names[0]"],
    ["a name with a control character", config({ "forbid-include": { targets: ["a\nb"] } }), "targets[0]"],
    ["no include targets", config({ "forbid-include": {} }), "rules.forbid-include.targets"],
    ["no max", config({ "max-elements": {} }), "rules.max-elements.max"],
    ["a fractional max", config({ "max-elements": { max: 1.5 } }), "rules.max-elements.max"],
    ["a zero max", config({ "max-elements": { max: 0 } }), "rules.max-elements.max"],
    ["a string max", config({ "max-elements": { max: "10" } }), 'got "10"'],
    ["a huge max", config({ "max-elements": { max: 1e9 } }), "rules.max-elements.max"],
  ])("refuses %s", (_name, text, expected) => {
    expect(problemsOf(text).join("\n")).toContain(expected);
  });

  it("lists every problem at once, with the path of each", () => {
    const problems = problemsOf(
      config({ "require-title": { severity: "x" }, "max-elements": { max: 0 }, "forbid-include": {} }, { extra: 1 }),
    );
    expect(problems).toHaveLength(4);
    expect(problems.some((problem) => problem.startsWith("extra:"))).toBe(true);
    expect(problems.some((problem) => problem.startsWith("rules.require-title.severity:"))).toBe(true);
    expect(problems.some((problem) => problem.startsWith("rules.max-elements.max:"))).toBe(true);
    expect(problems.some((problem) => problem.startsWith("rules.forbid-include.targets:"))).toBe(true);
  });

  it("does not let a __proto__ key through", () => {
    const text = '{"version":1,"rules":{"__proto__":{"severity":"error"}}}';
    expect(problemsOf(text).join("\n")).toContain("__proto__: unknown key");
  });
});

const all: RuleSet = parseRules(
  config({
    "require-title": { severity: "error" },
    "forbid-skinparam": { names: ["handwritten", "sequenceMessageAlign"] },
    "forbid-include": { targets: ["secret/", "https://"] },
    "max-elements": { max: 3 },
  }),
);

const apply = (
  source: string,
  rules: RuleSet = all,
  file = "docs/a.puml",
  kind: Parameters<typeof applyRules>[1] = "sequence",
) => applyRules(file, kind, source, rules).map((finding) => `${finding.line}:${finding.severity}:${finding.code}`);

describe("require-title", () => {
  it("passes with a title and flags a diagram without one on the @startuml line", () => {
    const rules = parseRules(config({ "require-title": { severity: "error" } }));
    expect(apply("@startuml\ntitle Login\nA -> B\n@enduml", rules)).toEqual([]);
    expect(apply("@startuml\nTITLE Login\nA -> B\n@enduml", rules)).toEqual([]);
    expect(apply("@startuml\ntitle\n  Login\nend title\nA -> B\n@enduml", rules)).toEqual([]);
    expect(apply("\n@startuml\nA -> B\n@enduml", rules)).toEqual(["2:error:rule-require-title"]);
  });

  it("is not fooled by a comment, a longer word or a block comment", () => {
    const rules = parseRules(config({ "require-title": {} }));
    expect(apply("@startuml\n' title Login\nA -> B\n@enduml", rules)).toEqual(["1:warning:rule-require-title"]);
    expect(apply("@startuml\n/' title Login\nmore '/\nA -> B\n@enduml", rules)).toEqual([
      "1:warning:rule-require-title",
    ]);
    expect(apply("@startuml\ntitles -> B\n@enduml", rules)).toEqual(["1:warning:rule-require-title"]);
  });

  it("skips include fragments and kinds it was not asked about", () => {
    const rules = parseRules(config({ "require-title": { kinds: ["gantt"] } }));
    expect(apply("@startuml\nA -> B\n@enduml", rules)).toEqual([]);
    expect(apply("@startgantt\n[A] lasts 1 day\n@endgantt", rules, "p.puml", "gantt")).toEqual([
      "1:warning:rule-require-title",
    ]);
    expect(apply("A -> B", parseRules(config({ "require-title": {} })), "lib/common.iuml")).toEqual([]);
    expect(apply("@startuml\nA -> B\n@enduml", rules, "p.puml", undefined)).toEqual([]);
  });
});

describe("forbid-skinparam", () => {
  it("finds a forbidden name in the one-line form, ignoring case", () => {
    expect(apply("@startuml\nskinparam handwritten true\nskinparam monochrome true\n@enduml")).toContain(
      "2:warning:rule-forbid-skinparam",
    );
    expect(apply("@startuml\nSkinParam HANDWRITTEN true\n@enduml")).toContain("2:warning:rule-forbid-skinparam");
  });

  it("finds it inside a braces block, alone or joined to the element (the forbidden name list has both forms here)", () => {
    const text = "@startuml\nskinparam sequence {\n  MessageAlign center\n  handwritten true\n}\n@enduml";
    expect(apply(text).filter((finding) => finding.endsWith("forbid-skinparam"))).toEqual([
      "3:warning:rule-forbid-skinparam",
      "4:warning:rule-forbid-skinparam",
    ]);
    const joined = parseRules(config({ "forbid-skinparam": { names: ["sequenceMessageAlign"] } }));
    expect(apply(text, joined)).toEqual(["3:warning:rule-forbid-skinparam"]);
  });

  it("does not report a name that only contains the forbidden one", () => {
    const rules = parseRules(config({ "forbid-skinparam": { names: ["shadow"] } }));
    expect(apply("@startuml\nskinparam shadowing false\nskinparam shadow true\n@enduml", rules)).toEqual([
      "3:warning:rule-forbid-skinparam",
    ]);
  });
});

describe("forbid-include", () => {
  const rules = parseRules(
    config({ "forbid-include": { severity: "error", targets: ["Secret/", "https://", "C4/"] } }),
  );
  it("matches a target that equals or starts with an entry, in every include form", () => {
    const text = [
      "@startuml",
      "!include secret/keys.puml",
      '!include "secret/more.puml"',
      "!include <C4/C4_Container>",
      "!includeurl https://example.com/a.puml",
      "!include_many https://example.com/b.puml",
      "!include shared/ok.puml",
      "!include notsecret/x.puml",
      "@enduml",
    ].join("\n");
    expect(apply(text, rules)).toEqual([
      "2:error:rule-forbid-include",
      "3:error:rule-forbid-include",
      "4:error:rule-forbid-include",
      "5:error:rule-forbid-include",
      "6:error:rule-forbid-include",
    ]);
  });

  it("leaves a commented include and a longer directive name alone", () => {
    expect(apply("@startuml\n' !include secret/a.puml\n!includeish secret/a.puml\n@enduml", rules)).toEqual([]);
  });
});

describe("max-elements", () => {
  it("counts statements and flags the first one over the limit", () => {
    const text = ["@startuml", "A -> B", "B -> C", "C -> D", "D -> E", "E -> F", "@enduml"].join("\n");
    expect(apply(text)).toContain("5:warning:rule-max-elements");
    expect(
      applyRules("a.puml", "sequence", text, all).find((finding) => finding.code === "rule-max-elements")?.message,
    ).toBe("The diagram has 5 statements; the limit is 3 (rule max-elements)");
  });

  it("does not count titles, directives, skinparam blocks, comments and legends", () => {
    const text = [
      "@startuml",
      "title Four things",
      "!include <C4/C4_Container>",
      "skinparam monochrome true",
      "skinparam sequence {",
      "  ArrowColor red",
      "  LifeLineBorderColor blue",
      "}",
      "' a comment",
      "/' a block",
      "comment '/",
      "legend right",
      "  Not a statement",
      "  Nor this",
      "end legend",
      "header",
      "  Also not",
      "end header",
      "hide footbox",
      "A -> B",
      "B -> C",
      "C -> D",
      "@enduml",
    ].join("\n");
    expect(apply(text, parseRules(config({ "max-elements": { max: 3 } })))).toEqual([]);
    expect(apply(text, parseRules(config({ "max-elements": { max: 2 } })))).toEqual(["22:warning:rule-max-elements"]);
  });
});

describe("with a repository", () => {
  let repo: FixtureRepo;
  beforeAll(() => {
    repo = createFixtureRepo();
  });
  afterAll(() => repo.dispose());

  async function cli(...argv: string[]) {
    let stdout = "";
    let stderr = "";
    const code = await run(argv, {
      cwd: repo.root,
      stdout: (text) => (stdout += text),
      stderr: (text) => (stderr += text),
    });
    return { code, stdout, stderr };
  }

  it("changes nothing when there is no configuration file", async () => {
    const json = JSON.parse((await cli("check", "--format", "json")).stdout) as CheckResult;
    expect(json).not.toHaveProperty("teamRules");
    expect(json.findings.some((finding) => finding.code.startsWith("rule-"))).toBe(false);
  });

  it("applies the rules in check, with the severity of each rule and the exit status that follows", async () => {
    repo.write(
      ".plantuml-ultimate.json",
      config({
        "require-title": { severity: "error", kinds: ["sequence"] },
        "forbid-include": { severity: "warning", targets: ["C4/"] },
      }),
    );
    const outcome = await cli("check", "--format", "json");
    const result = JSON.parse(outcome.stdout) as CheckResult;
    expect(result.teamRules).toEqual({ file: ".plantuml-ultimate.json", rules: 2 });
    const titles = result.findings.filter((finding) => finding.code === "rule-require-title");
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((finding) => finding.severity === "error" && finding.line !== undefined)).toBe(true);
    expect(
      result.findings.some(
        (finding) => finding.code === "rule-forbid-include" && finding.file === "docs/containers.puml",
      ),
    ).toBe(true);
    expect(result.ok).toBe(false);
    expect(outcome.code).toBe(1);
    expect((await cli("check")).stdout).toContain("Team rules: .plantuml-ultimate.json (2 rules)");
    expect((await cli("check", "--format", "markdown")).stdout).toContain("Team rules:");
  });

  it("applies the head version of the rules in review, to the changed files only", async () => {
    const result = JSON.parse((await cli("review", "--base", "base", "--format", "json")).stdout) as ReviewResult;
    const changed = new Set(result.files.map((file) => file.path));
    const rule = result.findings.filter((finding) => finding.code.startsWith("rule-"));
    expect(rule.length).toBeGreaterThan(0);
    expect(rule.every((finding) => changed.has(finding.file))).toBe(true);
    expect(result.teamRules).toEqual({ file: ".plantuml-ultimate.json", rules: 2 });
    expect((await cli("review", "--base", "base")).stdout).toContain("Team rules: .plantuml-ultimate.json (2 rules)");
  });

  it("makes a warning-only rule pass unless --strict", async () => {
    repo.write(".plantuml-ultimate.json", config({ "max-elements": { max: 1 } }));
    expect((await cli("check", "docs/sequence.puml")).code).toBe(0);
    expect((await cli("check", "docs/sequence.puml", "--strict")).code).toBe(1);
  });

  it.each([
    ["not JSON", "{ nope"],
    ["an unknown rule", config({ "no-such-rule": {} })],
    ["a bad option", config({ "max-elements": { max: -1 } })],
  ])("exits 2 with the problems on stderr for %s, and prints no report", async (_name, text) => {
    repo.write(".plantuml-ultimate.json", text);
    for (const argv of [["check"], ["review", "--base", "base"], ["review", "--base", "base", "--format", "json"]]) {
      const outcome = await cli(...argv);
      expect(outcome.code).toBe(2);
      expect(outcome.stdout).toBe("");
      expect(outcome.stderr).toContain(".plantuml-ultimate.json is not valid:");
    }
  });

  it("exits 2 for a configuration file that is too large", async () => {
    repo.write(".plantuml-ultimate.json", `{"version":1,"rules":{},"pad":"${"x".repeat(70_000)}"}`);
    const outcome = await cli("check");
    expect(outcome.code).toBe(2);
    expect(outcome.stderr).toContain("larger than 64 KiB");
  });
});

describe("rules limited to kinds and boards", () => {
  const board = "@startwbs\n* Board <<kanban>>\n** To do\n@endwbs\n";

  it("applies a kanban rule to boards, and a wbs rule not", () => {
    const only = (kind: string) => parseRules(config({ "require-title": { kinds: [kind] } }));
    expect(applyRules("board.puml", "kanban", board, only("wbs"))).toEqual([]);
    expect(applyRules("board.puml", "kanban", board, only("kanban"))).toHaveLength(1);
  });
});
