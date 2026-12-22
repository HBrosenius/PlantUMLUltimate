import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createGitHubProvider, githubHasToken, loadGitHubToken, subscribeGitHubToken } from "../github/github-host";
import { targetKey, type GitHostTarget } from "./git-hosts";
import { GitProviderError, type GitProvider } from "./git-provider";
import { createGitLabClient } from "./gitlab-client";
import { getGitLabToken, gitLabHasToken, loadRememberedGitLabTokens, subscribeGitLab } from "./gitlab-settings";

/**
 * How to get a client for a Git host. The dialogs are written once against `GitProvider`; this is the only place
 * that knows which token store and which client a host needs. It pulls in both clients, so nothing in the main
 * bundle may import it statically: the lazy dialogs do, and an include read uses `import()`.
 */

function hasTokenFor(target: GitHostTarget): boolean {
  return target.provider === "gitlab" ? gitLabHasToken(target.server) : githubHasToken();
}

function loadTokenFor(target: GitHostTarget): Promise<void> {
  return target.provider === "gitlab" ? loadRememberedGitLabTokens() : loadGitHubToken();
}

function subscribeAny(listener: () => void): () => void {
  const github = subscribeGitHubToken(listener);
  const gitlab = subscribeGitLab(listener);
  return () => {
    github();
    gitlab();
  };
}

/** A client for the host, or undefined when there is no token for it. The token is read here and nowhere else. */
export function createProviderFor(target: GitHostTarget, fetchImpl?: typeof fetch): GitProvider | undefined {
  if (target.provider === "github") return createGitHubProvider(fetchImpl);
  const token = getGitLabToken(target.server);
  if (!token) return undefined;
  try {
    return createGitLabClient({ server: target.server, token, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  } catch {
    return undefined;
  }
}

/** Like `createProviderFor`, but loads a remembered token first and explains what is missing. */
export async function providerForTarget(target: GitHostTarget, fetchImpl?: typeof fetch): Promise<GitProvider> {
  await loadTokenFor(target);
  const provider = createProviderFor(target, fetchImpl);
  if (provider) return provider;
  throw new GitProviderError(
    "unauthorized",
    target.provider === "gitlab"
      ? `There is no GitLab token for ${new URL(target.server).host}. Add one in Settings → GitLab first.`
      : "There is no GitHub token. Add one in Settings → GitHub first.",
  );
}

/**
 * The client for a host, once any remembered token has been loaded. `provider` is undefined while there is no
 * token for exactly this host (for GitLab: for this server).
 */
export function useGitProvider(
  target: GitHostTarget,
  fetchImpl?: typeof fetch,
): { ready: boolean; provider: GitProvider | undefined } {
  const key = targetKey(target);
  const hasToken = useSyncExternalStore(subscribeAny, () => hasTokenFor(target));
  const [readyKey, setReadyKey] = useState<string>();
  useEffect(() => {
    let current = true;
    void loadTokenFor(target).then(() => {
      if (current) setReadyKey(key);
    });
    return () => {
      current = false;
    };
    // `target` is covered by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const provider = useMemo(
    () => (hasToken ? createProviderFor(target, fetchImpl) : undefined),
    // `target` is covered by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasToken, key, fetchImpl],
  );
  return { ready: readyKey === key, provider };
}
