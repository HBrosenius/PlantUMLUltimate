/**
 * Whether `value` is an older source this editor already reported, with a newer one still waiting to be shown.
 * Consumes `emitted` up to `value`; a value the editor never reported is external, so the list is cleared.
 */
export function isStaleEcho(emitted: string[], value: string): boolean {
  const index = emitted.indexOf(value);
  if (index < 0) {
    emitted.length = 0;
    return false;
  }
  const stale = index < emitted.length - 1;
  emitted.splice(0, index + 1);
  return stale;
}
