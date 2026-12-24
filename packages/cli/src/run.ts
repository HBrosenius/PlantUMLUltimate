import { UsageError, USAGE, parseArgs } from "./args";
import { runCheck, type StdinDocument } from "./check";
import { MAX_FILE_BYTES } from "./model";
import { formatCheck, formatReview } from "./format";
import { GitError, repositoryRoot } from "./git";
import { CONFIG_FILE_NAME, ConfigError } from "./rules";
import { writeFile } from "node:fs/promises";
import { harnessDirectory } from "./render/browser";
import { resolveOutputPath } from "./report/output";
import { runReport } from "./report/run";
import { runReview } from "./review";
import { runReviewFiles } from "./review-files";

export interface Io {
  cwd: string;
  stdout(text: string): void;
  stderr(text: string): void;
  /** Reads standard input (at most `maxBytes`). "tty": nothing is piped in; undefined: it was larger than the limit. */
  readStdin?(maxBytes: number): Promise<Uint8Array | "tty" | undefined>;
  /** Serves MCP on standard input and output until the client disconnects; resolves with the exit status. */
  serveMcp?(): Promise<number>;
  /** The package version, written into SARIF output. */
  version?: string;
  /** Where the render harness (`dist/render`) is; tests replace it. Default: next to the bundle or in the package. */
  harnessDirectory?(): string | undefined;
}

/** `report` needs the render engine, which the npm package leaves out (plan section 3.1). */
export const REPORT_NEEDS_BUILD_MESSAGE =
  "plantuml-studio: report needs the diagram renderer, which is not part of the npm package. " +
  "Run it from a checkout of https://github.com/HBrosenius/PlantUMLUltimate: " +
  "`npm ci && npm run build -w plantuml-studio`, then `node packages/cli/bin/plantuml-studio.mjs report ...`. " +
  "`check`, `review` and `mcp` work from the package.\n";

/** Exit status: 0 clean, 1 errors (or warnings under `--strict`), 2 usage or environment error. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  try {
    const args = parseArgs(argv);
    if (args.command === "help") {
      io.stdout(USAGE);
      return 0;
    }
    if (args.command === "mcp") {
      if (io.serveMcp !== undefined) return await io.serveMcp();
      io.stderr("plantuml-studio: mcp is not available here\n");
      return 2;
    }
    // First, so the installed package says what to do even outside a repository.
    if (args.command === "report" && (io.harnessDirectory ?? harnessDirectory)() === undefined) {
      io.stderr(REPORT_NEEDS_BUILD_MESSAGE);
      return 2;
    }
    const root = await repositoryRoot(io.cwd);
    if (args.command === "check") {
      // Outside Git, `check` still works on named files, globs and standard input; only a whole-tree check needs Git.
      if (!root && args.files.length === 0 && !args.stdin)
        throw new UsageError(
          'not inside a Git working tree; name files or a glob, or use "-" to read a diagram from standard input',
        );
      let stdin: StdinDocument | undefined;
      if (args.stdin) {
        const bytes = await io.readStdin?.(MAX_FILE_BYTES);
        if (bytes === "tty" || (bytes === undefined && io.readStdin === undefined))
          throw new UsageError('"-" reads a diagram from standard input, but nothing is piped in');
        stdin = { name: args.stdinName, bytes };
      }
      const result = await runCheck({
        root,
        cwd: io.cwd,
        files: args.files,
        strict: args.strict,
        ignore: args.ignore,
        ...(stdin === undefined ? {} : { stdin }),
      });
      io.stdout(formatCheck(result, args.format, io.version));
      return result.ok ? 0 : 1;
    }
    if (args.command === "review" && args.baseFile !== undefined && args.headFile !== undefined) {
      // Two files on disk: no repository needed.
      const result = await runReviewFiles({
        cwd: io.cwd,
        baseFile: args.baseFile,
        headFile: args.headFile,
        strict: args.strict,
      });
      io.stdout(formatReview(result, args.format));
      return result.ok ? 0 : 1;
    }
    if (!root) throw new UsageError("not inside a Git working tree");
    if (args.command === "report") {
      const out = await resolveOutputPath(io.cwd, root, args.out, args.allowOutside);
      const report = await runReport({
        root,
        base: args.base,
        ignore: args.ignore,
        timeoutMs: args.timeoutMs,
        boardDetails: args.boardDetails,
        ...(args.openInApp === undefined ? {} : { openInApp: args.openInApp }),
        ...(args.head === undefined ? {} : { head: args.head }),
      });
      await writeFile(out, report.html, "utf8");
      const total = report.review.files.length;
      io.stdout(
        `wrote report: ${total} changed diagram${total === 1 ? "" : "s"}, ${report.rendered} picture${report.rendered === 1 ? "" : "s"} rendered, ${report.notRendered} not rendered\n`,
      );
      if (report.rendererNote !== undefined) io.stderr(`plantuml-studio: warning: ${report.rendererNote}\n`);
      return 0;
    }
    const result = await runReview({
      root,
      base: args.base,
      strict: args.strict,
      ignore: args.ignore,
      ...(args.head === undefined ? {} : { head: args.head }),
    });
    io.stdout(formatReview(result, args.format, args.openInApp));
    return result.ok ? 0 : 1;
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`plantuml-studio: ${error.message}\nRun "plantuml-studio --help" for usage.\n`);
      return 2;
    }
    if (error instanceof ConfigError) {
      io.stderr(
        `plantuml-studio: ${CONFIG_FILE_NAME} is not valid:\n${error.problems.map((problem) => `  ${problem}`).join("\n")}\n`,
      );
      return 2;
    }
    if (error instanceof GitError) {
      io.stderr(`plantuml-studio: ${error.message}\n`);
      return 2;
    }
    io.stderr(`plantuml-studio: unexpected error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}
