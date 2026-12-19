// While a modal dialog is open, everything outside it is made `inert`, because `aria-modal` alone is not honoured
// uniformly: the page behind stays reachable by Tab, pointer and the virtual cursor in some browsers and screen readers.
// Dialogs are rendered inside the app root, so the root itself cannot be inert. Instead each ancestor's other children
// are, which leaves the dialog and its parents interactive. Holds are counted per element, so a dialog opened over
// another one inerts the first and gives it back when it closes.
const holds = new Map<Element, number>();
const skipped = new Set(["SCRIPT", "STYLE", "LINK", "TEMPLATE", "NOSCRIPT"]);

export function makeOutsideInert(modal: Element): () => void {
  const held: Element[] = [];
  for (let node: Element = modal; node.parentElement && node !== document.body; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (sibling === node || skipped.has(sibling.tagName)) continue;
      const count = holds.get(sibling) ?? 0;
      // An element that was already inert before any dialog (the app while presenting) is left alone.
      if (!count && sibling.hasAttribute("inert")) continue;
      holds.set(sibling, count + 1);
      sibling.setAttribute("inert", "");
      held.push(sibling);
    }
  }
  return () => {
    for (const element of held) {
      const count = (holds.get(element) ?? 1) - 1;
      if (count > 0) holds.set(element, count);
      else {
        holds.delete(element);
        element.removeAttribute("inert");
      }
    }
  };
}

/**
 * `<header>` and `<footer>` become banner and contentinfo landmarks inside a dialog in every engine, which duplicates the
 * page's own. They carry no role here (they only lay out the dialog), so drop it, now and for content added later.
 */
export function flattenDialogLandmarks(dialog: Element): () => void {
  const flatten = (root: Element) => {
    for (const element of root.querySelectorAll("header:not([role]), footer:not([role])"))
      element.setAttribute("role", "presentation");
  };
  flatten(dialog);
  const observer = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) if (node instanceof Element) flatten(node.parentElement ?? node);
  });
  observer.observe(dialog, { childList: true, subtree: true });
  return () => observer.disconnect();
}
