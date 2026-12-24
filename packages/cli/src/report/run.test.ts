import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFixtureRepo, type FixtureRepo } from "../fixture-repo";
import type { Renderer, RenderRequest } from "../render/browser";
import { runReport } from "./run";

vi.setConfig({ testTimeout: 30_000 });

let repo: FixtureRepo;
beforeAll(() => {
  repo = createFixtureRepo();
});
afterAll(() => repo.dispose());

function fakeRenderer(calls: RenderRequest[] = []): Renderer {
  return {
    async render(request) {
      calls.push(request);
      if (request.source.includes("class Order {")) {
        return { ok: false, reason: "syntax", error: "Syntax Error? line 2", notes: [] };
      }
      if (request.source.includes("logout()")) {
        return {
          ok: true,
          svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>n</text></svg>',
          notes: ["Include note"],
        };
      }
      return {
        ok: true,
        svg: `<svg xmlns="http://www.w3.org/2000/svg"><text>${request.source.length}</text></svg>`,
        notes: [],
      };
    },
    async sanitize(svg) {
      return svg;
    },
    blockedRequests: () => [],
    allRequests: () => [],
    async close() {},
  };
}

describe("runReport", () => {
  it("renders before and after for each changed diagram, and only the existing side of added and deleted files", async () => {
    const calls: RenderRequest[] = [];
    const result = await runReport({ root: repo.root, base: "base", ignore: true, renderer: fakeRenderer(calls) });
    const sections = result.html.split('<section class="file" id="file-').slice(1);
    expect(sections).toHaveLength(result.review.files.length);
    const sectionOf = (path: string) => sections.find((section) => section.includes(`<code>${path}</code>`))!;

    const added = sectionOf("docs/bad-class.puml");
    expect(added).toContain("No before version");
    expect(added).toContain("The renderer reports an error: Syntax Error? line 2");
    expect(added).not.toContain("<svg");

    const deleted = sectionOf("docs/removed.puml");
    expect(deleted).toContain("No after version");
    expect(deleted.match(/<svg\b/g)).toHaveLength(1);

    const modified = sectionOf("docs/sequence.puml");
    expect(modified.match(/<svg\b/g)).toHaveLength(2);
    expect(modified).toContain("Add message");

    const renamed = sectionOf("docs/guides/new-name.puml");
    expect(renamed).toContain("<code>docs/old-name.puml</code>");
    expect(renamed.match(/<svg\b/g)).toHaveLength(2);

    expect(result.notRendered).toBe(1);
    expect(result.rendered).toBeGreaterThan(10);
    // Findings of the check run appear with their file.
    expect(sectionOf("docs/bad-class.puml")).toContain("Order is missing }");
    expect(sectionOf("docs/sequence.puml")).toContain("Include note");
    // The renderer was asked with the diagram kind the review detected.
    expect(calls.some((call) => call.kind === "gantt")).toBe(true);
  });

  it("links each changed diagram that still exists to the app, and adds nothing without the option", async () => {
    const plain = await runReport({ root: repo.root, base: "base", ignore: true, renderer: fakeRenderer() });
    expect(plain.html).not.toContain("Open in PlantUML Ultimate");
    const linked = await runReport({
      root: repo.root,
      base: "base",
      ignore: true,
      renderer: fakeRenderer(),
      openInApp: { appUrl: "https://app.example.com/", provider: "github", repo: "octo/diagrams", ref: "feature/x" },
    });
    const alive = linked.review.files.filter((file) => file.status !== "deleted").length;
    expect(linked.html.split('class="open-link"')).toHaveLength(alive + 1);
    expect(linked.html).toContain(
      "https://app.example.com/#open=github&amp;repo=octo%2Fdiagrams&amp;ref=feature%2Fx&amp;path=docs%2Fplan.puml",
    );
    expect(linked.html).toContain('rel="noopener noreferrer"');
  });

  it("asks for card titles only unless board details are wanted", async () => {
    const plain: RenderRequest[] = [];
    await runReport({ root: repo.root, base: "base", ignore: true, renderer: fakeRenderer(plain) });
    expect(plain.length).toBeGreaterThan(0);
    expect(plain.every((call) => call.boardDetails === false)).toBe(true);
    const full: RenderRequest[] = [];
    await runReport({
      root: repo.root,
      base: "base",
      ignore: true,
      boardDetails: true,
      renderer: fakeRenderer(full),
    });
    expect(full.length).toBe(plain.length);
    expect(full.every((call) => call.boardDetails === true)).toBe(true);
  });

  it("does not render the same text twice", async () => {
    const calls: RenderRequest[] = [];
    await runReport({ root: repo.root, base: "base", ignore: true, renderer: fakeRenderer(calls) });
    const texts = calls.map((call) => `${call.kind}\0${call.source}`);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("gives byte-identical output on a second run", async () => {
    const first = await runReport({ root: repo.root, base: "base", ignore: true, renderer: fakeRenderer() });
    const second = await runReport({ root: repo.root, base: "base", ignore: true, renderer: fakeRenderer() });
    expect(second.html).toBe(first.html);
  });

  it("uses the same revision checks as review", async () => {
    await expect(
      runReport({ root: repo.root, base: "no-such-ref", ignore: true, renderer: fakeRenderer() }),
    ).rejects.toThrow(/unknown revision/);
  });

  it("reports a head ref by name", async () => {
    const result = await runReport({
      root: repo.root,
      base: "base",
      head: "HEAD",
      ignore: true,
      renderer: fakeRenderer(),
    });
    expect(result.html).toContain("head <code>HEAD</code>");
  });
});
