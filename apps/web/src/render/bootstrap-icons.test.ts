import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BOOTSTRAP_BUCKETS,
  BOOTSTRAP_MAX_PATH_CHARS,
  bootstrapBucket,
  bootstrapIncludeText,
  bootstrapPlaceholderBlock,
  bootstrapSpriteBlock,
  bootstrapSpriteNames,
  bootstrapSvg,
  bootstrapTooDetailed,
  type BootstrapEntry,
} from "./bootstrap-icons";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "stdlib", "bootstrap");
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");
const readJson = <T>(...parts: string[]) => JSON.parse(read(...parts)) as T;

interface Manifest {
  stdlib: string;
  stdlibCommit: string;
  version: string;
  upstream: string;
  licenceSummary: string;
  date: string;
  bucketRule: string[];
  icons: number;
  maxPathChars: number;
  tooDetailed: number;
  buckets: Record<string, number>;
}
const manifest = readJson<Manifest>("manifest.json");
const index = readJson<Record<string, string>>("index.json");
const bucketId = (file: string) => file.slice("bucket-".length, -".json".length);
const bucketFiles = readdirSync(root).filter((file) => file.startsWith("bucket-"));

describe("the bundled Bootstrap Icons data", () => {
  it("records the source, version and licence, matching the manifest", () => {
    const readme = read("README.md");
    expect(readme).toContain(`commit ${manifest.stdlibCommit}`);
    expect(readme).toContain("https://github.com/plantuml/plantuml-stdlib");
    expect(readme).toContain("MIT");
    expect(manifest.version).toBe("1.13.1");
    expect(manifest.licenceSummary).toBe("MIT");
    expect(manifest.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(read("LICENSE")).toContain("Copyright (c) 2019-2024 The Bootstrap Authors");
    expect(read("LICENSE")).toContain("MIT License");
  });

  it("uses the bucket rule of the module", () => {
    expect(manifest.bucketRule).toEqual([...BOOTSTRAP_BUCKETS]);
    expect(bootstrapBucket("0-circle")).toBe("0a");
    expect(bootstrapBucket("alarm")).toBe("0a");
    expect(bootstrapBucket("bag")).toBe("b");
    expect(bootstrapBucket("exclamation")).toBe("de");
    expect(bootstrapBucket("zoom-in")).toBe("vz");
    expect(bootstrapBucket("-odd")).toBe("0a");
  });

  it("indexes every icon into the bucket that holds it, with the counts the manifest states", () => {
    expect(Object.keys(index)).toHaveLength(manifest.icons);
    expect(manifest.icons).toBeGreaterThan(2000);
    expect(bucketFiles.map(bucketId).sort()).toEqual(Object.keys(manifest.buckets).sort());
    const seen = new Set<string>();
    for (const file of bucketFiles) {
      const entries = readJson<Record<string, BootstrapEntry>>(file);
      expect(Object.keys(entries), file).toHaveLength(manifest.buckets[bucketId(file)]!);
      for (const [name, entry] of Object.entries(entries)) {
        expect(index[name]!.replace("!", ""), name).toBe(bucketId(file));
        expect(bootstrapBucket(name), name).toBe(bucketId(file));
        expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        expect(entry.length).toBeGreaterThan(0);
        seen.add(name);
      }
    }
    expect(seen.size).toBe(manifest.icons);
  });

  it("regenerates the exact upstream sprite blocks (fixture copied from the stdlib file)", () => {
    const fixture = read("..", "..", "bootstrap-fixtures", "upstream-sprites.puml");
    const blocks = fixture.split("\n\n").map((block) => `${block.trimEnd()}\n`);
    expect(blocks).toHaveLength(7);
    const regenerated = blocks.map((block) => {
      const name = block.slice("sprite bi-".length, block.indexOf(" ", "sprite bi-".length));
      const bucket = readJson<Record<string, BootstrapEntry>>(`bucket-${index[name]!.replace("!", "")}.json`);
      return bootstrapSpriteBlock(name, bucket[name]!);
    });
    expect(regenerated).toEqual(blocks);
    // The shapes that are not a single plain path.
    expect(regenerated.join("")).toContain('<rect width="4" height="12" x="6" y="1" rx="1"/>');
    expect(regenerated.join("")).toContain('<circle cx="8" cy="8" r="8"/>');
    expect(regenerated.join("")).toContain('<path fill-rule="evenodd" d="');
  });
});

describe("bootstrapSpriteBlock", () => {
  it("writes one plain path from a string entry and each kind of element from a list", () => {
    expect(bootstrapSpriteBlock("x", "M0 0h1")).toBe(
      'sprite bi-x <svg width="16" height="16">\n  <path d="M0 0h1"/>\n</svg>\n',
    );
    expect(bootstrapSpriteBlock("y", ["!M1 1", "M2 2", '<circle r="1"/>'])).toBe(
      'sprite bi-y <svg width="16" height="16">\n  <path fill-rule="evenodd" d="M1 1"/>\n  <path d="M2 2"/>\n  <circle r="1"/>\n</svg>\n',
    );
  });

  it("frames blocks like the upstream file", () => {
    expect(bootstrapIncludeText([])).toBe("@startuml\n\n@enduml\n");
    expect(bootstrapIncludeText(["a\n", "b\n"])).toBe("@startuml\n\na\n\nb\n\n@enduml\n");
  });

  it("makes a standalone black SVG for previews", () => {
    const svg = bootstrapSvg(["!M1 1", "M2 2"]);
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(svg).toContain('<path fill-rule="evenodd" d="M1 1"/><path d="M2 2"/>');
  });
});

describe("too detailed icons", () => {
  it("measures the longest path, not counting an evenodd mark", () => {
    const limit = BOOTSTRAP_MAX_PATH_CHARS;
    expect(bootstrapTooDetailed(`M${"1".repeat(limit - 2)}`)).toBe(false);
    expect(bootstrapTooDetailed(`M${"1".repeat(limit - 1)}`)).toBe(false);
    expect(bootstrapTooDetailed(`M${"1".repeat(limit)}`)).toBe(true);
    expect(bootstrapTooDetailed(["M1", `!M${"1".repeat(limit - 1)}`])).toBe(false);
    expect(bootstrapTooDetailed(["M1", `!M${"1".repeat(limit)}`])).toBe(true);
    expect(bootstrapTooDetailed(["M1", `<circle r="${"1".repeat(limit + 100)}"/>`])).toBe(false);
  });

  it("marks in the index exactly the icons bootstrapTooDetailed says are too detailed", () => {
    // The script writes the marks with the limit from bootstrap-limit.json; this fails if data and rule ever disagree.
    expect(manifest.maxPathChars).toBe(BOOTSTRAP_MAX_PATH_CHARS);
    const marked = new Set(Object.keys(index).filter((name) => index[name]!.endsWith("!")));
    const computed = new Set<string>();
    for (const file of bucketFiles)
      for (const [name, entry] of Object.entries(readJson<Record<string, BootstrapEntry>>(file)))
        if (bootstrapTooDetailed(entry)) computed.add(name);
    expect([...marked].sort()).toEqual([...computed].sort());
    expect(marked.size).toBe(manifest.tooDetailed);
    expect(marked.has("gear")).toBe(true);
    expect(marked.has("puzzle")).toBe(true);
    expect(marked.has("house")).toBe(false);
  });

  it("is a minority of the bundled icons, and the placeholder is a hollow square", () => {
    let detailed = 0;
    for (const file of bucketFiles) {
      for (const entry of Object.values(readJson<Record<string, BootstrapEntry>>(file)))
        if (bootstrapTooDetailed(entry)) detailed++;
    }
    expect(detailed).toBeGreaterThan(100);
    expect(detailed).toBeLessThan(manifest.icons / 4);
    expect(bootstrapPlaceholderBlock("puzzle")).toBe(
      'sprite bi-puzzle <svg width="16" height="16">\n  <path d="M1 1h14v14H1z"/>\n  <path d="M2 2v12h12V2z"/>\n</svg>\n',
    );
  });
});

describe("bootstrapSpriteNames", () => {
  it("finds bi- names in sprite references, whatever follows them", () => {
    const text = 'rectangle "<$bi-gear,scale=2>\\nSettings" as a\nusecase b as "<$bi-Person-Fill>"\n<$bi-0-circle>';
    expect([...bootstrapSpriteNames(text)].sort()).toEqual(["0-circle", "gear", "person-fill"]);
  });

  it("drops a trailing dash, ignores a bare prefix, and caps the length of a name", () => {
    expect([...bootstrapSpriteNames("<$bi-> <$bi-x-> bi-")]).toEqual(["x"]);
    const long = `<$bi-${"a".repeat(200)}>`;
    expect([...bootstrapSpriteNames(long)].map((name) => name.length)).toEqual([80]);
  });

  it("adds to a given set and reads on after the end of a name", () => {
    const into = new Set(["gear"]);
    bootstrapSpriteNames("bi-bi-a bi-b", into);
    expect([...into].sort()).toEqual(["b", "bi-a", "gear"]);
  });
});
