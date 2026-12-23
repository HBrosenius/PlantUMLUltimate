import { describe, expect, it } from "vitest";
import type { AiEditRequest } from "./prompt";
import { buildProviderBody } from "./provider";
import { AI_PROVIDER_IDS } from "./providers";

/**
 * The bodies of requests without an image, recorded before images were added. A change here changes what
 * every user sends, so it has to be meant.
 */
const REQUESTS: Record<string, AiEditRequest> = {
  edit: {
    kind: "sequence",
    source: "@startuml\nAlice -> Bob : Hi\n@enduml",
    selection: { startLine: 2, endLine: 2 },
    instruction: "Add a reply",
  },
  create: { kind: "state", source: "@startuml\n@enduml", instruction: "A door that locks", mode: "create" },
  material: {
    kind: "class",
    source: "@startuml\n@enduml",
    instruction: "",
    mode: "create",
    material: "CREATE TABLE users (id int primary key);",
    previousProblems: ["Line 2: unexpected text"],
  },
};

describe("request bodies without an image", () => {
  for (const provider of AI_PROVIDER_IDS)
    for (const [name, request] of Object.entries(REQUESTS))
      it(`stay exactly the same: ${provider}, ${name}`, () => {
        expect(JSON.stringify(buildProviderBody(provider, request, "a-model"))).toMatchSnapshot();
      });
});
