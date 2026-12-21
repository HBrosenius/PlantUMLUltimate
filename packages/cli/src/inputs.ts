import { lstat, realpath } from "node:fs/promises";
import * as fs from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { UsageError } from "./args";
import { isManifestPath, isPlantUmlPath } from "./model";

/** A file `check` will look at. `explicit` is true for a plain path named on the command line (never ignored). */
export interface Target {
  path: string;
  explicit: boolean;
}

/** The file arguments' context: the repository root (absent outside Git), the user's directory, the listing. */
export interface InputContext {
  root: string | undefined;
  cwd: string;
  /** Working-tree listing (repository-relative POSIX); empty outside Git. */
  tree: readonly string[];
}

const GLOB_CHARACTERS = /[*?[\]{}]/;
const SKIPPED_DIRECTORIES = new Set([".git", "node_modules"]);

const toPosix = (path: string) => path.split(sep).join("/");

function isInside(root: string, target: string): boolean {
  const inner = relative(root, target);
  return inner !== ".." && !inner.startsWith(`..${sep}`) && !isAbsolute(inner);
}

/**
 * Matches of a glob, as paths the caller can resolve against `cwd`. Uses Node's built-in `fs.promises.glob`
 * (no dependency). It is the one place that needs Node 22; a Node without it gets a clear error, not a crash.
 * `.git` and `node_modules` are never walked.
 */
export async function expandGlob(pattern: string, cwd: string): Promise<string[]> {
  const glob = (fs.promises as { glob?: typeof fs.promises.glob }).glob;
  if (typeof glob !== "function")
    throw new UsageError(`glob patterns need Node 22 or newer (this is Node ${process.versions.node})`);
  const matches: string[] = [];
  try {
    for await (const match of glob(pattern, { cwd, exclude: (name: string) => SKIPPED_DIRECTORIES.has(name) }))
      matches.push(match);
  } catch (error) {
    throw new UsageError(`${pattern}: cannot expand the pattern (${error instanceof Error ? error.message : error})`);
  }
  return matches.sort();
}

/** The PlantUML files and manifests under a directory outside Git, recursively. */
async function walkDirectory(directory: string): Promise<string[]> {
  const found = await expandGlob("**", directory);
  return found
    .filter((path) => isPlantUmlPath(path) || isManifestPath(toPosix(path)))
    .map((path) => resolve(directory, path));
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

/** Turn the file arguments (plain paths, directories and globs) into the paths `check` reads. */
export async function resolveTargets(context: InputContext, files: readonly string[]): Promise<Target[]> {
  const { root, cwd, tree } = context;
  const realRoot = root === undefined ? undefined : await realpath(root);
  const realCwd = await realpath(cwd);
  const inTree = new Set(tree);
  const targets = new Map<string, boolean>();
  const add = (path: string, explicit: boolean) => targets.set(path, (targets.get(path) ?? false) || explicit);

  /** The name a file is reported under: repository-relative in Git, else relative to cwd (absolute if outside). */
  const nameOf = (real: string, argument: string): string => {
    if (realRoot !== undefined) {
      if (!isInside(realRoot, real)) throw new UsageError(`${argument} is outside the repository`);
      return toPosix(relative(realRoot, real));
    }
    return toPosix(isInside(realCwd, real) ? relative(realCwd, real) : real);
  };

  for (const argument of files) {
    const absolute = resolve(cwd, argument);
    if (!(await exists(absolute)) && GLOB_CHARACTERS.test(argument)) {
      const matches = await expandGlob(argument, cwd);
      if (matches.length === 0) throw new UsageError(`no files match: ${argument}`);
      let kept = 0;
      for (const match of matches) {
        let real: string;
        try {
          real = await realpath(resolve(cwd, match));
        } catch {
          continue;
        }
        const name = nameOf(real, argument);
        if (!isPlantUmlPath(name) && !isManifestPath(name)) continue;
        if (!(await lstat(real)).isFile()) continue;
        kept += 1;
        // Inside Git, a match that Git does not list (ignored, or not a file Git knows) is left out.
        if (realRoot === undefined || inTree.has(name)) add(name, false);
      }
      if (kept === 0) throw new UsageError(`no PlantUML files match: ${argument}`);
      continue;
    }
    let real: string;
    try {
      real = await realpath(absolute);
    } catch {
      throw new UsageError(`no such file: ${argument}`);
    }
    const path = nameOf(real, argument);
    if ((await lstat(real)).isDirectory()) {
      if (realRoot !== undefined) {
        const prefix = path === "" ? "" : `${path}/`;
        for (const candidate of tree) if (candidate.startsWith(prefix)) add(candidate, false);
      } else {
        for (const file of await walkDirectory(real)) add(nameOf(file, argument), false);
      }
    } else if (isPlantUmlPath(path) || isManifestPath(path)) {
      add(path, true);
    } else {
      throw new UsageError(`${argument} is not a PlantUML file (${path})`);
    }
  }
  return [...targets].map(([path, explicit]) => ({ path, explicit }));
}
