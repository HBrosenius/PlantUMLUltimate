import { UsageError, USAGE, parseArgs } from "./args";
import { runCheck } from "./check";
import { formatCheck, formatReview } from "./format";
import { GitError, repositoryRoot } from "./git";
import { CONFIG_FILE_NAME, ConfigError } from "./rules";
import { writeFile } from "node:fs/promises";
import { resolveOutputPath } from "./report/output";
import { runReport } from "./report/run";
import { runReview } from "./review";

export interface Io {
  cwd: string;
  stdout(text: string): void;
  stderr(text: string): void;
}

/** Exit status: 0 clean, 1 errors (or warnings under `--strict`), 2 usage or environment error. */
export async function run(argv: readonly string[], io: Io): Promise<number> {
  try {
    const args = parseArgs(argv);
    if (args.command === "help") {
      io.stdout(USAGE);
      return 0;
    }
    const root = await repositoryRoot(io.cwd);
    if (!root) throw new UsageError("not inside a Git working tree");
    if (args.command === "check") {
      const result = await runCheck({ root, cwd: io.cwd, files: args.files, strict: args.strict, ignore: args.ignore });
      io.stdout(formatCheck(result, args.format));
      return result.ok ? 0 : 1;
    }
    if (args.command === "report") {
      const out = await resolveOutputPath(io.cwd, root, args.out, args.allowOutside);
      const report = await runReport({
        root,
        base: args.base,
        ignore: args.ignore,
        timeoutMs: args.timeoutMs,
        ...(args.openInApp === undefined ? {} : { openInApp: args.openInApp }),
        ...(args.head === undefined ? {} : { head: args.head }),
      });
      await writeFile(out, report.html, "utf8");
      const total = report.review.files.length;
      io.stdout(
        `wrote report: ${total} changed diagram${total === 1 ? "" : "s"}, ${report.rendered} picture${report.rendered === 1 ? "" : "s"} rendered, ${report.notRendered} not rendered\n`,
      );
      if (report.rendererNote !== undefined) io.stderr(`plantuml-ultimate: warning: ${report.rendererNote}\n`);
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
      io.stderr(`plantuml-ultimate: ${error.message}\nRun "plantuml-ultimate --help" for usage.\n`);
      return 2;
    }
    if (error instanceof ConfigError) {
      io.stderr(
        `plantuml-ultimate: ${CONFIG_FILE_NAME} is not valid:\n${error.problems.map((problem) => `  ${problem}`).join("\n")}\n`,
      );
      return 2;
    }
    if (error instanceof GitError) {
      io.stderr(`plantuml-ultimate: ${error.message}\n`);
      return 2;
    }
    io.stderr(`plantuml-ultimate: unexpected error: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}
