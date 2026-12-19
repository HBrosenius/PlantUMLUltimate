import type { MouseEvent } from "react";

const EDITOR = ".workspace .cm-content";
const DIAGRAM =
  ".workspace .diagram svg [tabindex]:not([tabindex='-1']), .workspace .preview-viewport, .workspace .preview";

/** Focuses the first match; a plain container is made programmatically focusable first. */
function focusSkipTarget(selector: string): boolean {
  const target = document.querySelector<HTMLElement>(selector);
  if (!target) return false;
  if (!target.hasAttribute("tabindex") && !/^(a|button|input|select|textarea)$/i.test(target.tagName))
    target.setAttribute("tabindex", "-1");
  target.focus();
  return true;
}

/** The page heading (visually hidden) and the skip links; the links show only while focused. */
export function PageHeadingAndSkipLinks({ title }: { title: string }) {
  const skip = (selector: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    focusSkipTarget(selector);
  };
  return (
    <>
      <nav aria-label="Skip links" className="skip-links">
        <a className="skip-link" href="#editor" onClick={skip(EDITOR)}>
          Skip to editor
        </a>
        <a className="skip-link skip-link-diagram" href="#diagram" onClick={skip(DIAGRAM)}>
          Skip to diagram
        </a>
      </nav>
      <h1 className="visually-hidden">{title}</h1>
    </>
  );
}
