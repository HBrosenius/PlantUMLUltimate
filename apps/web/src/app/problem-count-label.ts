/**
 * Errors and warnings are issues. Lines the visual editor keeps as written (includes, macros, skinparams) are not
 * wrong, so on their own they read as preserved lines; the same button opens both in the Issues panel.
 */
export function problemCountLabel(diagnostics: number, preserved: number): string {
  if (diagnostics > 0) return diagnostics === 1 ? "1 issue" : `${diagnostics} issues`;
  if (preserved > 0) return preserved === 1 ? "1 preserved line" : `${preserved} preserved lines`;
  return "No issues";
}
