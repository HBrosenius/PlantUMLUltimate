import { UsageError } from "./args";
import { checkManifest, checkSource } from "./checks";
import {
  compareFindings,
  compareStrings,
  isManifestPath,
  isOk,
  isPlantUmlPath,
  JSON_VERSION,
  MAX_FILE_BYTES,
  summarize,
  type CheckedDiagram,
  type CheckResult,
  type Finding,
} from "./model";
import { ignoredBy, loadIgnore, NO_IGNORE } from "./ignore";
import { CONFIG_FILE_NAME, loadRules } from "./rules";
import { resolveTargets } from "./inputs";
import { decode, directorySource, workingTreeSource } from "./source";

/** One document read from standard input, reported under `name`. `bytes` is undefined when it was too large. */
export interface StdinDocument {
  name: string;
  bytes: Uint8Array | undefined;
}

export async function runCheck(options: {
  /** The Git repository root, or undefined outside Git (files and stdin only, read from disk). */
  root: string | undefined;
  cwd: string;
  files: readonly string[];
  stdin?: StdinDocument;
  strict: boolean;
  /** False for `--no-ignore`. */
  ignore: boolean;
}): Promise<CheckResult> {
  const source = options.root === undefined ? directorySource(options.cwd) : workingTreeSource(options.root);
  const tree = await source.list();
  const stdin = options.stdin;
  const candidates =
    options.files.length > 0
      ? await resolveTargets({ root: options.root, cwd: options.cwd, tree }, options.files)
      : stdin === undefined
        ? tree.map((path) => ({ path, explicit: false }))
        : [];
  const ignore = options.ignore ? await loadIgnore(source) : NO_IGNORE;
  const ignoredReasons: string[] = [];
  const paths: string[] = [];
  for (const { path, explicit } of candidates) {
    if (!isPlantUmlPath(path) && !isManifestPath(path)) continue;
    // A file named on the command line is always checked, like eslint and prettier do for an explicit path.
    const reason = explicit ? undefined : ignore.reason(path);
    if (reason === undefined) paths.push(path);
    else ignoredReasons.push(reason);
  }
  if (stdin !== undefined) {
    if (paths.includes(stdin.name)) throw new UsageError(`--stdin-name ${stdin.name} is also a file to check`);
    paths.push(stdin.name);
  }
  paths.sort(compareStrings);

  // A bad configuration file stops the command (exit status 2) before anything is reported.
  const team = await loadRules(source);
  const findings: Finding[] = [...ignore.findings];
  const files: CheckedDiagram[] = [];
  for (const path of paths) {
    const read =
      stdin !== undefined && path === stdin.name
        ? stdin.bytes === undefined
          ? ({ state: "skipped", reason: `input is larger than ${MAX_FILE_BYTES / 1024 / 1024} MiB` } as const)
          : ({ state: "ok", text: decode(stdin.bytes) } as const)
        : await source.read(path);
    if (read.state === "missing") continue;
    if (read.state === "skipped") {
      findings.push({ file: path, severity: "warning", code: "file-skipped", message: `Skipped: ${read.reason}` });
      continue;
    }
    if (isManifestPath(path) && path !== stdin?.name) {
      for (const { document: _document, ...finding } of await checkManifest(path, read.text, (item) =>
        source.exists(item),
      )) {
        findings.push(finding);
      }
      continue;
    }
    const result = checkSource(path, read.text, team?.rules);
    files.push(result.diagram);
    findings.push(...result.findings);
  }
  findings.sort(compareFindings);
  const summary = summarize(findings);
  return {
    version: JSON_VERSION,
    command: "check",
    strict: options.strict,
    ok: isOk(summary, options.strict),
    files,
    findings,
    ignoredBy: ignoredBy(ignoredReasons),
    ...(team === undefined ? {} : { teamRules: { file: CONFIG_FILE_NAME, rules: team.count } }),
    summary: { files: files.length, ignored: ignoredReasons.length, ...summary },
  };
}
