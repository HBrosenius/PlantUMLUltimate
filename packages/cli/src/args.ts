import { checkAppUrl, validateOpenLinkTarget } from "@plantuml-studio/review-core";
import type { CheckFormat, OutputFormat } from "./model";

/** Bad command line: the CLI prints the message and the usage hint, and exits 2. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

/**
 * Where "Open in PlantUML Ultimate" links point (B6 R7): the app's address and the repository and branch the changed
 * files can be read from. No token, ever.
 */
export interface OpenInApp {
  appUrl: string;
  provider: string;
  repo: string;
  ref: string;
  host?: string;
}

export type ParsedArgs =
  | { command: "help" }
  | { command: "mcp" }
  | {
      command: "check";
      files: string[];
      /** `check -`: read one diagram from standard input. */
      stdin: boolean;
      stdinName: string;
      format: CheckFormat;
      strict: boolean;
      ignore: boolean;
    }
  | {
      command: "review";
      /** Git mode: `--base`. Two-file mode (`--base-file`/`--head-file`) sets `baseFile`/`headFile` instead. */
      base: string;
      head?: string;
      baseFile?: string;
      headFile?: string;
      format: OutputFormat;
      strict: boolean;
      ignore: boolean;
      openInApp?: OpenInApp;
    }
  | {
      command: "report";
      base: string;
      head?: string;
      out: string;
      ignore: boolean;
      allowOutside: boolean;
      timeoutMs: number;
      /** `--board-details`: a Kanban card is drawn in full. */
      boardDetails: boolean;
      openInApp?: OpenInApp;
    };

export const USAGE = `Usage:
  plantuml-studio check [files|dirs|globs...|-] [--stdin-name <name>] [--format text|json|markdown|sarif]
                                  [--strict] [--no-ignore]
  plantuml-studio review --base <ref> [--head <ref>] [--format text|json|markdown] [--strict]
                                  [--no-ignore] [open-link options]
  plantuml-studio review --base-file <before.puml> --head-file <after.puml>
                                  [--format text|json|markdown] [--strict]
  plantuml-studio report --base <ref> [--head <ref>] --out <file.html> [--renderer chromium]
                                  [--render-timeout <seconds>] [--allow-outside-repo] [--no-ignore]
                                  [--board-details] [open-link options]
  plantuml-studio mcp
  plantuml-studio --help

check    Parser diagnostics, unmatched @start/@end, remote includes and project manifests.
         --format sarif writes one SARIF 2.1.0 log (for GitHub code scanning); exit status is the same.
         Without files, every PlantUML file in the Git working tree (respecting .gitignore),
         except stdlib directories and the patterns in .plantuml-ultimate-ignore.
         Files named on the command line are always checked. A glob (for example "docs/**/*.puml",
         quote it so the shell leaves it alone) is expanded by the CLI; files it matches that Git
         ignores are left out. "-" reads one diagram from standard input and reports it as <stdin>
         (or --stdin-name). Outside a Git repository, name files, globs or "-"; nothing else is needed.
review   Semantic review of the PlantUML files that changed between --base and --head
         (default: the working tree), plus the checks on the changed files (ignored files are
         reviewed, but their checks are dropped).
         With --base-file and --head-file it compares two files directly (files only, not "-"),
         also outside a Git repository; no ignore rules or team rules apply.
report   One offline HTML file: before and after pictures (drawn by headless Chromium with the
         app's own renderer), review groups and check findings of each changed diagram.
         Needs Playwright's Chromium (npx playwright install chromium). A picture that cannot be
         drawn becomes a placeholder; the file is still written (exit 0). --out must end in .html and
         stay inside the repository or the current directory unless --allow-outside-repo is given.
mcp      Starts an MCP server on standard input and output, for AI coding agents. Tools: check and
         review (read-only). Nothing but protocol messages is written to standard output.
--no-ignore  Turn off the built-in ignores and .plantuml-ultimate-ignore.
--board-details  (report) Draw every line and sub-item of each Kanban card. Without it a card shows only
         its title (its first line, its label and a mark when there is more).

Open-link options (review --format markdown, and report): add an "Open in PlantUML Ultimate" link to each
changed diagram. The link names the repository, branch and file; it never contains a token.
  --open-in-app <url>      the app's address, for example https://plantuml.brosenius.se/
  --open-repo <path>       owner/repo (GitHub) or group/project (GitLab)
  --open-ref <ref>         the branch to open the files from (the pull request's head branch)
  --open-provider <name>   github (default) or gitlab
  --open-host <url>        GitLab only: the https address of a self-managed server
  --open-in-app, --open-repo and --open-ref go together.

Team rules: an optional .plantuml-ultimate.json at the repository root adds checks (require-title,
forbid-skinparam, forbid-include, max-elements). A bad file is exit status 2. See the README.

Exit status: 0 clean, 1 errors (or warnings with --strict), 2 usage error or invalid configuration.
`;

/** The name standard input is reported under unless `--stdin-name` says otherwise. */
export const STDIN_NAME = "<stdin>";
const FORMATS: readonly OutputFormat[] = ["text", "json", "markdown"];
const CHECK_FORMATS: readonly CheckFormat[] = [...FORMATS, "sarif"];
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

const OPEN_OPTIONS: Record<string, OptionSpec> = {
  "--open-in-app": { value: true },
  "--open-repo": { value: true },
  "--open-ref": { value: true },
  "--open-provider": { value: true },
  "--open-host": { value: true },
};

/** Reads the open-link options. None given: undefined. Some given: all three required ones must be, and valid. */
function parseOpenInApp(values: ReadonlyMap<string, string>): OpenInApp | undefined {
  const appUrl = values.get("--open-in-app");
  const repo = values.get("--open-repo");
  const ref = values.get("--open-ref");
  const provider = values.get("--open-provider");
  const host = values.get("--open-host");
  if (appUrl === undefined && repo === undefined && ref === undefined && provider === undefined && host === undefined)
    return undefined;
  if (appUrl === undefined || repo === undefined || ref === undefined)
    throw new UsageError("--open-in-app, --open-repo and --open-ref must be given together");
  const app = checkAppUrl(appUrl);
  if (!app.ok) throw new UsageError(`--open-in-app: ${app.message}`);
  const fields = {
    provider: provider ?? "github",
    repo,
    ref,
    path: "diagram.puml",
    ...(host === undefined ? {} : { host }),
  };
  const checked = validateOpenLinkTarget(fields);
  if (!checked.ok) throw new UsageError(`--open-repo, --open-ref, --open-provider or --open-host: ${checked.message}`);
  return {
    appUrl: app.url,
    provider: fields.provider,
    repo,
    ref,
    ...(checked.target.host === undefined ? {} : { host: checked.target.host }),
  };
}

const openFields = (openInApp: OpenInApp | undefined) => (openInApp === undefined ? {} : { openInApp });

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
    "--board-details": { value: false },
    "--no-ignore": { value: false },
    ...OPEN_OPTIONS,
  },
  check: {
    "--format": { value: true },
    "--stdin-name": { value: true },
    "--strict": { value: false },
    "--no-ignore": { value: false },
  },
  review: {
    "--base": { value: true },
    "--head": { value: true },
    "--base-file": { value: true },
    "--head-file": { value: true },
    "--format": { value: true },
    "--strict": { value: false },
    "--no-ignore": { value: false },
    ...OPEN_OPTIONS,
  },
};

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h" || command === "help") {
    return { command: "help" };
  }
  if (command === "mcp") {
    if (rest.includes("--help") || rest.includes("-h")) return { command: "help" };
    if (rest.length > 0) throw new UsageError(`mcp takes no arguments (got "${rest[0]}")`);
    return { command: "mcp" };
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
      boardDetails: flags.has("--board-details"),
      ...openFields(parseOpenInApp(values)),
    };
  }

  const formatValue = values.get("--format") ?? "text";
  const allowed: readonly CheckFormat[] = command === "check" ? CHECK_FORMATS : FORMATS;
  const checkFormat = allowed.find((candidate) => candidate === formatValue);
  if (!checkFormat) throw new UsageError(`--format must be one of ${allowed.join(", ")}`);
  // Only `check` accepts "sarif" (the list above), so a review format is one of the three.
  const format = checkFormat as OutputFormat;
  const strict = flags.has("--strict");
  const ignore = !flags.has("--no-ignore");

  if (command === "check") {
    const stdinCount = positionals.filter((item) => item === "-").length;
    if (stdinCount > 1) throw new UsageError('"-" (standard input) can be given only once');
    const stdinName = values.get("--stdin-name");
    if (stdinName !== undefined && stdinCount === 0) throw new UsageError('--stdin-name needs "-" (standard input)');
    if (stdinName !== undefined && (stdinName.trim() === "" || stdinName.includes("\0") || stdinName.length > 500))
      throw new UsageError("--stdin-name must be a non-empty name");
    return {
      command: "check",
      files: positionals.filter((item) => item !== "-"),
      stdin: stdinCount === 1,
      stdinName: stdinName ?? STDIN_NAME,
      format: checkFormat,
      strict,
      ignore,
    };
  }

  const baseFile = values.get("--base-file");
  const headFile = values.get("--head-file");
  if (baseFile !== undefined || headFile !== undefined) {
    if (baseFile === undefined || headFile === undefined)
      throw new UsageError("review needs both --base-file <before.puml> and --head-file <after.puml>");
    if (values.has("--base") || values.has("--head"))
      throw new UsageError("--base-file and --head-file cannot be combined with --base or --head");
    if (positionals.length > 0)
      throw new UsageError(
        `review takes no file arguments (got "${positionals[0]}"); name the files with --base-file and --head-file`,
      );
    for (const [option, value] of [
      ["--base-file", baseFile],
      ["--head-file", headFile],
    ] as const) {
      if (value === "-") throw new UsageError(`${option}: standard input is not supported; name a file`);
      if (value.trim() === "" || value.includes("\0")) throw new UsageError(`${option} needs a file name`);
    }
    if (parseOpenInApp(values) !== undefined)
      throw new UsageError("the open-link options need a Git comparison (--base); they do not apply to two files");
    return { command: "review", base: baseFile, baseFile, headFile, format, strict, ignore };
  }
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
    ...openFields(parseOpenInApp(values)),
  };
}
