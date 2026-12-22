/**
 * Fails when the main entry chunk (the module script index.html loads first) grows past its gzip budget.
 * Run after `npm run build`; part of `npm run validate`. Features that are not on screen at first paint
 * belong in lazy chunks (see apps/web/src/lazy-feature.tsx), so a failure here usually means a new eager
 * import. Raise MAIN_CHUNK_GZIP_BUDGET_KB only on purpose, and say why in the commit.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, constants } from "node:zlib";

/**
 * Gzip size, in KiB (1024 bytes), of the main entry chunk. Measured 2026-12-01: 368.7 (was 397.0 before L2); budget was
 * that plus ~5% (385). Raised to 386 on 2026-12-22 by owner decision: main reached 384.9 and C2 step H part 3 (the
 * RibbonChrome props builder) measured 385.4, because each props builder repeats every prop name, which minifiers keep.
 */
export const MAIN_CHUNK_GZIP_BUDGET_KB = 386;

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "apps", "web", "dist");

export function findEntryChunk(html) {
  const match = /<script[^>]*type="module"[^>]*src="([^"]+\.js)"/.exec(html);
  if (!match) throw new Error("No module script found in dist/index.html. Run `npm run build` first.");
  return match[1].replace(/^\//, "");
}

export function gzipKb(bytes) {
  return gzipSync(bytes, { level: constants.Z_BEST_COMPRESSION }).length / 1024;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const entry = findEntryChunk(readFileSync(join(dist, "index.html"), "utf8"));
  const bytes = readFileSync(join(dist, entry));
  const gz = gzipKb(bytes);
  const summary = `${entry}: ${(bytes.length / 1024).toFixed(1)} KiB raw, ${gz.toFixed(1)} KiB gzip (budget ${MAIN_CHUNK_GZIP_BUDGET_KB} KiB)`;
  if (gz > MAIN_CHUNK_GZIP_BUDGET_KB) {
    console.error(`Main chunk is over its size budget. ${summary}`);
    process.exit(1);
  }
  console.log(`Main chunk within budget. ${summary}`);
}
