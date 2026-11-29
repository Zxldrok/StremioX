import { createPublicKey, KeyObject } from "node:crypto";
import { MarketplaceValidationError } from "./errors.js";

const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function normalizeKeyId(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new MarketplaceValidationError(`${label} must be a string`);
  }
  const keyId = value.trim().toLowerCase();
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new MarketplaceValidationError(`${label} must be a lowercase key-id slug`);
  }
  return keyId;
}

export function normalizePublicKey(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new MarketplaceValidationError(`${label} must be a PEM-encoded Ed25519 public key`);
  }
  const pem = value.trim();
  let key: KeyObject;
  try {
    key = createPublicKey(pem);
  } catch {
    throw new MarketplaceValidationError(`${label} is not a valid public key`);
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new MarketplaceValidationError(`${label} must use Ed25519`);
  }
  if (pem.length > 2048) {
    throw new MarketplaceValidationError(`${label} exceeds 2048 characters`);
  }
  return pem;
}

export function normalizePublicKeys(value: unknown, label: string): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new MarketplaceValidationError(`${label} must be an object of keyId -> PEM key`);
  }
  const result: Record<string, string> = {};
  for (const [rawKeyId, rawKey] of Object.entries(value as Record<string, unknown>)) {
    const keyId = normalizeKeyId(rawKeyId, `${label} key id`);
    if (result[keyId] !== undefined) {
      throw new MarketplaceValidationError(`${label} contains duplicate key id: ${keyId}`);
    }
    result[keyId] = normalizePublicKey(rawKey, `${label}['${keyId}']`);
  }
  return result;
}
