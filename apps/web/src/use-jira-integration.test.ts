import { expect, it } from "vitest";
import { consumeJiraOAuthResult } from "./use-jira-integration";
import { jiraOAuthFailureMessage } from "./jira-client";

it("consumes Jira OAuth parameters without disturbing other URL state", () => {
  const result = consumeJiraOAuthResult("https://studio.example/app?view=split&jira=connected&jira_popup=1#room");
  expect(result.oauth).toEqual({ result: "connected", popup: true });
  expect(result.cleanUrl).toBe("https://studio.example/app?view=split#room");
});

it("leaves URLs without Jira OAuth results unchanged", () => {
  const url = "https://studio.example/app?view=split#room";
  expect(consumeJiraOAuthResult(url)).toEqual({ cleanUrl: url });
});

it("explains a rate-limited sign-in start and keeps the generic text for other failures", () => {
  expect(jiraOAuthFailureMessage("rate-limited")).toBe("Too many sign-in attempts, try again in a minute.");
  expect(jiraOAuthFailureMessage("error")).toBe("Jira authorization was not completed");
});
