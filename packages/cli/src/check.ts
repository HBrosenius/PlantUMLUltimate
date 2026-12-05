import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { UsageError } from "./args";
import { checkManifest, checkSource } from "./checks";
import {
  compareFindings,
  compareStrings,
  isManifestPath,
  isOk,
  isPlantUmlPath,
  JSON_VERSION,
  summarize,
  type CheckedDiagram,
  type CheckResult,
  type Finding,
} from "./model";
import { ignoredBy, loadIgnore, NO_IGNORE } from "./ignore";
import { CONFIG_FILE_NAME, loadRules } from "./rules";
import { workingTreeSource } from "./source";

/** Turn the file arguments into repository-relative paths, refusing anything outside the repository. */
async function resolveTargets(
  root: string,
  cwd: string,
  files: readonly string[],
  tree: readonly string[],
): Promise<{ path: string; explicit: boolean }[]> {
  const realRoot = await realpath(root);
  const targets = new Map<string, boolean>();
  for (const argument of files) {
    let real: string;
    try {
      real = await realpath(resolve(cwd, argument));
    } catch {
      throw new UsageError(`no such file: ${argument}`);
    }
    const inner = relative(realRoot, real);
    if (inner === ".." || inner.startsWith(`..${sep}`) || isAbsolute(inner)) {
      throw new UsageError(`${argument} is outside the repository`);
    }
    const path = inner.split(sep).join("/");
    const info = await lstat(real);
    if (info.isDirectory()) {
      const prefix = path === "" ? "" : `${path}/`;
      for (const candidate of tree)
        if (candidate.startsWith(prefix)) targets.set(candidate, targets.get(candidate) ?? false);
    } else if (isPlantUmlPath(path) || isManifestPath(path)) {
      targets.set(path, true);
    } else {
      throw new UsageError(`${argument} is not a PlantUML file (${path})`);
    }
  }
  return [...targets].map(([path, explicit]) => ({ path, explicit }));
}

export async function runCheck(options: {
  root: string;
  cwd: string;
  files: readonly string[];
  strict: boolean;
  /** False for `--no-ignore`. */
  ignore: boolean;
}): Promise<CheckResult> {
  const source = workingTreeSource(options.root);
  const tree = await source.list();
  const candidates =
    options.files.length > 0
      ? await resolveTargets(options.root, options.cwd, options.files, tree)
      : tree.map((path) => ({ path, explicit: false }));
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
  paths.sort(compareStrings);

  // A bad configuration file stops the command (exit status 2) before anything is reported.
  const team = await loadRules(source);
  const findings: Finding[] = [...ignore.findings];
  const files: CheckedDiagram[] = [];
  for (const path of paths) {
    const read = await source.read(path);
    if (read.state === "missing") continue;
    if (read.state === "skipped") {
      findings.push({ file: path, severity: "warning", code: "file-skipped", message: `Skipped: ${read.reason}` });
      continue;
    }
    if (isManifestPath(path)) {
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
