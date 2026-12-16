import { describe, expect, it } from "vitest";
import { createReviewMarkdown, escapeMarkdown } from "./review-markdown";

const WJ = "⁠";

describe("escapeMarkdown mentions and references", () => {
  it("neutralises @user and @org/team so they read the same but do not notify", () => {
    expect(escapeMarkdown("@octocat")).toBe(`@${WJ}octocat`);
    expect(escapeMarkdown('participant "@org/security-team"')).toBe(`participant "@${WJ}org/security\\-team"`);
    expect(escapeMarkdown("ask (@alice) and @bob.")).toBe(`ask \\(@${WJ}alice\\) and @${WJ}bob\\.`);
    expect(escapeMarkdown("a_@team")).toContain(`@${WJ}team`);
    // No `@` followed directly by a name remains for either host to match.
    expect(escapeMarkdown("@a @b/c x@@y")).not.toMatch(/@[A-Za-z0-9]/u);
    expect(escapeMarkdown("@a @b/c").replaceAll(WJ, "")).toBe("@a @b/c");
  });

  it("keeps an email address in a label unchanged and readable", () => {
    expect(escapeMarkdown("mail me@example.com now")).toBe("mail me@example\\.com now");
    expect(escapeMarkdown("first.last+tag@corp.example")).not.toContain(WJ);
  });

  it("leaves an @ that is not followed by a name alone", () => {
    expect(escapeMarkdown("look @ this")).toBe("look @ this");
    expect(escapeMarkdown("end@")).toBe("end@");
  });

  it("neutralises GitLab milestone and snippet references", () => {
    expect(escapeMarkdown("%milestone")).toBe(`%${WJ}milestone`);
    expect(escapeMarkdown('%"Release 1.0"')).toBe(`%${WJ}"Release 1\\.0"`);
    expect(escapeMarkdown("%12")).toBe(`%${WJ}12`);
    expect(escapeMarkdown("$123")).toBe(`$${WJ}123`);
    expect(escapeMarkdown("100% done, cost $ 5")).toBe("100% done, cost $ 5");
  });

  it("still escapes Markdown and HTML as before", () => {
    expect(escapeMarkdown("<b>*a*</b> & #1 !2\nx")).toBe("&lt;b&gt;\\*a\\*&lt;/b&gt; &amp; \\#1 \\!2 x");
  });
});

describe("createReviewMarkdown", () => {
  it("does not let a group title mention a team", () => {
    const markdown = createReviewMarkdown("a.puml", "@startuml\n@enduml\n", "@startuml\nparticipant X\n@enduml\n", [
      { title: "Add participant @org/security-team", detail: "cc @alice", confidence: "confirmed" } as never,
    ]);
    const lines = markdown.split("\n").filter((line) => line.startsWith("- **"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toMatch(/@[A-Za-z0-9]/u);
  });
});
