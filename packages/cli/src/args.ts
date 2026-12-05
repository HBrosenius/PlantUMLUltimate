import type { OutputFormat } from "./model";

/** Bad command line: the CLI prints the message and the usage hint, and exits 2. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export type ParsedArgs =
  | { command: "help" }
  | { command: "check"; files: string[]; format: OutputFormat; strict: boolean; ignore: boolean }
  | { command: "review"; base: string; head?: string; format: OutputFormat; strict: boolean; ignore: boolean }
  | {
      command: "report";
      base: string;
      head?: string;
      out: string;
      ignore: boolean;
      allowOutside: boolean;
      timeoutMs: number;
    };

export const USAGE = `Usage:
  plantuml-ultimate check [files...] [--format text|json|markdown] [--strict] [--no-ignore]
  plantuml-ultimate review --base <ref> [--head <ref>] [--format text|json|markdown] [--strict]
                                  [--no-ignore]
  plantuml-ultimate report --base <ref> [--head <ref>] --out <file.html> [--renderer chromium]
                                  [--render-timeout <seconds>] [--allow-outside-repo] [--no-ignore]
  plantuml-ultimate --help

check    Parser diagnostics, unmatched @start/@end, remote includes and project manifests.
         Without files, every PlantUML file in the Git working tree (respecting .gitignore),
         except stdlib directories and the patterns in .plantuml-ultimate-ignore.
         Files named on the command line are always checked.
review   Semantic review of the PlantUML files that changed between --base and --head
         (default: the working tree), plus the checks on the changed files (ignored files are
         reviewed, but their checks are dropped).
report   One offline HTML file: before and after pictures (drawn by headless Chromium with the
         app's own renderer), review groups and check findings of each changed diagram.
         Needs Playwright's Chromium (npx playwright install chromium). A picture that cannot be
         drawn becomes a placeholder; the file is still written (exit 0). --out must end in .html and
         stay inside the repository or the current directory unless --allow-outside-repo is given.
--no-ignore  Turn off the built-in ignores and .plantuml-ultimate-ignore.

Team rules: an optional .plantuml-ultimate.json at the repository root adds checks (require-title,
forbid-skinparam, forbid-include, max-elements). A bad file is exit status 2. See the README.

Exit status: 0 clean, 1 errors (or warnings with --strict), 2 usage error or invalid configuration.
`;

const FORMATS: readonly OutputFormat[] = ["text", "json", "markdown"];
const MAX_REF_LENGTH = 200;
/** One character class, anchored: letters, digits and the punctuation Git allows in branch, tag and revision names. */
const REF_CHARACTERS = /^[A-Za-z0-9_./@{}~^+#-]+$/;

/**
 * Refs are passed to Git as arguments (never through a shell), but a ref that starts with `-` would still be read
 * as an option, so it is rejected here, and the Git calls also use `--end-of-options`.
 */
export function validateRef(option: string, value: string): string {
  if (!value) throw new UsageError(`${option} needs a value`);
  if (value.startsWith("-")) throw new UsageError(`${option}: a ref must not start with "-"`);
  if (value.length > MAX_REF_LENGTH) throw new UsageError(`${option}: ref is too long`);
  if (!REF_CHARACTERS.test(value) || value.includes("..")) throw new UsageError(`${option}: not a valid ref`);
  return value;
}

interface OptionSpec {
  value: boolean;
}

const OPTIONS: Record<string, Record<string, OptionSpec>> = {
  report: {
    "--base": { value: true },
    "--head": { value: true },
    "--out": { value: true },
    "--renderer": { value: true },
    "--render-timeout": { value: true },
    "--allow-outside-repo": { value: false },
    "--no-ignore": { value: false },
  },
  check: { "--format": { value: true }, "--strict": { value: false }, "--no-ignore": { value: false } },
  review: {
    "--base": { value: true },
    "--head": { value: true },
    "--format": { value: true },
    "--strict": { value: false },
    "--no-ignore": { value: false },
  },
};

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    return { command: "help" };
  }
  const specs = OPTIONS[command];
  if (!specs || !Object.hasOwn(OPTIONS, command)) throw new UsageError(`unknown command "${command}"`);

  const values = new Map<string, string>();
  const flags = new Set<string>();
  const positionals: string[] = [];
  let onlyPositionals = false;
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!;
    if (onlyPositionals || !token.startsWith("-") || token === "-") {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      onlyPositionals = true;
      continue;
    }
    if (token === "--help" || token === "-h") return { command: "help" };
    const equals = token.indexOf("=");
    const name = equals === -1 ? token : token.slice(0, equals);
    const spec = Object.hasOwn(specs, name) ? specs[name] : undefined;
    if (!spec) throw new UsageError(`unknown option "${name}" for ${command}`);
    if (!spec.value) {
      if (equals !== -1) throw new UsageError(`${name} does not take a value`);
      flags.add(name);
      continue;
    }
    let value: string | undefined;
    if (equals !== -1) value = token.slice(equals + 1);
    else {
      index += 1;
      value = rest[index];
    }
    if (value === undefined) throw new UsageError(`${name} needs a value`);
    if (values.has(name)) throw new UsageError(`${name} given more than once`);
    values.set(name, value);
  }

  if (command === "report") {
    if (positionals.length > 0) throw new UsageError(`report takes no file arguments (got "${positionals[0]}")`);
    const reportBase = values.get("--base");
    if (reportBase === undefined) throw new UsageError("report needs --base <ref>");
    const out = values.get("--out");
    if (out === undefined) throw new UsageError("report needs --out <file.html>");
    const renderer = values.get("--renderer") ?? "chromium";
    if (renderer === "jar") throw new UsageError("--renderer jar is not available yet (only chromium); see the README");
    if (renderer !== "chromium") throw new UsageError("--renderer must be chromium");
    const seconds = Number(values.get("--render-timeout") ?? "30");
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 600)
      throw new UsageError("--render-timeout must be a whole number of seconds from 1 to 600");
    const reportHead = values.get("--head");
    return {
      command: "report",
      base: validateRef("--base", reportBase),
      ...(reportHead === undefined ? {} : { head: validateRef("--head", reportHead) }),
      out,
      ignore: !flags.has("--no-ignore"),
      allowOutside: flags.has("--allow-outside-repo"),
      timeoutMs: seconds * 1000,
    };
  }

  const formatValue = values.get("--format") ?? "text";
  const format = FORMATS.find((candidate) => candidate === formatValue);
  if (!format) throw new UsageError(`--format must be one of ${FORMATS.join(", ")}`);
  const strict = flags.has("--strict");
  const ignore = !flags.has("--no-ignore");

  if (command === "check") return { command: "check", files: positionals, format, strict, ignore };

  if (positionals.length > 0) throw new UsageError(`review takes no file arguments (got "${positionals[0]}")`);
  const base = values.get("--base");
  if (base === undefined) throw new UsageError("review needs --base <ref>");
  const head = values.get("--head");
  return {
    command: "review",
    base: validateRef("--base", base),
    ...(head === undefined ? {} : { head: validateRef("--head", head) }),
    format,
    strict,
    ignore,
  };
}
