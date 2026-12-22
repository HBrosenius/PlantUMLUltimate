import { useSyncExternalStore } from "react";

/**
 * The part of app links that is needed at first paint: taking a `#diagram=...` part out of the address, keeping it
 * until the viewer has been answered, and asking for a copy. Encoding, decoding and the dialogs load on demand.
 */

export const APP_LINK_KEY = "diagram=";
export const COPY_APP_LINK_EVENT = "plantuml-copy-app-link";

export interface AppLinkState {
  /** The link waiting to be shown; `id` grows so that a later link replaces an earlier one. */
  link: { payload: string; id: number } | undefined;
  /** "Edit a copy" was chosen, so the start screen is not wanted any more. */
  adopted: boolean;
}

let state: AppLinkState | undefined;
let startPayload: string | undefined;
let lastId = 0;
const listeners = new Set<() => void>();

/** The `diagram=` part of a fragment, and the address without it. Everything else in the fragment is kept. */
export function splitAppLink(address: string): { payload: string; rest: string } | undefined {
  const [before, ...after] = address.split("#");
  const parts = after.join("#").split("&");
  const own = (part: string) => part.startsWith(APP_LINK_KEY);
  const found = parts.filter(own).at(-1);
  if (found === undefined) return undefined;
  const kept = parts.filter((part) => !own(part)).join("&");
  return { payload: found.slice(APP_LINK_KEY.length), rest: before + (kept && `#${kept}`) };
}

function takeFromAddress(): string | undefined {
  const found = splitAppLink(window.location.href);
  if (!found) return undefined;
  window.history.replaceState(window.history.state, "", found.rest);
  return found.payload;
}

function read(): AppLinkState {
  if (!state) {
    startPayload = takeFromAddress();
    state = { link: startPayload === undefined ? undefined : { payload: startPayload, id: ++lastId }, adopted: false };
  }
  return state;
}

function set(next: AppLinkState) {
  state = next;
  for (const listener of [...listeners]) listener();
}

const open = (payload: string) => set({ ...read(), link: { payload, id: ++lastId } });

// Pasting a link into a tab that already shows the app only changes the fragment.
if (typeof window !== "undefined")
  window.addEventListener("hashchange", () => {
    read();
    const payload = takeFromAddress();
    if (payload !== undefined) open(payload);
  });

/** A link handed over by the operating system to the installed app's existing window. */
export function openLaunchedAppLink(address: string): void {
  const payload = splitAppLink(address)?.payload;
  read();
  // The launch that started the app names the address it was started with, which has been read already.
  if (payload !== undefined && payload !== startPayload) open(payload);
  startPayload = undefined;
}

export const closeAppLink = () => set({ ...read(), link: undefined });
export const adoptAppLink = () => set({ link: undefined, adopted: true });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useAppLink = () => useSyncExternalStore(subscribe, read);

/** Dispatched synchronously, so the listener still runs inside the click that the clipboard needs. */
export const requestAppLinkCopy = () => void window.dispatchEvent(new Event(COPY_APP_LINK_EVENT));

/** For tests: forget what was read. */
export function resetAppLinkForTests() {
  state = undefined;
  startPayload = undefined;
}
