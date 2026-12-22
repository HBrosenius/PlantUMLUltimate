import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "../../use-dialog-focus";
import { describeGitError, useHostTarget, wordingFor, type GitHostTarget } from "../git/git-hosts";
import { useGitProvider } from "../git/git-clients";
import type { GitProvider, GitProviderId } from "../git/git-provider";
import { GitRepositoryPicker, type GitRepositorySelection } from "../git/GitRepositoryPicker";
import type { GitTree } from "../git/git-workspace";

export interface OpenedRepository {
  target: GitHostTarget;
  owner: string;
  repo: string;
  branch: string;
  folder: string;
  tree: GitTree;
}

/** File > Open > Repository from GitHub or GitLab: repository, branch and an optional folder, then the file list. */
export function OpenRepositoryDialog({
  provider,
  onOpened,
  onClose,
  onOpenSettings,
  fetchImpl,
}: {
  provider: GitProviderId;
  onOpened(opened: OpenedRepository): void;
  onClose(): void;
  onOpenSettings(): void;
  fetchImpl?: typeof fetch;
}) {
  const dialog = useRef<HTMLFormElement>(null);
  const { target, servers, server, chooseServer } = useHostTarget(provider);
  const words = wordingFor(provider);
  const { ready, provider: client } = useGitProvider(target, fetchImpl);
  const [selection, setSelection] = useState<GitRepositorySelection>();
  const [folder, setFolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [partial, setPartial] = useState<OpenedRepository>();
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  useDialogFocus(dialog, onClose);

  function reset() {
    request.current?.abort();
    setBusy(false);
    setError("");
    setPartial(undefined);
  }

  async function list(api: GitProvider) {
    if (!selection || busy) return;
    reset();
    const abort = new AbortController();
    request.current = abort;
    setBusy(true);
    const { repo, branch } = selection;
    const chosen = folder.trim().replace(/^\/+|\/+$/g, "");
    try {
      const tree = await api.listTree(repo.owner, repo.name, branch, {
        folder: chosen || undefined,
        signal: abort.signal,
      });
      if (abort.signal.aborted) return;
      const opened = { target, owner: repo.owner, repo: repo.name, branch, folder: chosen, tree };
      setBusy(false);
      if (!tree.files.length && !tree.truncated) {
        setError(
          `There are no PlantUML files (.puml, .plantuml, .pu, .iuml, .wsd) ${chosen ? `in ${chosen} ` : ""}on ${branch}.` +
            (tree.skippedUnsafe ? ` ${tree.skippedUnsafe} were left out because their names are not safe to use.` : ""),
        );
      } else if (tree.truncated || tree.tooMany) setPartial(opened);
      else onOpened(opened);
    } catch (failure) {
      if (abort.signal.aborted) return;
      setBusy(false);
      setError(describeGitError(failure, words.name));
    }
  }

  return (
    <div className="modal-backdrop">
      <form
        ref={dialog}
        className="document-settings-dialog open-work-dialog github-open-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={`Open repository from ${words.name}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (client) void list(client);
        }}
      >
        <header>
          <h2>Open repository from {words.name}</h2>
        </header>
        {!ready ? (
          <p role="status">Checking for a saved token…</p>
        ) : !client ? (
          <>
            <p>
              To open files from {words.name}, {words.tokenAdvice.read}. It stays in this browser.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
            >
              Open Settings → {words.name}
            </button>
          </>
        ) : (
          <section className="document-settings-section" aria-label="Repository to open">
            {servers.length > 1 && (
              <label>
                GitLab server
                <select
                  value={server}
                  onChange={(event) => {
                    reset();
                    setSelection(undefined);
                    chooseServer(event.target.value);
                  }}
                >
                  {servers.map((item) => (
                    <option key={item} value={item}>
                      {new URL(item).host}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <GitRepositoryPicker
              key={server}
              client={client}
              busy={busy}
              onChange={(next) => {
                reset();
                setSelection(next);
              }}
            />
            <label>
              Folder (optional)
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="docs/diagrams"
                value={folder}
                disabled={busy}
                onChange={(event) => {
                  setFolder(event.target.value);
                  setError("");
                  setPartial(undefined);
                }}
              />
            </label>
            {busy && <p role="status">Listing files…</p>}
            {error && <p role="alert">{error}</p>}
            {partial && (
              <div role="alert">
                <p>
                  {partial.tree.tooMany
                    ? `There are more than ${partial.tree.files.length.toLocaleString("en-US")} PlantUML files here, so the rest would be missing.`
                    : `${words.name} did not list everything here, so files would be missing.`}{" "}
                  Enter a folder to open part of the {words.repository}.
                </p>
                {partial.tree.files.length > 0 && (
                  <button type="button" onClick={() => onOpened(partial)}>
                    Open the {partial.tree.files.length.toLocaleString("en-US")} listed files
                  </button>
                )}
              </div>
            )}
          </section>
        )}
        <footer>
          {client && (
            <button type="submit" disabled={busy || !selection}>
              Open repository
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </footer>
      </form>
    </div>
  );
}
