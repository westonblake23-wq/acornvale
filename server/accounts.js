import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export function cleanPassword(raw) {
  if (typeof raw !== "string") return null;
  if (raw.length < 6 || raw.length > 72) return null;
  return raw;
}

/** Letters and digits, without 0/O/o or 1/I/l, so a temp password can be read aloud. */
export const TEMP_PASSWORD_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz";

export function generateTempPassword(length = 12, bytes = randomBytes(length)) {
  const alphabet = TEMP_PASSWORD_ALPHABET;
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function hashPassword(password, salt = randomBytes(16)) {
  const hash = scryptSync(password, salt, 32);
  return { passSalt: salt.toString("hex"), passHash: hash.toString("hex") };
}

export function verifyPassword(account, password) {
  if (!account?.passSalt || !account?.passHash || typeof password !== "string") return false;
  const next = scryptSync(password, Buffer.from(account.passSalt, "hex"), 32);
  const prev = Buffer.from(account.passHash, "hex");
  if (next.length !== prev.length) return false;
  return timingSafeEqual(next, prev);
}

export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

/** External hosts need TLS. Localhost and Render's private network do not. */
export function postgresSsl(connectionString) {
  let host = "";
  try {
    host = new URL(connectionString).hostname;
  } catch {
    return { rejectUnauthorized: false };
  }
  const bare = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    bare === "localhost"
    || bare === "127.0.0.1"
    || bare === "::1"
    || bare.endsWith(".internal")
    || !bare.includes(".")
  ) {
    return false;
  }
  return { rejectUnauthorized: false };
}
