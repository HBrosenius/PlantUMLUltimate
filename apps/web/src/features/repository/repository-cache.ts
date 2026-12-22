/** File contents read for the open repository, in memory only. A blob ID always means the same text. */
export const repositoryTexts = new Map<string, string>();

/** The host's guard and link for one path at one blob (GitLab's guard is not the blob ID). */
export const repositoryGuards = new Map<string, { version: string; htmlUrl: string }>();

export const guardKey = (path: string, blob: string) => `${blob} ${path}`;

export function clearRepositoryCache(): void {
  repositoryTexts.clear();
  repositoryGuards.clear();
}
