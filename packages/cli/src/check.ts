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
import { workingTreeSource } from "./source";

/** Turn the file arguments into repository-relative paths, refusing anything outside the repository. */
async function resolveTargets(
  root: string,
  cwd: string,
  files: readonly string[],
  tree: readonly string[],
): Promise<string[]> {
  const realRoot = await realpath(root);
  const targets = new Set<string>();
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
      for (const candidate of tree) if (candidate.startsWith(prefix)) targets.add(candidate);
    } else if (isPlantUmlPath(path) || isManifestPath(path)) {
      targets.add(path);
    } else {
      throw new UsageError(`${argument} is not a PlantUML file (${path})`);
    }
  }
  return [...targets];
}

export async function runCheck(options: {
  root: string;
  cwd: string;
  files: readonly string[];
  strict: boolean;
}): Promise<CheckResult> {
  const source = workingTreeSource(options.root);
  const tree = await source.list();
  const candidates =
    options.files.length > 0 ? await resolveTargets(options.root, options.cwd, options.files, tree) : tree;
  const paths = candidates.filter((path) => isPlantUmlPath(path) || isManifestPath(path)).sort(compareStrings);

  const findings: Finding[] = [];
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
    const result = checkSource(path, read.text);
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
    summary: { files: files.length, ...summary },
  };
}
