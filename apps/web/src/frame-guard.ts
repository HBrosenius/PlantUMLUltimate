/**
 * Clickjacking fallback. Production sends `frame-ancestors 'self'` from a Cloudflare response-header rule, which
 * is gone if the DNS proxy is turned off (a meta CSP cannot set it). This runs before the app mounts: when any
 * ancestor frame is not same-origin, the app does not start and the visitor gets a link to open it on its own.
 * The app's own frames (the renderer is a `srcdoc` iframe that never loads the app) and top-level pages are
 * unaffected.
 */

/** True when this window is framed and some ancestor is not same-origin (reading a cross-origin parent throws). */
export function isFramedByOtherOrigin(win: Window): boolean {
  try {
    let current: Window = win;
    while (current.parent !== current) {
      const parent = current.parent;
      if (parent.location.origin !== win.location.origin) return true;
      current = parent;
    }
    return false;
  } catch {
    return true;
  }
}

export function showFramedNotice(doc: Document, address: string): void {
  const container = doc.createElement("main");
  container.setAttribute("data-testid", "framed-notice");
  Object.assign(container.style, { font: "16px/1.5 system-ui, sans-serif", padding: "24px", maxWidth: "36em" });
  const text = doc.createElement("p");
  text.textContent = "For your security, PlantUML Ultimate does not run inside another site's page.";
  const link = doc.createElement("a");
  link.href = address;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Open PlantUML Ultimate in its own tab";
  container.append(text, link);
  doc.body.replaceChildren(container);
}

/** Returns true (after showing the notice) when the app must not start. */
export function blockIfFramed(win: Window = window): boolean {
  if (!isFramedByOtherOrigin(win)) return false;
  showFramedNotice(win.document, win.location.origin + "/");
  return true;
}
