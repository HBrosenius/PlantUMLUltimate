import type { MouseEvent } from "react";

const EDITOR = ".workspace .cm-content";
// Tried in turn: a selector list would return the preview that contains the diagram's tab stop.
const DIAGRAM = [
  // The one tab stop of a diagram that diagram-arrow-keys manages.
  ".workspace svg[aria-describedby='diagram-arrow-keys-help'] [tabindex='0']",
  ".workspace .diagram svg [tabindex]:not([tabindex='-1']), .workspace .preview-viewport, .workspace .preview",
];

/** Focuses the first match; a plain container is made programmatically focusable first. */
function focusSkipTarget(...selectors: string[]): boolean {
  const target = selectors.map((selector) => document.querySelector<HTMLElement>(selector)).find(Boolean);
  if (!target) return false;
  if (!target.hasAttribute("tabindex") && !/^(a|button|input|select|textarea)$/i.test(target.tagName))
    target.setAttribute("tabindex", "-1");
  target.focus();
  return true;
}

/** The page heading (visually hidden) and the skip links; the links show only while focused. */
export function PageHeadingAndSkipLinks({ title }: { title: string }) {
  const skip =
    (...selectors: string[]) =>
    (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      focusSkipTarget(...selectors);
    };
  return (
    <>
      <nav aria-label="Skip links" className="skip-links">
        <a className="skip-link" href="#editor" onClick={skip(EDITOR)}>
          Skip to editor
        </a>
        <a className="skip-link skip-link-diagram" href="#diagram" onClick={skip(...DIAGRAM)}>
          Skip to diagram
        </a>
      </nav>
      <h1 className="visually-hidden">{title}</h1>
    </>
  );
}
