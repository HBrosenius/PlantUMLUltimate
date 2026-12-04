import { describe, expect, it } from "vitest";
import { c4IncludeEffect, hasUnknownInclude } from "./c4-includes";
import { c4Diagnostics, c4QuickFixes } from "./c4-language";
import { c4StatementIssues } from "./diagram-c4-issues";
import { includeEditorDiagnostics, missingBangInclude } from "./render/include-editor";
import { expandIncludes, prepareIncludes } from "./render/includes";

const doc = (text: string) => {
  const lines = text.split("\n");
  const starts = lines.map((_, index) => lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0));
  return {
    lines: lines.length,
    line: (number: number) => ({
      from: starts[number - 1]!,
      to: starts[number - 1]! + lines[number - 1]!.length,
      text: lines[number - 1]!,
    }),
  };
};

describe("C4 macros next to icon includes", () => {
  const iconsOnly = [
    "@startuml",
    "!include <tupadr3/common>",
    "!include <tupadr3/font-awesome-5/user>",
    "",
    'Person(customer, "Customer", "Buys products online")',
    "@enduml",
  ].join("\n");

  it("still says the C4 include is missing, with the fix", () => {
    expect(c4Diagnostics(iconsOnly).map((item) => item.message)).toEqual([
      expect.stringContaining("doesn't include the C4 library. Add !include <C4/C4_Context>"),
    ]);
    expect(c4QuickFixes(iconsOnly)[0]).toMatchObject({ replacement: "\n!include <C4/C4_Context>" });
  });

  it("knows what each include brings", () => {
    expect(c4IncludeEffect("!include <C4/C4_Container>")).toEqual({ kind: "c4" });
    expect(c4IncludeEffect("  ! include <tupadr3/common>")).toEqual({ kind: "icons", declares: ["entity"] });
    expect(c4IncludeEffect("!include <tupadr3/material/account_circle>")).toEqual({
      kind: "icons",
      declares: ["material_account_circle"],
    });
    expect(c4IncludeEffect("!include <awslib/AWSCommon>")).toEqual({ kind: "blocked" });
    expect(c4IncludeEffect("!include https://example.test/x.puml")).toEqual({ kind: "blocked" });
    expect(c4IncludeEffect("!include shared/macros.puml")).toEqual({ kind: "unknown" });
    expect(c4IncludeEffect('Person(a, "A")')).toBeUndefined();
  });

  it("stays quiet when an include of unknown content could define the macros", () => {
    expect(hasUnknownInclude(iconsOnly)).toBe(false);
    const withFile = iconsOnly.replace("@startuml", "@startuml\n!include shared/c4.puml");
    expect(hasUnknownInclude(withFile)).toBe(true);
    expect(c4Diagnostics(withFile)).toEqual([]);
  });

  it("accepts the icon macros and still flags unknown ones", () => {
    const source = [
      "@startuml",
      "!include <C4/C4_Container>",
      "!include <tupadr3/common>",
      "!include <tupadr3/font-awesome-5/user>",
      'FA5_USER(u, "User")',
      'FA5_DATABASE(d, "Data")',
      "@enduml",
    ].join("\n");
    expect(c4StatementIssues(source).map((issue) => issue.message)).toEqual([
      expect.stringContaining("Unknown macro FA5_DATABASE"),
    ]);
  });
});

describe("an include without its !", () => {
  it("is marked with a fix that adds the !", () => {
    const text = '@startuml\n  include <tupadr3/common>\nPerson(a, "A")\n@enduml';
    const [hint] = includeEditorDiagnostics(doc(text), undefined, undefined);
    expect(hint).toMatchObject({
      severity: "warning",
      from: 10,
      message: expect.stringContaining("Did you mean !include?"),
    });
    let inserted: unknown;
    hint!.actions![0]!.apply({ dispatch: (spec: unknown) => (inserted = spec) } as never, hint!.from, hint!.to);
    expect(inserted).toEqual({ changes: { from: 12, insert: "!" } });
  });

  it("only counts lines that look like an include", () => {
    expect(missingBangInclude('include "shared.puml"')).toBe("include");
    expect(missingBangInclude("include_once <C4/C4>")).toBe("include_once");
    expect(missingBangInclude("include common/macros.iuml")).toBe("include");
    expect(missingBangInclude("!include <C4/C4>")).toBeUndefined();
    expect(missingBangInclude("include the payment step")).toBeUndefined();
    expect(missingBangInclude('class include <<entity>> "x"')).toBeUndefined();
  });
});

describe("a Bootstrap icon that is too detailed to draw", () => {
  it("is marked on the include line as a warning, not an error", async () => {
    const source = '@startuml\n!include <bootstrap/bootstrap>\nrectangle "<$bi-gear>" as g\n@enduml';
    await prepareIncludes(source, undefined);
    const expanded = expandIncludes(source, undefined);
    const state = { documentId: "test", includes: expanded.includes, diagnostics: expanded.diagnostics };
    const [mark] = includeEditorDiagnostics(doc(source), state, undefined);
    expect(mark).toMatchObject({
      severity: "warning",
      from: 10,
      message: expect.stringContaining("bi-gear is too detailed"),
    });
  });
});

describe("a misspelt library name", () => {
  const blockedMessage = async (line: string) => {
    const source = `@startuml\n${line}\n@enduml`;
    await prepareIncludes(source, undefined);
    return expandIncludes(source, undefined).diagnostics[0]?.message;
  };

  it("suggests the bundled spelling", async () => {
    expect(await blockedMessage("!include <tupard3/common>")).toContain("Did you mean <tupadr3/common>?");
    expect(await blockedMessage("!include <tupadr/font-awesome-5/user>")).toContain(
      "Did you mean <tupadr3/font-awesome-5/user>?",
    );
    expect(await blockedMessage("!include <tupadr3/font-awesome5/user>")).toContain(
      "Did you mean <tupadr3/font-awesome-5/user>?",
    );
  });

  it("knows the Bootstrap Icons include", async () => {
    expect(await blockedMessage("!include <boostrap/bootstrap>")).toContain("Did you mean <bootstrap/bootstrap>?");
    expect(await blockedMessage("!include <bootstrap/bootsrap>")).toContain("Did you mean <bootstrap/bootstrap>?");
    expect(await blockedMessage("!include <Bootstrap/Bootsrap>")).toContain("Did you mean <bootstrap/bootstrap>?");
    expect(await blockedMessage("!include <bootstrap/gear>")).not.toContain("Did you mean");
  });

  it("keeps the plain message when nothing is close", async () => {
    const message = await blockedMessage("!include <awslib/AWSCommon>");
    expect(message).toContain("isn't bundled");
    expect(message).not.toContain("Did you mean");
    expect(await blockedMessage("!include <tupadr3/weather/sun>")).not.toContain("Did you mean");
  });
});
