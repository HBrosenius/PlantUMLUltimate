import { parseOpenLinkFragment, withoutOpenLink, type OpenLinkResult } from "@plantuml-studio/review-core";

let taken: OpenLinkResult | undefined | null = null;

/**
 * An "Open in PlantUML Ultimate" link (B6 R7) arrives as a URL fragment: `#open=github&repo=...&ref=...&path=...`.
 * It is read once, when the app starts, and then taken out of the address bar so a reload does not open it again.
 * Anything else in the fragment (a collaboration link) is left alone. The result is `undefined` when the address
 * holds no open link; a malformed one comes back as `{ ok: false, message }` to show.
 */
export function takeOpenLink(): OpenLinkResult | undefined {
  if (taken !== null) return taken;
  taken = undefined;
  if (typeof window === "undefined") return taken;
  taken = parseOpenLinkFragment(window.location.hash);
  if (taken) window.history.replaceState(window.history.state, "", withoutOpenLink(window.location.href));
  return taken;
}

/** For tests: forget what `takeOpenLink` read. */
export function resetOpenLinkForTests() {
  taken = null;
}
