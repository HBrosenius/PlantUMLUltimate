/**
 * Canonical viewport widths, mirrored by the `max-width` media queries in styles/*.css (CSS custom properties cannot
 * be used inside @media, so the stylesheet repeats the literals; see the Breakpoints note at the token block in
 * styles/01-shell-and-collaboration.css). Change a value here and in the stylesheet together.
 */
export const BREAKPOINT_PHONE = 600;
export const BREAKPOINT_NARROW = 760;
export const BREAKPOINT_TABLET = 850;
export const BREAKPOINT_DESKTOP = 1100;

export const PHONE_QUERY = `(max-width: ${BREAKPOINT_PHONE}px)`;
export const TABLET_QUERY = `(max-width: ${BREAKPOINT_TABLET}px)`;
export const COMPACT_RIBBON_QUERY = `(max-width: ${BREAKPOINT_DESKTOP}px)`;
