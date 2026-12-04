import { describe, expect, it } from "vitest";
import { expandIncludes, prepareIncludes } from "./includes";
import {
  BOOTSTRAP_CREDIT,
  bootstrapLoadKey,
  isBootstrapTarget,
  loadBootstrap,
  loadBootstrapDrawable,
  loadBootstrapEntry,
  loadBootstrapIndex,
  resolveBootstrap,
} from "./bootstrap-library";
import { bootstrapSpriteBlock } from "./bootstrap-icons";

async function expand(source: string, documents?: { name: string; source: string }[]) {
  const context = documents ? { documents } : undefined;
  await prepareIncludes(source, context);
  return expandIncludes(source, context);
}

const wrap = (body: string) => `@startuml\n${body}\n@enduml`;

describe("bootstrap target parsing", () => {
  it("accepts the stdlib include and its versioned link, in any case, with or without .puml", () => {
    for (const target of [
      "bootstrap/bootstrap",
      "Bootstrap/Bootstrap",
      "bootstrap1.13.1/bootstrap",
      " bootstrap/bootstrap.puml ",
    ])
      expect(isBootstrapTarget(target), target).toBe(true);
  });

  it("rejects everything else", () => {
    for (const target of [
      "bootstrap",
      "bootstrap/",
      "bootstrap/gear",
      "bootstrap/bi-gear",
      "bootstrap/bootstrap/extra",
      "bootstrap1.12.1/bootstrap",
      "bootstrap/../bootstrap",
      "tupadr3/bootstrap/gear",
      "constructor/bootstrap",
    ])
      expect(isBootstrapTarget(target), target).toBe(false);
  });
});

describe("bootstrap includes", () => {
  it("expands to the sprite blocks of the icons the diagram uses, and only those", async () => {
    const result = await expand(
      wrap(
        '!include <bootstrap/bootstrap>\nrectangle "<$bi-house,scale=2>\\nSettings" as s\nusecase u as "<$bi-person-fill>"',
      ),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.text.match(/^sprite /gm)).toHaveLength(2);
    expect(result.text).toContain('sprite bi-house <svg width="16" height="16">');
    expect(result.text).toContain('sprite bi-person-fill <svg width="16" height="16">');
    expect(result.text).not.toContain("sprite bi-alarm ");
    expect(result.text.match(/@startuml/g)).toHaveLength(1);
    expect(result.text.match(/@enduml/g)).toHaveLength(1);
    expect(result.text.length).toBeLessThan(5000);
    expect(result.includes.map((item) => [item.label, item.status])).toEqual([["<bootstrap/bootstrap>", "loaded"]]);
  });

  it("yields the same blocks as the packed entries", async () => {
    const entry = (await loadBootstrapEntry("alarm"))!;
    const result = await expand(wrap('!include <bootstrap/bootstrap>\nrectangle "<$bi-alarm>" as g'));
    expect(result.text).toContain(bootstrapSpriteBlock("alarm", entry));
  });

  it("takes the versioned path, names in any case, and includes once", async () => {
    const result = await expand(
      wrap('!include <Bootstrap1.13.1/Bootstrap>\n!include_once <bootstrap/bootstrap>\nrectangle "<$BI-House>" as g'),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.text).toContain("sprite bi-house <svg");
  });

  it("brings no sprites when the diagram names none, and ignores names that are not icons", async () => {
    const result = await expand(wrap('!include <bootstrap/bootstrap>\nrectangle "<$bi-no-such-icon>" as g'));
    expect(result.diagnostics).toEqual([]);
    expect(result.text).not.toContain("sprite bi-");
  });

  it("also loads icons used by another diagram of the document", async () => {
    const result = await expand(wrap("!include <bootstrap/bootstrap>\n!include other"), [
      { name: "other", source: 'rectangle "<$bi-alarm>" as a' },
    ]);
    expect(result.text).toContain("sprite bi-alarm <svg");
  });

  it("reads in more icons when the diagram names more", async () => {
    const small = wrap('!include <bootstrap/bootstrap>\nrectangle "<$bi-house>" as g');
    await prepareIncludes(small, undefined);
    const bigger = wrap('!include <bootstrap/bootstrap>\nrectangle "<$bi-house><$bi-zoom-in>" as g');
    expect(expandIncludes(bigger, undefined).pending).toHaveLength(1);
    const result = await expand(bigger);
    expect(result.text).toContain("sprite bi-zoom-in <svg");
    expect(result.text).toContain("sprite bi-house <svg");
  });

  it("still blocks other bootstrap paths and the other vendor sets", async () => {
    for (const target of [
      "bootstrap/gear",
      "bootstrap/bootstrap/extra",
      "bootstrap1.12.1/bootstrap",
      "awslib/AWSCommon",
      "azure/AzureCommon",
      "office/Concepts/user",
    ]) {
      const result = await expand(wrap(`!include <${target}>\nA -> B`));
      expect(result.diagnostics[0], target).toMatchObject({ kind: "blocked", mainLine: 2 });
      expect(result.diagnostics[0]?.message).toContain("isn't bundled with PlantUML Ultimate");
      expect(result.text).toContain("' remote resource directive blocked by PlantUML Ultimate");
      expect(result.text).not.toContain("sprite bi-");
    }
  });

  it("does not turn a URL or a plain path into the bundled file", async () => {
    const url = "https://raw.githubusercontent.com/plantuml/plantuml-stdlib/main/stdlib/bootstrap1.13.1/bootstrap.puml";
    expect((await expand(wrap(`!include ${url}`))).diagnostics[0]).toMatchObject({ kind: "blocked" });
    const relative = await expand(wrap("!include bootstrap/bootstrap.puml"));
    expect(relative.diagnostics).toHaveLength(1);
    expect(relative.text).not.toContain("sprite bi-");
  });

  it("mixes with C4 and tupadr3 includes", async () => {
    const result = await expand(
      wrap(
        '!include <C4/C4_Container>\n!include <tupadr3/common>\n!include <tupadr3/font-awesome-5/user>\n!include <bootstrap/bootstrap>\nPerson(p, "P")\nrectangle "<$bi-house>" as g',
      ),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.text).toContain("sprite $user [48x48/16] {");
    expect(result.text).toContain("sprite bi-house <svg");
  });
});

describe("bootstrap library", () => {
  it("lists the icons from its index and reads single entries", async () => {
    const index = await loadBootstrapIndex();
    expect(Object.keys(index).length).toBeGreaterThan(2000);
    expect(index["gear"]).toBe("gh");
    expect(await loadBootstrapEntry("gear")).toBeTruthy();
    expect(await loadBootstrapEntry("no-such-icon")).toBeUndefined();
    expect(await loadBootstrapEntry("constructor")).toBeUndefined();
    expect(BOOTSTRAP_CREDIT).toBe("Bootstrap Icons, MIT");
  });

  it("answers from loaded buckets only, and keys loads by the icons used", async () => {
    await loadBootstrapIndex();
    const texts = ["<$bi-alarm> <$bi-0-circle> <$bi-nope>"];
    expect(bootstrapLoadKey(texts)).toBe("library:bootstrap/bootstrap#0-circle,alarm");
    await loadBootstrap(texts);
    const resolved = resolveBootstrap(texts);
    expect(resolved?.text).toContain("sprite bi-0-circle ");
    expect(resolved?.text).toContain("sprite bi-alarm ");
    expect(resolved?.simplified).toEqual([]);
    expect(resolveBootstrap([])).toEqual({ text: "@startuml\n\n@enduml\n", simplified: [] });
  });

  it("lists for the picker and completion only the icons the expansion draws in full", async () => {
    const names = await loadBootstrapDrawable();
    expect(names).toHaveLength(1789);
    expect(names).toContain("house");
    expect(names).not.toContain("gear");
    expect(names).not.toContain("puzzle");
    const all = Object.keys(await loadBootstrapIndex());
    expect(all.length - names.length).toBe(289);
    // The same rule decides the expansion: every listed icon is expanded as itself, every other one as the placeholder.
    const hidden = all.filter((name) => !names.includes(name));
    const texts = [names.slice(0, 50), hidden.slice(0, 50)].map((list) =>
      list.map((name) => `<$bi-${name}>`).join(" "),
    );
    await loadBootstrap(texts);
    expect(resolveBootstrap([texts[0]!])?.simplified).toEqual([]);
    expect(resolveBootstrap([texts[1]!])?.simplified).toHaveLength(50);
  });

  it("draws an icon whose path is too long for the engine as a hollow square and names it", async () => {
    const texts = ["<$bi-gear> <$bi-puzzle> <$bi-alarm>"];
    await loadBootstrap(texts);
    const resolved = resolveBootstrap(texts)!;
    expect(resolved.simplified).toEqual(["bi-gear", "bi-puzzle"]);
    expect(resolved.text).toContain("sprite bi-gear <svg");
    expect(resolved.text.length).toBeLessThan(1500);
    expect(resolved.text).toContain('<path d="M1 1h14v14H1z"/>');
    expect(resolved.text).toContain('<path d="M2 2v12h12V2z"/>');
  });

  it("marks the include with a warning that names the simplified icons, and still loads it", async () => {
    const result = await expand(
      wrap('!include <bootstrap/bootstrap>\nrectangle "<$bi-gear><$bi-puzzle><$bi-alarm>" as g'),
    );
    expect(result.diagnostics).toEqual([
      {
        kind: "simplified",
        mainLine: 2,
        target: "<bootstrap/bootstrap>",
        message: expect.stringContaining("bi-gear, bi-puzzle are too detailed for the in-browser renderer"),
      },
    ]);
    expect(result.includes[0]).toMatchObject({ status: "loaded", label: "<bootstrap/bootstrap>" });
    expect(result.text).toContain("sprite bi-alarm <svg");
  });
});
