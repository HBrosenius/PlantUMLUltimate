// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildReviewGroups,
  createReviewMarkdown,
  createUnifiedPatch,
  detectDiagramKind,
  type DiagramKind,
} from "./index";

/**
 * Guards the "no DOM" rule: this file runs in plain Node (no jsdom), so a browser global used anywhere in the
 * review path fails here. The package's tsconfig has no DOM library either, so the compiler catches most cases
 * first. The cases mirror the five reviewed kinds from the R0 spike.
 */
const cases: { name: string; kind: DiagramKind; left: string; right: string; titles: string[] }[] = [
  {
    name: "sequence",
    kind: "sequence",
    left: "@startuml\nAlice -> Backend: login(user, pass)\nBackend --> Alice: token\n@enduml\n",
    right:
      "@startuml\nAlice -> Backend: login(user, pass)\nBackend --> Alice: token\nAlice -> Backend: logout()\n@enduml\n",
    titles: ["Add message Alice → Backend"],
  },
  {
    name: "class",
    kind: "class",
    left: "@startuml\nclass User {\n  +name: String\n}\nclass Order\nUser --> Order\n@enduml\n",
    right:
      "@startuml\nclass User {\n  +name: String\n  +email: String\n}\nclass Order\nclass Invoice\nUser --> Order\nOrder --> Invoice\n@enduml\n",
    titles: ["Add field `+email: String` to `User`", "Add class `Invoice`", "Add association `Order → Invoice`"],
  },
  {
    name: "c4",
    kind: "c4",
    left: [
      "@startuml",
      "!include <C4/C4_Container>",
      'Person(user, "User")',
      'Container(web, "Web", "React")',
      'Container(api, "API", "Node")',
      'ContainerDb(db, "Database", "Postgres")',
      'Rel(user, web, "Uses")',
      'Rel(web, api, "Calls")',
      'Rel(api, db, "Reads")',
      "@enduml",
      "",
    ].join("\n"),
    right: [
      "@startuml",
      "!include <C4/C4_Container>",
      'Person(user, "User")',
      'Container(web, "Web", "React")',
      'Container(api, "API", "Node")',
      'ContainerDb(db, "Primary database", "Postgres")',
      'Rel(user, web, "Uses")',
      'Rel(web, api, "Requests")',
      'Rel(api, db, "Reads")',
      "@enduml",
      "",
    ].join("\n"),
    titles: ["Change container `db`: label", "Change relationship `web → api`: label"],
  },
  {
    name: "state",
    kind: "state",
    left: "@startuml\n[*] --> Idle\nIdle --> Running : start\nstate Running\n@enduml\n",
    right:
      "@startuml\n[*] --> Idle\nIdle --> Running : start\nstate Running\nstate Paused\nRunning --> Paused : pause\n@enduml\n",
    titles: ["Add 1 state and 1 transition"],
  },
  {
    name: "gantt",
    kind: "gantt",
    left: "@startgantt\nProject starts 2026-03-02\n[Design] lasts 3 days\n[Build] lasts 5 days\n@endgantt\n",
    right: "@startgantt\nProject starts 2026-03-02\n[Design] lasts 5 days\n[Build] lasts 5 days\n@endgantt\n",
    titles: ["Change Design duration from 3 to 5 days"],
  },
];

describe("review core in plain Node", () => {
  it("has no browser globals", () => {
    const globals = globalThis as Record<string, unknown>;
    expect(globals["document"]).toBeUndefined();
    expect(globals["window"]).toBeUndefined();
  });

  for (const testCase of cases) {
    it(`reviews a ${testCase.name} change deterministically`, () => {
      const first = buildReviewGroups(testCase.left, testCase.right, testCase.kind);
      const second = buildReviewGroups(testCase.left, testCase.right, testCase.kind);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      expect(first.length).toBeGreaterThan(0);
      expect(first.map((group) => group.title)).toEqual(testCase.titles);
      expect(createUnifiedPatch("a.puml", testCase.left, testCase.right)).toContain("@@");
      expect(createReviewMarkdown("a.puml", testCase.left, testCase.right, first)).toContain("## Diagram changes");
    });
  }

  it("detects each fixture's kind without a DOM", () => {
    expect(detectDiagramKind(cases[4]!.left)).toBe("gantt");
    expect(detectDiagramKind(cases[3]!.left)).toBe("state");
  });
});
