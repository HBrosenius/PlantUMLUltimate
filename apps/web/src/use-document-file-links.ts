import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import {
  hasWritePermission,
  loadDocumentFileLinks,
  saveDocumentFileLinks,
  type DocumentFileLink,
} from "./document-file-links";
import type { FileSnapshot, WritableFileHandle } from "./file-service";
import { isPersistableDocument } from "./plaintext-exclusion";
import { workspaceRecoveryScope, type DocumentSnapshot } from "./workspace-storage";

type Options = {
  hydrated: boolean;
  fileHandles: MutableRefObject<Map<string, WritableFileHandle>>;
  fileSnapshots: MutableRefObject<Map<string, FileSnapshot>>;
  tabs: MutableRefObject<{ getDocument: (id: string) => DocumentSnapshot | undefined }>;
  follow: MutableRefObject<{ followingIds: () => string[]; resume: (id: string) => void }>;
  /** Tabs that were followed when their permission went. */
  wasFollowing: MutableRefObject<Set<string>>;
  markReconnect: (id: string, needed: boolean) => void;
  setInteractionMessage: (message: string) => void;
};

/** Keeps each tab's file link in browser storage, and gives a reloaded tab its files back. */
export function useDocumentFileLinks({
  hydrated,
  fileHandles,
  fileSnapshots,
  tabs,
  follow,
  wasFollowing,
  markReconnect,
  setInteractionMessage,
}: Options) {
  const linksRestored = useRef(false);

  const persistLinks = useCallback(() => {
    if (!linksRestored.current) return;
    const links = new Map<string, DocumentFileLink>();
    const followedIds = new Set(follow.current.followingIds());
    for (const [id, handle] of fileHandles.current) {
      const document = tabs.current.getDocument(id);
      // Nothing of a document that is kept out of browser storage, such as an encrypted one, is stored.
      if (!document || !isPersistableDocument(document)) continue;
      links.set(id, {
        handle,
        snapshot: fileSnapshots.current.get(id),
        following: followedIds.has(id) || wasFollowing.current.has(id),
      });
    }
    return saveDocumentFileLinks(workspaceRecoveryScope(), links);
  }, [fileHandles, fileSnapshots, follow, tabs, wasFollowing]);

  // A reloaded tab, such as one the browser discarded in the background, gets its files back.
  useEffect(() => {
    if (!hydrated || linksRestored.current) return;
    let cancelled = false;
    void loadDocumentFileLinks(workspaceRecoveryScope()).then(async (links) => {
      if (cancelled) return;
      const lapsed: string[] = [];
      for (const [id, link] of links) {
        const document = tabs.current.getDocument(id);
        if (!document || !isPersistableDocument(document) || fileHandles.current.has(id)) continue;
        fileHandles.current.set(id, link.handle);
        if (link.snapshot) fileSnapshots.current.set(id, link.snapshot);
        if (await hasWritePermission(link.handle)) {
          if (link.following) follow.current.resume(id);
        } else {
          if (link.following) wasFollowing.current.add(id);
          markReconnect(id, true);
          lapsed.push(document.fileName);
        }
      }
      linksRestored.current = true;
      if (lapsed.length > 0)
        setInteractionMessage(
          `${lapsed.join(", ")} ${lapsed.length === 1 ? "needs" : "need"} to be reconnected. Choose Reconnect to allow access.`,
        );
      void persistLinks();
    });
    return () => {
      cancelled = true;
    };
  }, [
    fileHandles,
    fileSnapshots,
    follow,
    hydrated,
    markReconnect,
    persistLinks,
    setInteractionMessage,
    tabs,
    wasFollowing,
  ]);

  useEffect(() => {
    if (!hydrated) return;
    const persistWhenLeaving = () => {
      if (document.visibilityState === "hidden") void persistLinks();
    };
    document.addEventListener("visibilitychange", persistWhenLeaving);
    const persistNow = () => void persistLinks();
    window.addEventListener("pagehide", persistNow);
    return () => {
      document.removeEventListener("visibilitychange", persistWhenLeaving);
      window.removeEventListener("pagehide", persistNow);
    };
  }, [hydrated, persistLinks]);
}
