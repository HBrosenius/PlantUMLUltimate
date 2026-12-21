import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { listCommitTree, listWorkingTree, readBlob } from "./git";
import { MAX_FILE_BYTES } from "./model";

export type ReadResult = { state: "ok"; text: string } | { state: "missing" } | { state: "skipped"; reason: string };

/** The files of one side of a comparison: the working tree or a commit. Paths are repository-relative POSIX. */
export interface TreeSource {
  /** Every file that is not ignored, sorted. */
  list(): Promise<string[]>;
  read(path: string): Promise<ReadResult>;
  exists(path: string): Promise<boolean>;
}

/** A path from Git or a manifest that is safe to join to the repository root. */
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.includes("\0") || path.includes("\\") || isAbsolute(path) || /^[A-Za-z]:/.test(path)) return false;
  return path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

export function decode(bytes: Uint8Array): string {
  // Line endings are normalised so a checkout with CRLF does not turn every line into a change.
  return new TextDecoder("utf-8").decode(bytes).split("\r\n").join("\n");
}

function isInside(root: string, target: string): boolean {
  const inner = relative(root, target);
  return inner !== ".." && !inner.startsWith(`..${sep}`) && !isAbsolute(inner);
}

const TOO_LARGE = `file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MiB`;

export function workingTreeSource(root: string): TreeSource {
  const realRoot = () => realpath(root);
  const locate = (path: string): string | undefined =>
    isSafeRelativePath(path) ? join(root, ...path.split("/")) : undefined;
  return {
    async list() {
      return (await listWorkingTree(root)).sort(byCodeUnit);
    },
    async exists(path) {
      const absolute = locate(path);
      if (!absolute) return false;
      try {
        const info = await lstat(absolute);
        return info.isFile() || info.isSymbolicLink();
      } catch {
        return false;
      }
    },
    async read(path) {
      const absolute = locate(path);
      if (!absolute) return { state: "skipped", reason: "unsafe path" };
      try {
        const info = await lstat(absolute);
        if (info.isSymbolicLink()) return { state: "skipped", reason: "symbolic link" };
        if (!info.isFile()) return { state: "missing" };
        if (info.size > MAX_FILE_BYTES) return { state: "skipped", reason: TOO_LARGE };
        if (!isInside(await realRoot(), await realpath(absolute)))
          return { state: "skipped", reason: "outside the repository" };
        return { state: "ok", text: decode(await readFile(absolute)) };
      } catch {
        return { state: "missing" };
      }
    },
  };
}

/**
 * No-repository mode (`check` outside Git): files are read straight from disk. A relative path is read from `base`
 * (the current directory); an absolute path is read as it is, so a scratch file in a temporary directory works.
 * Symbolic links are skipped like in the working-tree source. `list()` is empty: nothing walks the directory.
 */
export function directorySource(base: string): TreeSource {
  const locate = (path: string) => (isAbsolute(path) ? path : join(base, ...path.split("/")));
  return {
    async list() {
      return [];
    },
    async exists(path) {
      if (!path || path.includes("\0") || (!isAbsolute(path) && !isSafeRelativePath(path))) return false;
      try {
        const info = await lstat(locate(path));
        return info.isFile() || info.isSymbolicLink();
      } catch {
        return false;
      }
    },
    async read(path) {
      if (!path || path.includes("\0") || (!isAbsolute(path) && !isSafeRelativePath(path)))
        return { state: "skipped", reason: "unsafe path" };
      try {
        const absolute = locate(path);
        const info = await lstat(absolute);
        if (info.isSymbolicLink()) return { state: "skipped", reason: "symbolic link" };
        if (!info.isFile()) return { state: "missing" };
        if (info.size > MAX_FILE_BYTES) return { state: "skipped", reason: TOO_LARGE };
        return { state: "ok", text: decode(await readFile(absolute)) };
      } catch {
        return { state: "missing" };
      }
    },
  };
}

export function commitSource(root: string, commit: string): TreeSource {
  let listing: Promise<string[]> | undefined;
  const list = () => (listing ??= listCommitTree(root, commit).then((paths) => paths.sort(byCodeUnit)));
  return {
    list,
    async exists(path) {
      return isSafeRelativePath(path) && (await list()).includes(path);
    },
    async read(path) {
      if (!isSafeRelativePath(path)) return { state: "skipped", reason: "unsafe path" };
      const blob = await readBlob(root, commit, path, MAX_FILE_BYTES);
      if (blob === undefined) return { state: "missing" };
      if (blob === "too-large") return { state: "skipped", reason: TOO_LARGE };
      return { state: "ok", text: decode(blob) };
    },
  };
}

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
