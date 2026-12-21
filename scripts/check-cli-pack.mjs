/**
 * Fails when the plantuml-studio npm tarball is not what we intend to publish. Runs `npm pack --dry-run --json`
 * in packages/cli (or reads that JSON from a file given as the first argument) and checks the file list, the
 * unpacked size and the manifest. Needs the CLI built first (`npm run build`); part of `npm run validate`.
 * Plan: docs/k6-cli-mcp-plan.md section 3.3.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Ceiling for `unpackedSize`, in bytes. Measured 2026-12-20: 557,848 (the bundle is 524 KB, the README 30 KB).
 * 700,000 leaves about 25% headroom for README and bundle growth. 2026-12-21 (K6 PR 6, MCP server): 616,993. The
 * official MCP SDK would have made it 2,310,586, so the server is hand-written (plan section 6.3); keep it that way.
 */
export const UNPACKED_SIZE_LIMIT_BYTES = 700_000;

export const EXPECTED_FILES = ["LICENSE", "README.md", "bin/plantuml-studio.mjs", "dist/cli.mjs", "package.json"];

const FORBIDDEN = [
  [/(^|\/)src\//, "source file"],
  [/\.test\./, "test file"],
  [/\.map$/, "source map"],
  [/^dist\/render(\/|$)/, "render harness"],
];

/** @param {{ files: { path: string }[], unpackedSize: number }} pack @param {Record<string, any>} manifest */
export function findProblems(pack, manifest) {
  const problems = [];
  const paths = pack.files.map((f) => f.path).sort();

  for (const path of paths) {
    for (const [pattern, what] of FORBIDDEN) {
      if (pattern.test(path)) problems.push(`${what} in the tarball: ${path}`);
    }
  }
  const missing = EXPECTED_FILES.filter((p) => !paths.includes(p));
  const extra = paths.filter((p) => !EXPECTED_FILES.includes(p));
  if (missing.length > 0) problems.push(`missing from the tarball: ${missing.join(", ")}`);
  if (extra.length > 0) problems.push(`unexpected in the tarball: ${extra.join(", ")}`);

  if (pack.unpackedSize > UNPACKED_SIZE_LIMIT_BYTES) {
    problems.push(`unpackedSize ${pack.unpackedSize} bytes is over the limit of ${UNPACKED_SIZE_LIMIT_BYTES}`);
  }

  if (!manifest.name) problems.push("package.json has no name");
  if (!manifest.license) problems.push("package.json has no license");
  if (!manifest.engines?.node) problems.push("package.json has no engines.node");
  if (!manifest.repository?.directory) problems.push("package.json has no repository.directory");
  if (!manifest.bin || typeof manifest.bin !== "object") problems.push("package.json has no bin");
  else if (!manifest.bin["plantuml-studio"]) problems.push("package.json bin has no plantuml-studio entry");

  for (const [name, range] of Object.entries(manifest.dependencies ?? {})) {
    if (name.startsWith("@plantuml-studio/")) problems.push(`dependencies contains workspace package ${name}`);
    if (typeof range === "string" && range.startsWith("workspace:")) problems.push(`dependency ${name} uses ${range}`);
    if (range === "*") problems.push(`dependency ${name} uses the "*" range`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cliDir = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "cli");
  const json = process.argv[2]
    ? readFileSync(process.argv[2], "utf8")
    : execFileSync("npm", ["pack", "--dry-run", "--json"], {
        cwd: cliDir,
        encoding: "utf8",
        shell: process.platform === "win32",
      });
  const pack = JSON.parse(json)[0];
  const manifest = JSON.parse(readFileSync(join(cliDir, "package.json"), "utf8"));
  const problems = findProblems(pack, manifest);
  const summary = `${pack.files.length} files, ${pack.unpackedSize} bytes unpacked (limit ${UNPACKED_SIZE_LIMIT_BYTES})`;
  if (problems.length > 0) {
    console.error(`CLI tarball check failed. ${summary}\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`CLI tarball OK. ${summary}`);
}
