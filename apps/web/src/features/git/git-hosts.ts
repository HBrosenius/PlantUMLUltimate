import { useEffect, useState, useSyncExternalStore } from "react";
import { originProvider, originServer, type GitOrigin } from "./git-origin";
import { GitProviderError, type GitProviderId } from "./git-provider";
import { DEFAULT_GITLAB_SERVER, getGitLabState, loadRememberedGitLabTokens, subscribeGitLab } from "./gitlab-settings";

/**
 * Which Git host a dialog talks to, and what that host is called. This module is in the main bundle, so it must
 * not import a client: getting one is `git-clients`, which is loaded on demand.
 */
export type GitHostTarget = { provider: "github" } | { provider: "gitlab"; server: string };

export const GITHUB_TARGET: GitHostTarget = { provider: "github" };

export const gitLabTarget = (server: string = DEFAULT_GITLAB_SERVER): GitHostTarget => ({ provider: "gitlab", server });

/** The host a tab's origin lives on. A record without a provider is GitHub. */
export const targetOfOrigin = (origin: GitOrigin): GitHostTarget =>
  originProvider(origin) === "gitlab" ? gitLabTarget(originServer(origin)) : GITHUB_TARGET;

export const targetKey = (target: GitHostTarget): string =>
  target.provider === "gitlab" ? `gitlab:${target.server}` : "github";

/** The words each host uses. Matches `GitProvider.info`, but is known before a token (and so a client) exists. */
export interface GitWording {
  id: GitProviderId;
  /** "GitHub" or "GitLab". */
  name: string;
  /** "pull request" or "merge request". */
  reviewName: string;
  /** "Pull request" or "Merge request". */
  reviewTitle: string;
  /** "#" or "!": how the host writes a request's number. */
  numberSign: string;
  /** "repository" or "project", and the plural. */
  repository: string;
  repositories: string;
  /** What kind of token to add, in a sentence. */
  tokenAdvice: { read: string; write: string };
}

const WORDING: Record<GitProviderId, GitWording> = {
  github: {
    id: "github",
    name: "GitHub",
    reviewName: "pull request",
    reviewTitle: "Pull request",
    numberSign: "#",
    repository: "repository",
    repositories: "repositories",
    tokenAdvice: {
      read: "add a fine-grained personal access token with read access to your repositories",
      write: "add a fine-grained personal access token with Contents and Pull requests set to Read and write",
    },
  },
  gitlab: {
    id: "gitlab",
    name: "GitLab",
    reviewName: "merge request",
    reviewTitle: "Merge request",
    numberSign: "!",
    repository: "project",
    repositories: "projects",
    tokenAdvice: {
      read: "add a GitLab token with the api scope (a project access token is the narrower choice)",
      write:
        "add a GitLab token with the api scope (a project access token with the Developer role is the narrower choice)",
    },
  },
};

export const wordingFor = (provider: GitProviderId): GitWording => WORDING[provider];

/** "PR #12" or "MR !12". */
export const reviewBadge = (provider: GitProviderId, number: number): string =>
  `${provider === "gitlab" ? "MR" : "PR"} ${WORDING[provider].numberSign}${number}`;

/** "pull request #12" or "merge request !12". */
export const reviewName = (provider: GitProviderId, number: number): string =>
  `${WORDING[provider].reviewName} ${WORDING[provider].numberSign}${number}`;

/**
 * The host a dialog works with. GitHub is one host; GitLab has a token per server, so the dialog uses the
 * server picked in it, else the one last used in Settings, else any server that has a token.
 */
export function useHostTarget(provider: GitProviderId): {
  target: GitHostTarget;
  /** Servers that have a GitLab token. Empty for GitHub. */
  servers: string[];
  server: string;
  chooseServer(server: string): void;
} {
  const gitLab = useSyncExternalStore(subscribeGitLab, getGitLabState);
  const [chosen, setChosen] = useState<string>();
  const server =
    chosen && gitLab.servers.includes(chosen)
      ? chosen
      : gitLab.servers.includes(gitLab.server)
        ? gitLab.server
        : (gitLab.servers[0] ?? DEFAULT_GITLAB_SERVER);
  return {
    target: provider === "gitlab" ? gitLabTarget(server) : GITHUB_TARGET,
    servers: provider === "gitlab" ? gitLab.servers : [],
    server,
    chooseServer: setChosen,
  };
}

/**
 * Which host a pasted file link belongs to: a github.com link is GitHub, and an https link in GitLab's
 * `<server>/<namespace>/<project>/-/blob/<ref>/<path>` form is GitLab on that server. Anything else is
 * undefined, so the dialog's own host reports that it is not a file link.
 */
export function detectLinkTarget(input: string): GitHostTarget | undefined {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  if (host === "github.com" || host === "www.github.com" || host === "raw.githubusercontent.com") return GITHUB_TARGET;
  if (url.protocol !== "https:" || url.username || url.password) return undefined;
  const parts = url.pathname.split("/").filter(Boolean);
  const dash = parts.indexOf("-");
  if (dash >= 2 && (parts[dash + 1] === "blob" || parts[dash + 1] === "raw")) return gitLabTarget(url.origin);
  return undefined;
}

/** The text for an error in a dialog: the provider's own message, or a generic one that names the host. */
export const describeGitError = (error: unknown, hostName: string): string =>
  error instanceof GitProviderError ? error.message : `Something went wrong while talking to ${hostName}.`;

/**
 * Whether a GitLab token is set (for any server), so the GitLab menu items and commands are shown. Also loads
 * the tokens remembered on this device once, at startup.
 */
export function useGitLabEnabled(): boolean {
  const state = useSyncExternalStore(subscribeGitLab, getGitLabState);
  useEffect(() => {
    void loadRememberedGitLabTokens();
  }, []);
  return state.servers.length > 0;
}
