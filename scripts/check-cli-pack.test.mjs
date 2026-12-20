import { describe, expect, it } from "vitest";
import { EXPECTED_FILES, UNPACKED_SIZE_LIMIT_BYTES, findProblems } from "./check-cli-pack.mjs";

const manifest = {
  name: "plantuml-studio",
  license: "MIT",
  engines: { node: ">=22" },
  repository: { directory: "packages/cli" },
  bin: { "plantuml-studio": "./bin/plantuml-studio.mjs" },
};
const pack = (paths = EXPECTED_FILES, unpackedSize = 557_848) => ({
  files: paths.map((path) => ({ path })),
  unpackedSize,
});

describe("check-cli-pack", () => {
  it("accepts the expected tarball", () => {
    expect(findProblems(pack(), manifest)).toEqual([]);
  });

  it.each(["src/cli.ts", "dist/cli.mjs.map", "dist/render/index.html", "bin/x.test.mjs"])("rejects %s", (path) => {
    expect(findProblems(pack([...EXPECTED_FILES, path]), manifest).join("\n")).toContain(path);
  });

  it("rejects a missing expected file", () => {
    expect(findProblems(pack(EXPECTED_FILES.filter((p) => p !== "LICENSE")), manifest)).toEqual([
      "missing from the tarball: LICENSE",
    ]);
  });

  it("rejects a size over the limit but not at it", () => {
    expect(findProblems(pack(EXPECTED_FILES, UNPACKED_SIZE_LIMIT_BYTES), manifest)).toEqual([]);
    expect(findProblems(pack(EXPECTED_FILES, UNPACKED_SIZE_LIMIT_BYTES + 1), manifest)).toHaveLength(1);
  });

  it.each([
    ["name", { name: undefined }],
    ["license", { license: undefined }],
    ["engines.node", { engines: {} }],
    ["repository.directory", { repository: {} }],
    ["bin", { bin: undefined }],
    ["plantuml-studio entry", { bin: { other: "./x.mjs" } }],
  ])("rejects a manifest without %s", (what, patch) => {
    expect(findProblems(pack(), { ...manifest, ...patch }).join("\n")).toContain(what);
  });

  it("rejects workspace and wildcard dependencies", () => {
    const deps = { "@plantuml-studio/language-core": "*", a: "workspace:^", b: "*", c: "^1.0.0" };
    const problems = findProblems(pack(), { ...manifest, dependencies: deps });
    expect(problems).toHaveLength(4);
    expect(problems.join("\n")).not.toContain("dependency c");
  });
});
