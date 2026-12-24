/**
 * Whether a board draws only the title of each card (the default) or everything. One browser-wide choice, remembered.
 * Read at the moment a board is drawn, so the app, its exports and the headless renderer follow the same value.
 */
import { useSyncExternalStore } from "react";
import { storageGet, storageSet } from "../safe-storage";

export const BOARD_TITLES_KEY = "plantuml-ultimate.board-titles-only";
const listeners = new Set<() => void>();
/** Kept when the browser refuses to store, so the switch still works until the page is closed. */
let session: boolean | undefined;

/** True unless the person chose to see everything. */
export function boardTitlesOnly(): boolean {
  return session ?? storageGet(BOARD_TITLES_KEY) !== "all";
}

export function setBoardTitlesOnly(value: boolean): void {
  session = value;
  storageSet(BOARD_TITLES_KEY, value ? "titles" : "all");
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useBoardTitlesOnly = () => useSyncExternalStore(subscribe, boardTitlesOnly, () => true);
