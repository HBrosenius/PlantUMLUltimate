import { describe, expect, it } from "vitest";
import { parseGantt } from "@plantuml-studio/diagram-gantt";
import { parseSequence } from "@plantuml-studio/diagram-sequence";
import { parseUseCase } from "@plantuml-studio/diagram-usecase";
import { parseClassDiagram } from "@plantuml-studio/diagram-class";
import { parseActivity } from "@plantuml-studio/diagram-activity";
import { parseWbs } from "@plantuml-studio/diagram-wbs";
import type { DiagramKind } from "./model";
import { createSemanticSymbolProvider } from "./semantic-symbol-provider";
import { inlineLabelRenameRequest } from "./inline-label-rename";

describe("semantic symbol provider contract", () => {
  const cases: Array<{ kind: DiagramKind; source: string; next: string }> = [
    { kind: "gantt", source: "@startgantt\n[Build] lasts 2 days\n@endgantt", next: "Compile" },
    { kind: "sequence", source: '@startuml\nparticipant "API User" as User\n@enduml', next: "Client" },
    {
      kind: "sequence",
      source: "@startuml\ncreate database Store\nAPI -> Store: Save\n@enduml",
      next: "Orders",
    },
    { kind: "usecase", source: '@startuml\nactor "Customer" as C\n@enduml', next: "Buyer" },
    { kind: "class", source: '@startuml\nclass "Order" as O\n@enduml', next: "Purchase" },
    { kind: "activity", source: "@startuml\n:Review order;\n@enduml", next: "Approve order" },
    { kind: "wbs", source: "@startwbs\n*(project) Project\n@endwbs", next: "initiative" },
    {
      kind: "sequence",
      source:
        "@startuml\n{request} Alice -> Bob: Call\n{request} <-> {response}: 1s\n{response} Bob --> Alice: Done\n@enduml",
      next: "call-start",
    },
    { kind: "usecase", source: '@startuml\npackage "Sales" as sales {\n}\n@enduml', next: "Commerce" },
    { kind: "class", source: '@startuml\nnamespace "Domain" as domain {\n}\n@enduml', next: "Core" },
  ];

  for (const item of cases)
    it(`provides navigation, validation, and rename for ${item.kind}`, () => {
      const provider = createSemanticSymbolProvider({
        diagramKind: item.kind,
        source: item.source,
        gantt: parseGantt(item.source).document,
        sequence: parseSequence(item.source),
        useCase: parseUseCase(item.source),
        classDiagram: parseClassDiagram(item.source),
        activity: parseActivity(item.source),
        wbs: parseWbs(item.source),
      });
      const occurrence = provider.occurrences[0]!;
      expect(provider.occurrenceAt(occurrence.range.from)).toBe(occurrence);
      expect(provider.occurrencesFor(occurrence).length).toBeGreaterThan(0);
      const request = provider.renameRequest(occurrence)!;
      expect(provider.renameOccurrenceCount(request)).toBeGreaterThan(0);
      expect(provider.validateRename(request, item.next)).toBeUndefined();
      expect(provider.rename(request, item.next).source).not.toBe(item.source);
    });

  it("renames Class aliases inside member type signatures without changing prose", () => {
    const source =
      '@startuml\nclass "Customer account" as Account\nclass Service {\n  +owner: Account\n  +load(fallback: List<Account>): Map<String, Account>\n}\nService --> Account : Account prose\n@enduml';
    const provider = createSemanticSymbolProvider({
      diagramKind: "class",
      source,
      gantt: parseGantt(source).document,
      sequence: parseSequence(source),
      useCase: parseUseCase(source),
      classDiagram: parseClassDiagram(source),
      activity: parseActivity(source),
      wbs: parseWbs(source),
    });
    const occurrence = provider.occurrences.find(
      (item) => item.kind === "class-entity" && item.key === "account" && item.role === "reference",
    )!;
    const request = provider.renameRequest(occurrence)!;
    const renamed = provider.rename(request, "Profile").source!;

    expect(provider.renameOccurrenceCount(request)).toBe(5);
    expect(renamed).toContain('class "Customer account" as Profile');
    expect(renamed).toContain("+owner: Profile");
    expect(renamed).toContain("List<Profile>");
    expect(renamed).toContain("Map<String, Profile>");
    expect(renamed).toContain("Service --> Profile : Account prose");
  });
});

describe("renaming names that contain double quotes", () => {
  const provider = (kind: DiagramKind, source: string) =>
    createSemanticSymbolProvider({
      diagramKind: kind,
      source,
      gantt: parseGantt(source).document,
      sequence: parseSequence(source),
      useCase: parseUseCase(source),
      classDiagram: parseClassDiagram(source),
      activity: parseActivity(source),
      wbs: parseWbs(source),
    });

  it.each([
    [
      "class",
      '@startuml\nclass "Say &#34;Hi&#34;"\n@enduml',
      (next: string) => parseClassDiagram(next).entities[0]?.label,
    ],
    [
      "usecase",
      '@startuml\nusecase "Print &#34;Draft&#34;"\n@enduml',
      (next: string) => parseUseCase(next).useCases[0]?.label,
    ],
    [
      "sequence",
      '@startuml\nparticipant "The &#34;Core&#34; API"\n@enduml',
      (next: string) => parseSequence(next).participants[0]?.label,
    ],
  ] as const)("finds and renames a %s name with quotes", (kind, source, label) => {
    const symbols = provider(kind, source);
    const occurrence = symbols.occurrences[0];
    expect(occurrence).toBeDefined();
    const request = symbols.renameRequest(occurrence!)!;
    const result = symbols.rename(request, 'New "Name"');
    expect(result.source).toBeDefined();
    expect(label(result.source!)).toBe('New "Name"');
  });
});

describe("C4 symbols", () => {
  const source = [
    "@startuml",
    "!include <C4/C4_Container>",
    'Person(user, "Customer")',
    'System_Boundary(shop, "Shop") {',
    '  Container(web, "Web app", "React")',
    "}",
    'Rel(user, web, "Uses")',
    "Lay_R(user, web)",
    "@enduml",
  ].join("\n");
  const symbols = (text: string) =>
    createSemanticSymbolProvider({
      diagramKind: "c4",
      source: text,
      gantt: parseGantt(text).document,
      sequence: parseSequence(text),
      useCase: parseUseCase(text),
      classDiagram: parseClassDiagram(text),
      activity: parseActivity(text),
      wbs: parseWbs(text),
    });

  it("lists declarations and references, and finds every reference of an alias", () => {
    const provider = symbols(source);
    const declaration = provider.occurrences.find((item) => item.key === "web" && item.role === "declaration")!;
    expect(declaration.kind).toBe("c4-element");
    expect(provider.occurrencesFor(declaration).map((item) => item.role)).toEqual([
      "declaration",
      "reference",
      "reference",
    ]);
    expect(provider.occurrenceAt(declaration.range.from + 1)).toBe(declaration);
  });

  it("renames an alias in its declaration, relationships and layout hints, and only there", () => {
    const provider = symbols(source);
    const declaration = provider.occurrences.find((item) => item.key === "web" && item.role === "declaration")!;
    const request = provider.renameRequest(declaration)!;
    expect(request.mode).toBe("C4 alias");
    expect(provider.renameOccurrenceCount(request)).toBe(3);
    expect(provider.validateRename(request, "frontend")).toBeUndefined();
    const result = provider.rename(request, "frontend");
    expect(result).toMatchObject({ nextKey: "frontend" });
    expect(result.source).toBe(
      source
        .replace("Container(web,", "Container(frontend,")
        .replace("Rel(user, web,", "Rel(user, frontend,")
        .replace("Lay_R(user, web)", "Lay_R(user, frontend)"),
    );
  });

  it("refuses an alias with a dot, a used alias and an alias that is not declared", () => {
    const provider = symbols(source);
    const web = provider.occurrences.find((item) => item.key === "web" && item.role === "declaration")!;
    const request = provider.renameRequest(web)!;
    expect(provider.validateRename(request, "a.b")).toContain("dot");
    expect(provider.validateRename(request, "user")).toContain("already used");
    expect(provider.validateRename(request, "")).toContain("required");
    expect(provider.rename(request, "user")).toMatchObject({ error: expect.stringContaining("already used") });
    const undeclared = symbols(source.replace("Rel(user, web,", "Rel(user, ghost,")).occurrences.find(
      (item) => item.key === "ghost",
    )!;
    expect(symbols(source.replace("Rel(user, web,", "Rel(user, ghost,")).renameRequest(undeclared)).toBeUndefined();
  });

  it("refuses a rename inside a procedure with the message of the source edit", () => {
    const text = [
      "@startuml",
      "!include <C4/C4_Container>",
      'Person(user, "Customer")',
      "!if (true)",
      'Container(web, "Web")',
      "!endif",
      "@enduml",
    ].join("\n");
    const provider = symbols(text);
    const declaration = provider.occurrences.find((item) => item.key === "web")!;
    const request = provider.renameRequest(declaration)!;
    expect(provider.validateRename(request, "frontend")).toContain("inside an !if block");
  });

  it("does not treat the label as an inline-rename target", () => {
    // The label is written through the same operation as the properties panel, not through a symbol.
    const provider = symbols(source);
    expect(inlineLabelRenameRequest(provider, "c4", "web")).toBeUndefined();
  });
});

describe("per-kind rename requests, validation and rename", () => {
  const build = (diagramKind: DiagramKind, source: string) =>
    createSemanticSymbolProvider({
      diagramKind,
      source,
      gantt: parseGantt(source).document,
      sequence: parseSequence(source),
      useCase: parseUseCase(source),
      classDiagram: parseClassDiagram(source),
      activity: parseActivity(source),
      wbs: parseWbs(source),
    });
  const site = (
    provider: ReturnType<typeof build>,
    kind: string,
    value: string,
    role: "declaration" | "reference" = "declaration",
  ) => provider.occurrences.find((item) => item.kind === kind && item.value === value && item.role === role)!;

  it("has no symbols in a plain PlantUML diagram", () => {
    expect(build("plantuml", "@startuml\nA -> B\n@enduml").occurrences).toEqual([]);
  });

  describe("Gantt", () => {
    const source = "@startgantt\n[Build] as [b] on {Ada} lasts 2 days\n[Test] on {Bob} lasts 1 day\n@endgantt";

    it("renames the label of an aliased task, keeping the alias as the key", () => {
      const symbols = build("gantt", source);
      const request = symbols.renameRequest(site(symbols, "task", "Build"))!;
      expect(request.mode).toBe("task");
      const result = symbols.rename(request, "Compile");
      expect(result.source).toContain("[Compile] as [b]");
      expect(result.nextKey).toBe("b");
      expect(result.validateGenerated).toBe(true);
    });

    it("renames the alias of a task and follows the new key", () => {
      const symbols = build("gantt", source);
      const request = symbols.renameRequest(site(symbols, "task", "b", "reference"))!;
      expect(request.mode).toBe("task alias");
      expect(symbols.validateRename(request, "compile")).toBeUndefined();
      const result = symbols.rename(request, "compile");
      expect(result.source).toContain("[Build] as [compile]");
      expect(result.nextKey).toBe("compile");
      expect(symbols.renameOccurrences(request).every((item) => item.value === "b")).toBe(true);
    });

    it("reports a task that is gone", () => {
      const symbols = build("gantt", source);
      const request = symbols.renameRequest(site(symbols, "task", "Test"))!;
      const stale = build("gantt", "@startgantt\n@endgantt");
      expect(stale.validateRename(request, "X")).toBe("Task not found");
      expect(stale.rename(request, "X")).toEqual({ error: "Task not found" });
    });

    it("renames a person everywhere and reports the change for other documents", () => {
      const symbols = build("gantt", source);
      const request = symbols.renameRequest(site(symbols, "person", "Ada", "reference"))!;
      expect(request.mode).toBe("person");
      expect(symbols.validateRename(request, "Grace")).toBeUndefined();
      const result = symbols.rename(request, " Grace ");
      expect(result.source).toContain("{Grace}");
      expect(result.nextKey).toBe("grace");
      expect(result.personRename).toEqual({ from: "Ada", to: "Grace" });
    });

    it("refuses a person name with a comma or one that another person has", () => {
      const symbols = build("gantt", source);
      const request = symbols.renameRequest(site(symbols, "person", "Ada", "reference"))!;
      expect(symbols.validateRename(request, "A,B")).toBe("Person name cannot contain braces, commas, or colons");
      expect(symbols.validateRename(request, "Bob")).toEqual(expect.any(String));
    });
  });

  describe("Mindmap", () => {
    const source = "@startmindmap\n* Root\n** One\n@endmindmap";

    it("renames a node and keeps its id as the key", () => {
      const symbols = build("mindmap", source);
      const request = symbols.renameRequest(site(symbols, "mindmap-node", "One"))!;
      expect(request.mode).toBe("Mindmap node");
      expect(symbols.validateRename(request, "Two")).toBeUndefined();
      const result = symbols.rename(request, "Two");
      expect(result.source).toContain("** Two");
      expect(result.nextKey).toBe("mindmap-1");
    });

    it("refuses a line break, and a rename that changes nothing", () => {
      const symbols = build("mindmap", source);
      const request = symbols.renameRequest(site(symbols, "mindmap-node", "One"))!;
      expect(symbols.validateRename(request, "a\nb")).toBe("Mindmap node names cannot contain line breaks");
      expect(symbols.rename(request, "One")).toEqual({ error: "Rename made no changes" });
    });

    it("offers no rename for a Markdown-form node", () => {
      const markdown = "@startmindmap\n# Root\n## One\n@endmindmap";
      const symbols = build("mindmap", markdown);
      expect(symbols.renameRequest(symbols.occurrences[0]!)).toBeUndefined();
    });

    it("reports a node that is gone", () => {
      const request = (() => {
        const symbols = build("mindmap", source);
        return symbols.renameRequest(site(symbols, "mindmap-node", "One"))!;
      })();
      const stale = build("mindmap", "@startmindmap\n* Root\n@endmindmap");
      expect(stale.validateRename(request, "X")).toBe("Mindmap node not found");
      expect(stale.rename(request, "X")).toEqual({ error: "Mindmap node not found" });
    });
  });

  describe("Sequence", () => {
    const source = '@startuml\nparticipant "API" as A\nparticipant B\n{r} A -> B: hi\n{r} <-> {s}: 1s\n@enduml';

    it("renames a participant by alias or by label", () => {
      const symbols = build("sequence", source);
      const alias = symbols.renameRequest(site(symbols, "participant", "A"))!;
      expect(alias.mode).toBe("participant alias");
      expect(symbols.rename(alias, "Client").source).toContain("participant API as Client");
      const label = symbols.renameRequest(site(symbols, "participant", "API"))!;
      expect(label.mode).toBe("participant");
      expect(symbols.rename(label, "Gateway").source).toContain("participant Gateway as A");
    });

    it("refuses a duplicate participant identity", () => {
      const symbols = build("sequence", source);
      const alias = symbols.renameRequest(site(symbols, "participant", "A"))!;
      expect(symbols.validateRename(alias, "B")).toEqual(expect.any(String));
    });

    it("validates and renames a sequence anchor", () => {
      const symbols = build("sequence", source);
      const request = symbols.renameRequest(site(symbols, "sequence-anchor", "r"))!;
      expect(request.mode).toBe("sequence anchor");
      expect(symbols.validateRename(request, "1bad")).toMatch(/^Sequence anchors must start with a letter/);
      expect(symbols.validateRename(request, "go")).toBeUndefined();
      expect(symbols.rename(request, "go").source).toContain("{go} A -> B: hi");
      expect(symbols.rename(request, "r")).toEqual({ error: "Rename made no changes" });
    });

    it("reports a participant that is gone", () => {
      const symbols = build("sequence", source);
      const request = symbols.renameRequest(site(symbols, "participant", "B"))!;
      const stale = build("sequence", "@startuml\nparticipant X\n@enduml");
      expect(stale.validateRename(request, "Z")).toBe("Participant not found");
      expect(stale.rename(request, "Z")).toEqual({ error: "Participant not found" });
      expect(stale.renameRequest(request.occurrence)).toBeUndefined();
    });

    it("validates and refuses a no-op rename of a created participant", () => {
      const created = "@startuml\ncreate database Store\nAPI -> Store: Save\n@enduml";
      const symbols = build("sequence", created);
      const request = symbols.renameRequest(site(symbols, "participant", "Store"))!;
      expect(symbols.validateRename(request, 'a"b')).toBe("Participant names cannot contain quotes or line breaks");
      expect(symbols.rename(request, "Store")).toEqual({ error: "Rename made no changes" });
    });
  });

  describe("Use Case", () => {
    const source = '@startuml\nactor "Customer" as C\nusecase U\npackage "Sales" as S {\n}\nC --> U\n@enduml';

    it("renames an actor by alias or by label", () => {
      const symbols = build("usecase", source);
      const alias = symbols.renameRequest(site(symbols, "actor", "C"))!;
      expect(alias.mode).toBe("actor alias");
      expect(symbols.rename(alias, "Buyer").nextKey).toBe("buyer");
      const label = symbols.renameRequest(site(symbols, "actor", "Customer"))!;
      expect(label.mode).toBe("actor");
      expect(symbols.rename(label, "Client").source).toContain('actor "Client" as C');
      expect(symbols.renameOccurrences(label).map((item) => item.value)).toEqual(["Customer"]);
    });

    it("validates aliases strictly and names loosely", () => {
      const symbols = build("usecase", source);
      const alias = symbols.renameRequest(site(symbols, "actor", "C"))!;
      expect(symbols.validateRename(alias, "a b")).toBe(
        "Alias can only contain letters, numbers, underscores, dots, dollars, or dashes",
      );
      expect(symbols.validateRename(alias, "U")).toEqual(expect.any(String));
      const label = symbols.renameRequest(site(symbols, "actor", "Customer"))!;
      expect(symbols.validateRename(label, 'a"b')).toBe("Name names cannot contain quotes or line breaks");
    });

    it("renames a package by alias or label", () => {
      const symbols = build("usecase", source);
      const alias = symbols.renameRequest(site(symbols, "usecase-package", "S"))!;
      expect(alias.mode).toBe("use case package alias");
      expect(symbols.rename(alias, "Shop").source).toContain('"Sales" as Shop');
      const label = symbols.renameRequest(site(symbols, "usecase-package", "Sales"))!;
      expect(label.mode).toBe("use case package");
      expect(symbols.rename(label, "Revenue").source).toContain('"Revenue" as S');
      expect(symbols.validateRename(label, 'x"')).toBe("Package names cannot contain quotes or line breaks");
    });

    it("reports elements and packages that are gone", () => {
      const symbols = build("usecase", source);
      const actor = symbols.renameRequest(site(symbols, "actor", "C"))!;
      const pkg = symbols.renameRequest(site(symbols, "usecase-package", "S"))!;
      const stale = build("usecase", "@startuml\n@enduml");
      expect(stale.validateRename(actor, "X")).toBe("Use Case element not found");
      expect(stale.rename(actor, "X")).toEqual({ error: "Use Case element not found" });
      expect(stale.validateRename(pkg, "X")).toBe("Package not found");
      expect(stale.rename(pkg, "X")).toEqual({ error: "Use Case package not found" });
      expect(stale.renameRequest(actor.occurrence)).toBeUndefined();
      expect(stale.renameRequest(pkg.occurrence)).toBeUndefined();
    });
  });

  describe("Class", () => {
    const source = '@startuml\nclass "Order" as O\nclass P\npackage "Dom" as D {\n}\nO --> P\n@enduml';

    it("renames an entity by alias and by label, and a package by alias", () => {
      const symbols = build("class", source);
      const alias = symbols.renameRequest(site(symbols, "class-entity", "O"))!;
      expect(alias.mode).toBe("class entity alias");
      expect(symbols.rename(alias, "Ord").source).toContain('class "Order" as Ord');
      expect(symbols.rename(alias, "Ord").source).toContain("Ord --> P");
      const label = symbols.renameRequest(site(symbols, "class-entity", "Order"))!;
      expect(label.mode).toBe("class entity");
      expect(symbols.rename(label, "Purchase").source).toContain('class "Purchase" as O');
      const pkg = symbols.renameRequest(site(symbols, "class-package", "D"))!;
      expect(pkg.mode).toBe("class package alias");
      expect(symbols.rename(pkg, "Domain").source).toContain('"Dom" as Domain');
    });

    it("validates entity and package names", () => {
      const symbols = build("class", source);
      const alias = symbols.renameRequest(site(symbols, "class-entity", "O"))!;
      expect(symbols.validateRename(alias, "bad name")).toMatch(/^Alias can only contain/);
      expect(symbols.validateRename(alias, "P")).toEqual(expect.any(String));
      const pkg = symbols.renameRequest(site(symbols, "class-package", "Dom"))!;
      expect(pkg.mode).toBe("class package");
      expect(symbols.validateRename(pkg, 'a"')).toBe("Package names cannot contain quotes or line breaks");
    });

    it("reports entities and packages that are gone", () => {
      const symbols = build("class", source);
      const entity = symbols.renameRequest(site(symbols, "class-entity", "O"))!;
      const pkg = symbols.renameRequest(site(symbols, "class-package", "D"))!;
      const stale = build("class", "@startuml\n@enduml");
      expect(stale.validateRename(entity, "X")).toBe("Class entity not found");
      expect(stale.rename(entity, "X")).toEqual({ error: "Class entity not found" });
      expect(stale.validateRename(pkg, "X")).toBe("Package not found");
      expect(stale.rename(pkg, "X")).toEqual({ error: "Class package not found" });
      expect(stale.renameRequest(entity.occurrence)).toBeUndefined();
      expect(stale.renameRequest(pkg.occurrence)).toBeUndefined();
    });
  });

  describe("Activity", () => {
    const source = '@startuml\npartition "Ops" {\n:Review;\n}\npartition "Audit" {\n:Check;\n}\n@enduml';

    it("renames an action, keeping its id", () => {
      const symbols = build("activity", source);
      const request = symbols.renameRequest(site(symbols, "activity-action", "Review"))!;
      expect(request.mode).toBe("activity action");
      const result = symbols.rename(request, " Inspect ");
      expect(result.source).toContain(":Inspect;");
      expect(result.nextKey).toBe("action-0");
      expect(symbols.validateRename(request, "a;b")).toBe("Action names cannot contain semicolons or line breaks");
    });

    it("renames a partition and finds it again by its new name", () => {
      const symbols = build("activity", source);
      const request = symbols.renameRequest(site(symbols, "activity-partition", "Ops"))!;
      expect(request.mode).toBe("activity partition");
      const result = symbols.rename(request, "Operations");
      expect(result.source).toContain('partition "Operations"');
      expect(result.nextKey).toBe("operations");
    });

    it("refuses a partition name another partition already has, or one with quotes", () => {
      const symbols = build("activity", source);
      const request = symbols.renameRequest(site(symbols, "activity-partition", "Ops"))!;
      expect(symbols.validateRename(request, "audit")).toEqual(expect.any(String));
      expect(symbols.validateRename(request, 'a"b')).toBe("Partition names cannot contain quotes or line breaks");
      expect(symbols.validateRename(request, "Billing")).toBeUndefined();
    });

    it("reports actions and partitions that are gone", () => {
      const symbols = build("activity", source);
      const action = symbols.renameRequest(site(symbols, "activity-action", "Review"))!;
      const partition = symbols.renameRequest(site(symbols, "activity-partition", "Ops"))!;
      const stale = build("activity", "@startuml\n@enduml");
      expect(stale.rename(action, "X")).toEqual({ error: "Activity action not found" });
      expect(stale.rename(partition, "X")).toEqual({ error: "Activity partition not found" });
      expect(stale.validateRename(partition, "X")).toBe("Activity partition not found");
    });
  });

  describe("WBS", () => {
    const source = "@startwbs\n*(root) Root\n**(a) One\n** Two\n@endwbs";

    it("renames a node alias or a node name", () => {
      const symbols = build("wbs", source);
      const alias = symbols.renameRequest(site(symbols, "wbs-node", "a"))!;
      expect(alias.mode).toBe("WBS node alias");
      expect(symbols.rename(alias, "first").source).toContain("**(first) One");
      const name = symbols.renameRequest(site(symbols, "wbs-node", "Two"))!;
      expect(name.mode).toBe("WBS node");
      const result = symbols.rename(name, "Second");
      expect(result.source).toContain("** Second");
      expect(result.nextKey).toBe("wbs-2");
    });

    it("validates aliases and names", () => {
      const symbols = build("wbs", source);
      const alias = symbols.renameRequest(site(symbols, "wbs-node", "a"))!;
      expect(symbols.validateRename(alias, "1x")).toMatch(/^WBS alias must start with a letter/);
      expect(symbols.validateRename(alias, "root")).toEqual(expect.any(String));
      expect(symbols.validateRename(alias, "ok")).toBeUndefined();
      const name = symbols.renameRequest(site(symbols, "wbs-node", "Two"))!;
      expect(symbols.validateRename(name, "a\nb")).toBe("WBS node names cannot contain line breaks");
    });

    it("refuses a rename that changes nothing, and reports a node that is gone", () => {
      const symbols = build("wbs", source);
      const name = symbols.renameRequest(site(symbols, "wbs-node", "Two"))!;
      expect(symbols.rename(name, "Two")).toEqual({ error: "Rename made no changes" });
      const stale = build("wbs", "@startwbs\n* Root\n@endwbs");
      expect(stale.validateRename(name, "X")).toBe("WBS node not found");
      expect(stale.rename(name, "X")).toEqual({ error: "WBS node not found" });
      expect(stale.renameRequest(name.occurrence)).toBeUndefined();
    });
  });

  describe("State", () => {
    const source = '@startuml\nstate "Long" as Idle\nstate Working\n[*] --> Idle\nIdle --> Working\n@enduml';

    it("renames a label without touching the name", () => {
      const symbols = build("state", source);
      const request = symbols.renameRequest(site(symbols, "state", "Long"))!;
      expect(request.mode).toBe("State label");
      expect(symbols.renameOccurrences(request).map((item) => item.value)).toEqual(["Long"]);
      const result = symbols.rename(request, "Short");
      expect(result.source).toContain('state "Short" as Idle');
      expect(result.nextKey).toBe("Idle");
      expect(symbols.validateRename(request, 'a"b')).toBe("State labels cannot contain quotes or line breaks");
    });

    it("validates a state name", () => {
      const symbols = build("state", source);
      const request = symbols.renameRequest(site(symbols, "state", "Working"))!;
      expect(request.mode).toBe("State");
      expect(symbols.validateRename(request, "Idle")).toEqual(expect.any(String));
      expect(symbols.validateRename(request, "1bad")).toBe(
        "State names start with a letter or underscore and contain only letters, digits and underscores",
      );
      expect(symbols.validateRename(request, "Busy")).toBeUndefined();
    });

    it("reports a rename that changes nothing, and a state that is gone", () => {
      const symbols = build("state", source);
      const request = symbols.renameRequest(site(symbols, "state", "Working"))!;
      expect(symbols.rename(request, "Working")).toEqual({ error: "Rename made no changes" });
      const stale = build("state", "@startuml\nstate Other\n@enduml");
      expect(stale.validateRename(request, "X")).toBe("State not found");
      expect(stale.rename(request, "X")).toEqual({ error: "State not found" });
    });

    it("offers no rename for the start marker", () => {
      const symbols = build("state", source);
      const marker = symbols.occurrences.find((item) => item.kind === "state" && item.value === "[*]");
      if (marker) expect(symbols.renameRequest(marker)).toBeUndefined();
    });
  });
});
