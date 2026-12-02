/**
 * B6 R0 spike (throwaway): run the web app's semantic review in plain Node, with no DOM and no jsdom.
 * Bundles apps/web/src/semantic-review.ts with esbuild (platform=node) and loads two versions of five
 * diagrams. A browser-only import would fail at load or at call time.
 * Usage: node scripts/spikes/review-in-node.mjs
 */
import { build } from "esbuild";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = join(mkdtempSync(join(tmpdir(), "r0-")), "review.mjs");
const entry = "apps/web/src/semantic-review.ts";
const result = await build({
  entryPoints: [join(root, entry)],
  outfile: out,
  bundle: true,
  platform: "node",
  format: "esm",
  logLevel: "error",
  metafile: true,
});
const inputs = Object.keys(result.metafile.inputs).filter((p) => !p.includes("node_modules"));
console.log(`bundled ${inputs.length} first-party files`);
const { buildReviewGroups } = await import(pathToFileURL(out).href);
const read = (p) => readFileSync(join(root, p), "utf8");

const sequence = `@startuml
Alice -> Backend: login(user, pass)
Backend --> Alice: token
@enduml
`;
const cases = [
  [
    "sequence",
    sequence,
    "@startuml\nAlice -> Backend: login(user, pass)\nBackend --> Alice: token\nAlice -> Backend: logout()\n@enduml\n",
    "sequence",
  ],
  [
    "class",
    "@startuml\nclass User {\n  +name: String\n}\nclass Order\nUser --> Order\n@enduml\n",
    "@startuml\nclass User {\n  +name: String\n  +email: String\n}\nclass Order\nclass Invoice\nUser --> Order\nOrder --> Invoice\n@enduml\n",
    "component",
  ],
  [
    "c4",
    read("tests/fixtures/c4-svg/starter-container.puml"),
    read("tests/fixtures/c4-svg/starter-container.puml")
      .replace('Rel(web, api, "Calls"', 'Rel(web, api, "Requests"')
      .replace('ContainerDb(db, "Database"', 'ContainerDb(db, "Primary database"'),
    "c4",
  ],
  [
    "state",
    read("tests/fixtures/state-svg/01-simple.puml"),
    read("tests/fixtures/state-svg/01-simple.puml")
      .replace("state Running", "state Running\nstate Paused")
      .replace("@enduml", "Running --> Paused : pause\n@enduml"),
    "state",
  ],
  [
    "gantt",
    read("tests/fixtures/gantt-formatter-complete.puml"),
    read("tests/fixtures/gantt-formatter-complete.puml").replace("lasts 3 days", "lasts 5 days"),
    "gantt",
  ],
];
for (const [name, left, right, kind] of cases) {
  const t = performance.now();
  const groups = buildReviewGroups(left, right, kind);
  console.log(`\n== ${name} (${(performance.now() - t).toFixed(1)} ms, ${groups.length} groups)`);
  for (const g of groups.slice(0, 6)) console.log(`- [${g.confidence}] ${g.title}${g.detail ? ` — ${g.detail}` : ""}`);
  const again = JSON.stringify(buildReviewGroups(left, right, kind));
  if (again !== JSON.stringify(groups)) console.log("NOT deterministic");
}
console.log("\nhas document/window:", typeof document, typeof window);
