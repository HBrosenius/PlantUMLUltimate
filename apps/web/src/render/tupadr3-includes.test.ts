import { describe, expect, it } from "vitest";
import { expandIncludes, prepareIncludes } from "./includes";
import { TUPADR3_SETS } from "./tupadr3-icons";
import {
  TUPADR3_SET_CREDITS,
  loadTupadr3Index,
  tupadr3Credit,
  tupadr3SetNames,
  tupadr3Target,
} from "./tupadr3-library";
import commonText from "./stdlib/tupadr3/common.puml?raw";

async function expand(source: string) {
  await prepareIncludes(source, undefined);
  return expandIncludes(source, undefined);
}

const wrap = (body: string) => `@startuml\n${body}\n@enduml`;

describe("tupadr3 target parsing", () => {
  it("accepts only common and the two bundled sets", () => {
    expect(tupadr3Target("tupadr3/common")).toEqual({ kind: "common" });
    expect(tupadr3Target("TUPADR3/Font-Awesome-5/User")).toEqual({ kind: "icon", set: "font-awesome-5", name: "user" });
    expect(tupadr3Target("tupadr3/material/3d_rotation.puml")).toEqual({
      kind: "icon",
      set: "material",
      name: "3d_rotation",
    });
    for (const other of [
      "tupadr3/font-awesome-6/user",
      "tupadr3/govicons/x",
      "tupadr3",
      "tupadr3/",
      "tupadr3/font-awesome-5",
      "tupadr3/font-awesome-5/a/b",
      "tupadr3/font-awesome-5/../common",
      "tupadr3/material/",
      "C4/C4_Container",
    ])
      expect(tupadr3Target(other), other).toBeUndefined();
  });

  it("keeps the set credits in step with the icon module", () => {
    expect(tupadr3SetNames).toEqual(Object.keys(TUPADR3_SETS));
    for (const set of tupadr3SetNames) expect(TUPADR3_SET_CREDITS[set]!.prefix).toBe(TUPADR3_SETS[set]!.prefix);
    expect(tupadr3Credit("font-awesome-5")).toBe("Font Awesome 5 Free, CC BY 4.0");
    expect(tupadr3Credit("material")).toBe("Material Design Icons, Apache 2.0");
    expect(tupadr3Credit("devicons")).toBe("Devicons, MIT");
    expect(tupadr3Credit("devicons2")).toBe("Devicon, MIT");
  });
});

describe("tupadr3 includes", () => {
  it("expands common and an icon into their bodies, without the @startuml wrapper", async () => {
    const result = await expand(
      wrap('!include <tupadr3/common>\n!include <tupadr3/font-awesome-5/user>\nFA5_USER(u, "User")'),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.text).toContain("!define ENTITY(e_type,e_color,e_sprite,e_alias,e_stereo)");
    expect(result.text).toContain("sprite $user [48x48/16] {");
    expect(result.text).toContain(
      "!define FA5_USER(_alias, _label) ENTITY(rectangle,black,user,_label, _alias,FA5 USER)",
    );
    expect(result.text).toContain('FA5_USER(u, "User")');
    expect(result.text.match(/@startuml/g)).toHaveLength(1);
    expect(result.text.match(/@enduml/g)).toHaveLength(1);
    expect(result.includes.map((item) => [item.label, item.status])).toEqual([
      ["<tupadr3/common>", "loaded"],
      ["<tupadr3/font-awesome-5/user>", "loaded"],
    ]);
  });

  it("includes common once even when it is included again", async () => {
    const result = await expand(
      wrap("!include <tupadr3/common>\n!include <tupadr3/material/home>\n!include <TUPADR3/common>"),
    );
    const bodyLine = commonText.split("\n").find((line) => line.startsWith("!define ENTITY("))!;
    expect(result.text.split("\n").filter((line) => line === bodyLine)).toHaveLength(1);
    expect(result.text).toContain("already included");
    expect(result.text).toContain("sprite $home [48x48/16] {");
  });

  it("blocks unknown icons, unbundled sets and other paths with the existing diagnostic", async () => {
    for (const target of [
      "tupadr3/font-awesome-5/definitely_not_an_icon",
      "tupadr3/font-awesome-6/user",
      "tupadr3/weather/sun",
      "tupadr3/font-awesome-5/user/extra",
      "tupadr3/common/extra",
    ]) {
      const result = await expand(wrap(`!include <${target}>\nA -> B`));
      expect(result.diagnostics[0], target).toMatchObject({ kind: "blocked", mainLine: 2 });
      expect(result.diagnostics[0]?.message).toContain("isn't bundled with PlantUML Ultimate");
      expect(result.text).toContain("' remote resource directive blocked by PlantUML Ultimate");
      expect(result.text).not.toContain("sprite $");
    }
  });

  it("still blocks URLs and plain paths that look like the library", async () => {
    const url = "https://raw.githubusercontent.com/tupadr3/plantuml-icon-font-sprites/main/common.puml";
    expect((await expand(wrap(`!include ${url}`))).diagnostics[0]).toMatchObject({ kind: "blocked" });
    const relative = await expand(wrap("!include tupadr3/common.puml"));
    expect(relative.diagnostics).toHaveLength(1);
    expect(relative.text).not.toContain("!define ENTITY");
  });

  it("mixes with C4 includes", async () => {
    const result = await expand(
      wrap(
        '!include <C4/C4_Container>\n!include <tupadr3/common>\n!include <tupadr3/font-awesome-5/user>\nPerson(p, "P")\nFA5_USER(u, "U")',
      ),
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.text).toContain("sprite $user [48x48/16] {");
    expect(result.includes.some((item) => item.label.startsWith("<C4/"))).toBe(true);
  });

  it("lists the icons of a set from its index", async () => {
    const index = await loadTupadr3Index("font-awesome-5");
    expect(index.user).toBeTruthy();
    expect(Object.keys(await loadTupadr3Index("not-a-set"))).toEqual([]);
  });
});

describe("tupadr3 targets", () => {
  it("do not treat inherited object keys as bundled sets", async () => {
    const { tupadr3Target } = await import("./tupadr3-library");
    expect(tupadr3Target("tupadr3/constructor/user")).toBeUndefined();
    expect(tupadr3Target("tupadr3/toString/user")).toBeUndefined();
  });
});
