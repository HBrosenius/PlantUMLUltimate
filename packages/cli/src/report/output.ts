import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { UsageError } from "../args";

function isInside(directory: string, target: string): boolean {
  const inner = relative(directory, target);
  return inner !== ".." && !inner.startsWith(`..${sep}`) && !isAbsolute(inner);
}

/**
 * Decides where `report --out` may write. The rules, and why:
 *
 * - The name must end in `.html` or `.htm`, so `--out` cannot overwrite a source, a script or a config by mistake.
 * - A relative path is resolved against the current directory (as every tool does); an absolute path is accepted
 *   as given. Either way, the directory that will hold the file must already exist (nothing is created) and is
 *   resolved through symbolic links before the decision.
 * - That resolved directory must be inside the repository or the current directory. Anything else (`../x.html`,
 *   `/tmp/x.html`, a link that leads elsewhere) is refused unless `--allow-outside-repo` is given, so a typo or a
 *   hostile value in CI cannot write somewhere unexpected.
 * - Never inside `.git`, never over a symbolic link or anything that is not a regular file.
 */
export async function resolveOutputPath(
  cwd: string,
  root: string,
  out: string,
  allowOutside: boolean,
): Promise<string> {
  if (!out || out.includes("\0")) throw new UsageError("--out needs a file name");
  const lower = out.toLowerCase();
  if (!lower.endsWith(".html") && !lower.endsWith(".htm")) throw new UsageError("--out must end in .html");
  const absolute = resolve(cwd, out);
  const name = basename(absolute);
  let directory: string;
  try {
    directory = await realpath(dirname(absolute));
  } catch {
    throw new UsageError(`--out: the directory "${dirname(out)}" does not exist`);
  }
  const target = join(directory, name);
  const [realRoot, realCwd] = await Promise.all([realpath(root), realpath(cwd)]);
  const inRepository = isInside(realRoot, target);
  if (!allowOutside && !inRepository && !isInside(realCwd, target)) {
    throw new UsageError("--out is outside the repository and the current directory (use --allow-outside-repo)");
  }
  if (inRepository && relative(realRoot, target).split(sep).includes(".git")) {
    throw new UsageError("--out must not be inside .git");
  }
  try {
    const info = await lstat(target);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new UsageError("--out exists and is not a regular file");
    }
  } catch (error) {
    if (error instanceof UsageError) throw error;
    // Does not exist yet: fine.
  }
  return target;
}
