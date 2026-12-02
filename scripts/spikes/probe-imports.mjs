/**
 * B6 R0 spike (throwaway): which entry points bundle for platform=node, and with what first-party files.
 * Usage: node scripts/spikes/probe-imports.mjs
 */
import { build } from "esbuild";

for (const e of [
  "apps/web/src/semantic-review.ts",
  "apps/web/src/features/git/git-propose.ts",
  "apps/web/src/diagram-kind.ts",
  "apps/web/src/presentation-review.ts",
  "apps/web/src/diagram-bulk-operations.ts",
  "packages/project-model/src/index.ts",
]) {
  try {
    const r = await build({
      entryPoints: [e],
      bundle: true,
      write: false,
      platform: "node",
      format: "esm",
      logLevel: "silent",
      metafile: true,
    });
    const all = Object.keys(r.metafile.inputs);
    const first = all.filter((p) => !p.includes("node_modules"));
    const third = [
      ...new Set(
        all.filter((p) => p.includes("node_modules")).map((p) => p.split("node_modules/").pop().split("/")[0]),
      ),
    ];
    console.log(`OK ${e}: ${first.length} first-party; third-party: ${third.join(",") || "none"}`);
    if (e.endsWith("git-propose.ts") || e.endsWith("semantic-review.ts"))
      console.log(first.map((p) => "  " + p).join("\n"));
  } catch (err) {
    console.log(`FAIL ${e}: ${String(err.message).slice(0, 300)}`);
  }
}
