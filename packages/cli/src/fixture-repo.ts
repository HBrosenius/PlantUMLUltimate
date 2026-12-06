import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/**
 * The fixture repository for the CLI tests, built from scratch in a temporary directory (no nested `.git` is
 * committed). Tag `base` marks the first commit; `HEAD` (branch `main`) adds the known changes.
 */

const SEQUENCE_BASE = "@startuml\nAlice -> Backend: login(user, pass)\nBackend --> Alice: token\n@enduml\n";
const SEQUENCE_HEAD =
  "@startuml\nAlice -> Backend: login(user, pass)\nBackend --> Alice: token\nAlice -> Backend: logout()\n@enduml\n";

const GANTT_BASE = "@startgantt\nProject starts 2026-03-02\n[Design] lasts 3 days\n[Build] lasts 5 days\n@endgantt\n";
const GANTT_HEAD = "@startgantt\nProject starts 2026-03-02\n[Design] lasts 5 days\n[Build] lasts 5 days\n@endgantt\n";

const c4 = (database: string, relation: string) =>
  [
    "@startuml",
    "!include <C4/C4_Container>",
    'Person(user, "User")',
    'Container(web, "Web", "React")',
    'Container(api, "API", "Node")',
    `ContainerDb(db, "${database}", "Postgres")`,
    'Rel(user, web, "Uses")',
    `Rel(web, api, "${relation}")`,
    'Rel(api, db, "Reads")',
    "@enduml",
    "",
  ].join("\n");

const STATE_BASE = "@startuml\n[*] --> Idle\nIdle --> Running : start\nstate Running\n@enduml\n";
const STATE_HEAD =
  "@startuml\n[*] --> Idle\nIdle --> Running : start\nstate Running\nstate Paused\nRunning --> Paused : pause\n@enduml\n";

const CLASS_BASE = "@startuml\nclass User {\n  +id: Long\n}\nclass Order\nUser --> Order : places\n@enduml\n";
const CLASS_HEAD =
  "@startuml\nclass User {\n  +id: Long\n  +email: String\n}\nclass Order\nUser *-- Order : places\n@enduml\n";

const MINDMAP_BASE = "@startmindmap\n* Product\n** Research\n*** Interviews\n** Build\n*** Backend\n@endmindmap\n";
const MINDMAP_HEAD =
  "@startmindmap\n* Product\n** Research\n*** Interviews\n*** Survey\n** Build\n*** API\n@endmindmap\n";

const WORK_BASE = "@startwbs\n* Project\n** Design\n** Build\n*** Backend\n@endwbs\n";
const WORK_HEAD = "@startwbs\n* Project\n** Design\n*** Mockups\n** Build\n*** Backend\n@endwbs\n";

const RENAMED_BASE = [
  "@startuml",
  "Bob -> Carol: ping()",
  "Carol --> Bob: pong()",
  "Bob -> Carol: status()",
  "Carol --> Bob: ok",
  "Bob -> Carol: close()",
  "Carol --> Bob: closed",
  "@enduml",
  "",
].join("\n");
const RENAMED_HEAD = RENAMED_BASE.replace("@enduml", "Bob -> Carol: reopen()\n@enduml");

const USECASE_BASE = '@startuml\nactor User\nusecase "Log in" as UC1\nUser --> UC1\n@enduml\n';
const USECASE_HEAD =
  '@startuml\nactor User\nusecase "Log in" as UC1\nusecase "Log out" as UC2\nUser --> UC1\nUser --> UC2\n@enduml\n';

const ACTIVITY_BASE =
  "@startuml\nstart\n:Receive order;\nif (In stock?) then (yes)\n  :Ship order;\nendif\nstop\n@enduml\n";
const ACTIVITY_HEAD =
  "@startuml\nstart\n:Receive order;\nif (In stock?) then (yes)\n  :Ship order;\nelse (no)\n  :Notify customer;\nendif\nstop\n@enduml\n";

const REMOTE_INCLUDE = "@startuml\n!include https://example.com/shared.puml\nAlice -> Bob: hi\n@enduml\n";
const WBS = "@startwbs\n* Root\n** Child\n@endwbs\n";
const BAD_CLASS = "@startuml\nclass Order {\n  +id: String\n@enduml\n";

const hex = (character: string) => character.repeat(64);

/** A project manifest with two plantuml documents and one link between them. */
export function projectManifest(): string {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const locator = (symbolKey: string, character: string) => ({
    symbolKey,
    keyType: "alias",
    declarationHash: hex(character),
    sourceHash: hex(character),
    from: 0,
    to: 6,
  });
  return `${JSON.stringify(
    {
      format: "plantuml-ultimate-project",
      schemaVersion: 1,
      projectId: id(1),
      revisionId: id(2),
      name: "Fixture project",
      documents: [
        { id: id(10), path: "docs/wbs-a.puml", format: "plantuml" },
        { id: id(11), path: "docs/wbs-b.puml", format: "plantuml" },
      ],
      elements: [
        { id: id(20), documentId: id(10), kind: "wbs-node", locator: locator("root", "a") },
        { id: id(21), documentId: id(11), kind: "wbs-node", locator: locator("root", "b") },
      ],
      links: [{ id: id(30), kind: "relates", from: id(20), to: id(21) }],
    },
    null,
    2,
  )}\n`;
}

const BASE_FILES: Record<string, string> = {
  ".gitignore": "ignored/\n",
  "README.md": "# Fixture\n",
  "project.pumlproject": projectManifest(),
  "docs/sequence.puml": SEQUENCE_BASE,
  "docs/plan.puml": GANTT_BASE,
  "docs/containers.puml": c4("Database", "Calls"),
  "docs/states.puml": STATE_BASE,
  "docs/old-name.puml": RENAMED_BASE,
  "docs/classes.puml": CLASS_BASE,
  "docs/mindmap.puml": MINDMAP_BASE,
  "docs/work.puml": WORK_BASE,
  "docs/removed.puml": SEQUENCE_BASE,
  "docs/usecase.puml": USECASE_BASE,
  "docs/activity.puml": ACTIVITY_BASE,
  "docs/remote.puml": REMOTE_INCLUDE,
  "docs/wbs-a.puml": WBS,
  "docs/wbs-b.puml": WBS,
};

const HEAD_CHANGES: Record<string, string | null> = {
  "README.md": "# Fixture\n\nChanged, not a diagram.\n",
  "docs/sequence.puml": SEQUENCE_HEAD,
  "docs/plan.puml": GANTT_HEAD,
  "docs/containers.puml": c4("Primary database", "Requests"),
  "docs/states.puml": STATE_HEAD,
  "docs/usecase.puml": USECASE_HEAD,
  "docs/activity.puml": ACTIVITY_HEAD,
  "docs/classes.puml": CLASS_HEAD,
  "docs/mindmap.puml": MINDMAP_HEAD,
  "docs/work.puml": WORK_HEAD,
  "docs/removed.puml": null,
  "docs/wbs-b.puml": null,
  "docs/bad-class.puml": BAD_CLASS,
  "docs/my diagram.puml": "@startuml\nDave -> Eve: hello(name)\nEve --> Dave: greeting\n@enduml\n",
};

/** An empty global config, so the machine's own Git settings (signing, hooks, autocrlf) cannot change the fixture. */
const EMPTY_CONFIG = join(mkdtempSync(join(tmpdir(), "plantuml-ultimate-gitconfig-")), "config");
writeFileSync(EMPTY_CONFIG, "");

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("GIT_"))),
      GIT_CONFIG_GLOBAL: EMPTY_CONFIG,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Fixture",
      GIT_AUTHOR_EMAIL: "fixture@example.invalid",
      GIT_COMMITTER_NAME: "Fixture",
      GIT_COMMITTER_EMAIL: "fixture@example.invalid",
      GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z",
      GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
    },
  });
}

function write(root: string, path: string, content: string): void {
  const target = join(root, ...path.split("/"));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

export interface FixtureRepo {
  root: string;
  /** Run Git in the fixture, for tests that need an extra commit or file. */
  git(...args: string[]): string;
  write(path: string, content: string): void;
  dispose(): void;
}

function finish(root: string): FixtureRepo {
  return {
    root,
    git: (...args) => git(root, args),
    write: (path, content) => write(root, path, content),
    dispose: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** The fixture: tag `base`, then one commit with the known changes (`HEAD`). */
export function createFixtureRepo(): FixtureRepo {
  const root = mkdtempSync(join(tmpdir(), "plantuml-ultimate-fixture-"));
  git(root, ["init", "-q", "-b", "main"]);
  git(root, ["config", "core.autocrlf", "false"]);
  for (const [path, content] of Object.entries(BASE_FILES)) write(root, path, content);
  write(root, "ignored/skip.puml", BAD_CLASS);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "base"]);
  git(root, ["tag", "base"]);

  for (const [path, content] of Object.entries(HEAD_CHANGES)) {
    if (content === null) rmSync(join(root, ...path.split("/")));
    else write(root, path, content);
  }
  mkdirSync(join(root, "docs", "guides"), { recursive: true });
  rmSync(join(root, "docs", "old-name.puml"));
  write(root, "docs/guides/new-name.puml", RENAMED_HEAD);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", "changes"]);
  return finish(root);
}
