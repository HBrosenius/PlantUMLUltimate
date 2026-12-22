// Inflating what a link carries, with a cap, so a short link cannot grow into something huge. Shared by the
// decoders of other tools' diagram links and of app links.

/** Decoded text above this is refused. Matches the import limit. */
export const MAX_DECODED_BYTES = 500_000;
/** Links longer than this are not read at all. */
export const MAX_LINK_LENGTH = 200_000;

export async function inflateCapped(
  bytes: Uint8Array,
  format: "deflate" | "deflate-raw",
  tooLarge: () => Error,
): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DECODED_BYTES) {
      void reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}
