import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** How many of a person's most recent passwords can't be used again (the one in use counts as one of them). */
export const PASSWORD_HISTORY_SIZE = 5;

const KEY_LENGTH = 32;
const derive = (password: string, salt: Buffer): Promise<Buffer> =>
  new Promise((resolve, reject) => scrypt(password, salt, KEY_LENGTH, (err, key) => (err ? reject(err) : resolve(key))));

/** A salted one-way hash, as `salt:hash` in hex. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt)).toString("hex")}`;
}

export async function matchesHash(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, "hex");
  const got = await derive(password, Buffer.from(saltHex, "hex"));
  return want.length === got.length && timingSafeEqual(want, got);
}
