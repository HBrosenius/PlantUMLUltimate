import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson, isLegacyCiphertext } from "../src/crypto";
import { legacyEncrypt } from "./legacy-encrypt";

const KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("token encryption", () => {
  it("round-trips in the versioned format", async () => {
    const encrypted = await encryptJson({ a: 1 }, KEY, "hash-1");
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(isLegacyCiphertext(encrypted)).toBe(false);
    expect(await decryptJson(encrypted, KEY, "hash-1")).toEqual({ a: 1 });
  });

  it("fails when the ciphertext is moved to another row", async () => {
    const encrypted = await encryptJson({ a: 1 }, KEY, "hash-1");
    await expect(decryptJson(encrypted, KEY, "hash-2")).rejects.toThrow();
  });

  it("still decrypts legacy ciphertext, whatever row id is given", async () => {
    const legacy = await legacyEncrypt({ a: 2 });
    expect(isLegacyCiphertext(legacy)).toBe(true);
    expect(await decryptJson(legacy, KEY, "hash-1")).toEqual({ a: 2 });
  });

  it("rejects malformed payloads", async () => {
    await expect(decryptJson("v1.only", KEY, "h")).rejects.toThrow();
    await expect(decryptJson("nonsense", KEY, "h")).rejects.toThrow("Invalid encrypted payload");
  });
});
