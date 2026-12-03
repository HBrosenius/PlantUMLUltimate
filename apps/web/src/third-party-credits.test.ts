// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// The generator is plain JavaScript so it also runs as a script; it has no type declarations.
// @ts-expect-error -- untyped .mjs module
import { buildNotices, NOTICES_PATH, PUBLIC_NOTICES_PATH } from "../../../scripts/third-party-notices.mjs";
import credits from "./third-party-credits.json";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("third-party notices", () => {
  it("are up to date with the credits, the theme headers and the licence files", () => {
    const expected = (buildNotices as (root: string) => string)(root);
    for (const path of [NOTICES_PATH as string, PUBLIC_NOTICES_PATH as string])
      expect(readFileSync(join(root, path), "utf8"), `${path}: run node scripts/third-party-notices.mjs`).toBe(
        expected,
      );
  });

  it("credit every bundled source with a licence and a link", () => {
    for (const credit of credits.credits) {
      expect(credit.name).not.toBe("");
      expect(credit.licence).not.toBe("");
      expect(credit.url).toMatch(/^https:\/\//);
    }
    expect(credits.credits.map((credit) => credit.id)).toEqual(
      expect.arrayContaining([
        "plantuml-core",
        "c4-plantuml",
        "tupadr3-icon-font-sprites",
        "font-awesome-5-free",
        "material-design-icons",
        "devicons",
        "devicon",
        "kubernetes-sprites",
        "bootstrap-icons",
        "plantuml-themes",
      ]),
    );
    const bootstrap = credits.credits.find((credit) => credit.id === "bootstrap-icons");
    expect(bootstrap?.licence).toBe("MIT");
    expect(bootstrap?.copyright).toContain("The Bootstrap Authors");
    const fontAwesome = credits.credits.find((credit) => credit.id === "font-awesome-5-free");
    expect(fontAwesome?.licence).toContain("CC BY 4.0");
    expect(fontAwesome?.use).toContain("converted to PlantUML sprites by tupadr3");
    for (const id of ["devicons", "devicon"]) {
      const credit = credits.credits.find((item) => item.id === id);
      expect(credit?.licence, id).toContain("MIT");
      expect(credit?.use, id).toContain("converted to PlantUML sprites by tupadr3");
    }
  });

  it("list every bundled theme with its declared licence", () => {
    const notices = (buildNotices as (root: string) => string)(root);
    // The GPL theme is not bundled, so it has no row.
    expect(notices).not.toContain("sunlust");
    expect(notices).toMatch(/\| amiga \| Matthew Leather \| Not stated \(part of the PlantUML project\) \|/);
  });
});
