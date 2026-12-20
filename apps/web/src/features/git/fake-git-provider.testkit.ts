import { vi } from "vitest";
import {
  GitProviderError,
  type GitFile,
  type GitProvider,
  type GitPutChange,
  type GitProviderInfo,
  type GitRepository,
} from "./git-provider";

export const GITHUB_INFO: GitProviderInfo = {
  id: "github",
  name: "GitHub",
  reviewName: "pull request",
  server: "https://github.com",
};

export const REPO: GitRepository = {
  owner: "octo",
  name: "diagrams",
  fullName: "octo/diagrams",
  defaultBranch: "main",
  private: false,
  pushedAt: undefined,
  htmlUrl: "https://github.com/octo/diagrams",
};

/** A GitProvider whose every method is a spy; override what a test cares about. */
export function fakeGitProvider(overrides: Partial<Record<keyof GitProvider, unknown>> = {}) {
  const provider = {
    info: GITHUB_INFO,
    getUser: vi.fn(async () => ({ login: "octo", name: undefined })),
    listRepositories: vi.fn(async () => ({ items: [REPO], truncated: false })),
    listBranches: vi.fn(async () => ({ items: ["main", "dev"], truncated: false })),
    listFolder: vi.fn(async () => []),
    getFile: vi.fn(async (_owner: string, _repo: string, _ref: string, _path: string): Promise<GitFile> => {
      throw new GitProviderError("not-found", "Not found.", 404);
    }),
    getVersionText: vi.fn(async () => "@startuml\nA -> B\n@enduml\n"),
    getBranchHead: vi.fn(async () => "head-sha"),
    createBranch: vi.fn(async () => undefined),
    deleteBranch: vi.fn(async () => undefined),
    putFile: vi.fn(async (_owner: string, _repo: string, _change: GitPutChange) => ({ version: "new-sha" })),
    createReview: vi.fn(async () => ({
      number: 7,
      label: "#7",
      htmlUrl: "https://github.com/octo/diagrams/pull/7",
      state: "open",
      merged: false,
    })),
    getReview: vi.fn(),
    updateReview: vi.fn(),
    parseFileUrl: vi.fn(),
    fileUrl: vi.fn(
      (owner: string, repo: string, ref: string, path: string) =>
        `https://github.com/${owner}/${repo}/blob/${ref}/${path}`,
    ),
    openFileFromUrl: vi.fn(),
  };
  Object.assign(provider, overrides);
  return provider as unknown as GitProvider & typeof provider;
}
