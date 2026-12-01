import type { Page } from "@playwright/test";

interface JournalDocument {
  id: string;
  source: string;
  dirty?: boolean;
  fileName?: string;
}

/**
 * Reads this browser tab's synchronous recovery journal from localStorage: the per-document records
 * (`recovery-doc.v1:<scope>:<id>`) listed by the session shell (`recovery.v7:<scope>`). The unscoped
 * legacy copy is only refreshed when the page is hidden or closed, so specs that watch edits land
 * must read this instead.
 */
export function readRecoveryJournal(page: Page): Promise<{ documents: JournalDocument[]; activeDocumentId: string }> {
  return page.evaluate(() => {
    const scope = history.state?.plantumlRecovery;
    const shell = JSON.parse(localStorage.getItem(`plantuml-studio.workspace.recovery.v7:${scope}`) ?? "null");
    if (!shell) return { documents: [], activeDocumentId: "" };
    const documents = (shell.documentIds as string[]).flatMap((id) => {
      const record = JSON.parse(
        localStorage.getItem(`plantuml-studio.workspace.recovery-doc.v1:${scope}:${id}`) ?? "null",
      );
      return record?.document ? [record.document] : [];
    });
    return { documents, activeDocumentId: shell.activeDocumentId as string };
  });
}
