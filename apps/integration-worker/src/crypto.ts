const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/") + padding);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function randomToken(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function tokenHash(value: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

async function encryptionKey(encoded: string): Promise<CryptoKey> {
  const raw = fromBase64Url(encoded);
  if (raw.byteLength !== 32) throw new Error("TOKEN_ENCRYPTION_KEY must be a base64url-encoded 32-byte key");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const CURRENT_VERSION = "v1";

/** Rows written before versioning are `<iv>.<ciphertext>` with no associated data. */
export function isLegacyCiphertext(value: string): boolean {
  return !value.startsWith(`${CURRENT_VERSION}.`);
}

/**
 * Encrypts as `v1.<iv>.<ciphertext>`. `rowId` (the session hash) is bound as AES-GCM additional data, so a
 * ciphertext copied to another row no longer decrypts. The version prefix lets the format or key rotate.
 */
export async function encryptJson(value: unknown, encodedKey: string, rowId: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(rowId) },
    await encryptionKey(encodedKey),
    encoder.encode(JSON.stringify(value)),
  );
  return `${CURRENT_VERSION}.${base64Url(iv)}.${base64Url(new Uint8Array(ciphertext))}`;
}

export async function decryptJson<T>(value: string, encodedKey: string, rowId: string): Promise<T> {
  const parts = value.split(".");
  let algorithm: AesGcmParams;
  let encodedCiphertext: string | undefined;
  if (parts[0] === CURRENT_VERSION && parts.length === 3) {
    if (!parts[1]) throw new Error("Invalid encrypted payload");
    algorithm = { name: "AES-GCM", iv: fromBase64Url(parts[1]), additionalData: encoder.encode(rowId) };
    encodedCiphertext = parts[2];
  } else if (parts.length === 2 && parts[0]) {
    // Legacy rows: no version prefix, no additional data. Re-encrypted in the current format on their next write.
    algorithm = { name: "AES-GCM", iv: fromBase64Url(parts[0]) };
    encodedCiphertext = parts[1];
  } else throw new Error("Invalid encrypted payload");
  if (!encodedCiphertext) throw new Error("Invalid encrypted payload");
  const plaintext = await crypto.subtle.decrypt(
    algorithm,
    await encryptionKey(encodedKey),
    fromBase64Url(encodedCiphertext),
  );
  return JSON.parse(decoder.decode(plaintext)) as T;
}
