import { afterAll, expect, it } from "vitest";
import { createFixtureRepo } from "./fixture-repo";
import { MAX_REVIEWED_FILES } from "./model";
import { runReview } from "./review";

const repo = createFixtureRepo();
afterAll(() => repo.dispose());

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
  expect(omitted.map((file) => file.path)).toEqual([name(200), name(201), name(202), name(203), name(204)]);
  expect(omitted[0]!.review).toMatchObject({ reason: "skipped", message: expect.stringContaining("more than 200") });
  expect(result.findings.filter((finding) => finding.message.includes("more than 200"))).toHaveLength(5);
});
