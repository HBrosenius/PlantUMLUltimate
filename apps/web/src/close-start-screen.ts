/**
 * A file opened from outside must not stay hidden behind the start screen. A screen holding typed text (a name, an AI
 * description) stays instead, because closing it would lose that text.
 */
export function closeStartScreen(close: (() => void) | undefined): void {
  const fields = document.querySelectorAll<HTMLInputElement>(".new-document-dialog :is(input:not([type]), textarea)");
  if (![...fields].some((field) => field.value.trim())) close?.();
}
