import { useEffect, useRef, useState } from "react";
import type { OpenLinkResult, OpenLinkTarget } from "@plantuml-studio/review-core";
import { useDialogFocus } from "../../use-dialog-focus";
import { createOrigin } from "./git-origin";
import { describeGitError, gitLabTarget, GITHUB_TARGET, wordingFor } from "./git-hosts";
import { useGitProvider } from "./git-clients";
import { GitProviderError } from "./git-provider";
import type { OpenedFromGit } from "./OpenFromGitDialog";
import { DEFAULT_GITLAB_SERVER } from "./gitlab-settings";

/** The local file path caps source at 500 kB; files from a Git host are held to the same limit once decoded. */
const MAX_SOURCE_LENGTH = 500_000;

/** GitHub: `owner/repo`. GitLab: the namespace (`group/subgroup`) and the project, as the provider client expects. */
function splitRepo(repo: string): { owner: string; name: string } {
  const cut = repo.lastIndexOf("/");
  return { owner: repo.slice(0, cut), name: repo.slice(cut + 1) };
}

/**
 * Opens the file an "Open in PlantUML Ultimate" link names, with the token the person saved in Settings for that
 * host. The link carries no token. With no token the dialog explains how to connect (and carries on once one is
 * saved); a malformed link is explained and nothing is fetched.
 */
export function OpenFromLinkDialog({
  result,
  onOpen,
  onClose,
  onOpenSettings,
  fetchImpl,
}: {
  result: OpenLinkResult;
  onOpen(opened: OpenedFromGit): Promise<void>;
  onClose(): void;
  onOpenSettings(provider: OpenLinkTarget["provider"]): void;
  fetchImpl?: typeof fetch;
}) {
  const dialog = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  useDialogFocus(dialog, () => {
    if (!busy) onClose();
  });
  return (
    <div className="modal-backdrop">
      <form
        ref={dialog}
        className="document-settings-dialog open-work-dialog github-open-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Open from review link"
        onSubmit={(event) => event.preventDefault()}
      >
        <header>
          <h2>Open from review link</h2>
        </header>
        {result.ok ? (
          <LinkedFile
            target={result.target}
            onOpen={onOpen}
            onClose={onClose}
            onOpenSettings={onOpenSettings}
            onBusy={setBusy}
            fetchImpl={fetchImpl}
          />
        ) : (
          <>
            <p role="alert">{result.message}</p>
            <p>Nothing was opened. Copy the link again from the review comment, or open the file from File → Open.</p>
          </>
        )}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            {result.ok ? "Cancel" : "Close"}
          </button>
        </footer>
      </form>
    </div>
  );
}

function LinkedFile({
  target,
  onOpen,
  onClose,
  onOpenSettings,
  onBusy,
  fetchImpl,
}: {
  target: OpenLinkTarget;
  onOpen(opened: OpenedFromGit): Promise<void>;
  onClose(): void;
  onOpenSettings(provider: OpenLinkTarget["provider"]): void;
  onBusy(busy: boolean): void;
  fetchImpl: typeof fetch | undefined;
}) {
  const words = wordingFor(target.provider);
  const host = target.provider === "gitlab" ? gitLabTarget(target.host ?? DEFAULT_GITLAB_SERVER) : GITHUB_TARGET;
  const { ready, provider: client } = useGitProvider(host, fetchImpl);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    if (!client) return;
    let current = true;
    setOpening(true);
    onBusy(true);
    setError("");
    const { owner, name } = splitRepo(target.repo);
    void (async () => {
      try {
        const file = await client.getFile(owner, name, target.ref, target.path);
        if (file.content.length > MAX_SOURCE_LENGTH)
          throw new GitProviderError("too-large", `${file.path} is larger than the 500 kB the editor opens.`);
        const origin = createOrigin(client.info, {
          owner,
          repo: name,
          ref: target.ref,
          path: file.path,
          version: file.version,
          blob: file.blob,
          htmlUrl: client.fileUrl(owner, name, target.ref, file.path),
        });
        if (!current) return;
        await onOpenRef.current({ source: file.content, fileName: file.name, origin });
        if (current) onClose();
      } catch (failure) {
        if (!current) return;
        setError(describeGitError(failure, words.name));
        setOpening(false);
        onBusy(false);
      }
    })();
    return () => {
      current = false;
    };
    // The target is fixed for the dialog's life; the client changes when a token is added or removed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  return (
    <>
      <dl className="open-link-target">
        <dt>Host</dt>
        <dd>{target.provider === "gitlab" ? (target.host ?? DEFAULT_GITLAB_SERVER) : "GitHub"}</dd>
        <dt>{wordingFor(target.provider).repository === "project" ? "Project" : "Repository"}</dt>
        <dd>{target.repo}</dd>
        <dt>Branch</dt>
        <dd>{target.ref}</dd>
        <dt>File</dt>
        <dd>{target.path}</dd>
      </dl>
      {!ready ? (
        <p role="status">Checking for a saved token…</p>
      ) : !client ? (
        <>
          <p>
            To open this file, connect {words.name}: {words.tokenAdvice.read}. It stays in this browser, and the link
            itself never carries a token. This dialog carries on once a token is saved.
          </p>
          <button type="button" onClick={() => onOpenSettings(target.provider)}>
            Open Settings → {words.name}
          </button>
        </>
      ) : null}
      {opening && <p role="status">Opening…</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
