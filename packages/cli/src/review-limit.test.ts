import { afterAll, expect, it, vi } from "vitest";
import { createFixtureRepo } from "./fixture-repo";
import { MAX_REVIEWED_FILES } from "./model";
import { runReview } from "./review";

// Reviewing 200 real files takes about 3 s alone and exceeds the 5 s default
// under a parallel run, so the cap is lowered for the behaviour test; the real
// value is pinned separately below.
vi.mock("./model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./model")>()),
  MAX_REVIEWED_FILES: 8,
}));

const repo = createFixtureRepo();
afterAll(() => repo.dispose());

it("keeps the production cap at 200 files", async () => {
  expect((await vi.importActual<typeof import("./model")>("./model")).MAX_REVIEWED_FILES).toBe(200);
});

it("reviews the first files in path order and lists the rest as not reviewed", async () => {
  const total = MAX_REVIEWED_FILES + 5;
  const name = (index: number) => `many/f${String(index).padStart(4, "0")}.puml`;
  for (let index = 0; index < total; index += 1) repo.write(name(index), `@startuml\nA -> B : hi ${index}\n@enduml\n`);
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "many");
  for (let index = 0; index < total; index += 1)
    repo.write(name(index), `@startuml\nA -> B : hi ${index} changed\n@enduml\n`);

  const result = await runReview({ root: repo.root, base: "HEAD", strict: false, ignore: true });
  const many = result.files.filter((file) => file.path.startsWith("many/"));
  expect(many).toHaveLength(total);
  expect(many.filter((file) => file.review.status === "reviewed")).toHaveLength(MAX_REVIEWED_FILES);
  const omitted = many.filter((file) => file.review.status === "not-reviewed");
  expect(omitted.map((file) => file.path)).toEqual(
    Array.from({ length: 5 }, (_, offset) => name(MAX_REVIEWED_FILES + offset)),
  );
  expect(omitted[0]!.review).toMatchObject({
    reason: "skipped",
    message: expect.stringContaining(`more than ${MAX_REVIEWED_FILES}`),
  });
  expect(result.findings.filter((finding) => finding.message.includes(`more than ${MAX_REVIEWED_FILES}`))).toHaveLength(
    5,
  );
});
