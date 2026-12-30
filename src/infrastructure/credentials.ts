import { createHash, randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from "node:crypto";
import type { PasswordHasher, SecretTokens } from "../application/ports";

// Anjuran OWASP untuk scrypt: N=2^15, r=8, p=3 (sekitar 32 MB per pemeriksaan).
const COST = { N: 2 ** 15, r: 8, p: 3 };
const KEY_BYTES = 32;

function derive(password: string, salt: Buffer, { N, r, p }: typeof COST): Promise<Buffer> {
  const options: ScryptOptions = { N, r, p, maxmem: 256 * N * r };
  return new Promise((resolve, reject) =>
    // Huruf beraksen bisa diketik dengan dua susunan berbeda; keduanya harus dianggap sama.
    scrypt(password.normalize("NFKC"), salt, KEY_BYTES, options, (error, key) => (error ? reject(error) : resolve(key))),
  );
}

/** Ongkosnya ikut disimpan, supaya bisa dinaikkan nanti tanpa mematikan password lama. */
export const scryptPasswords: PasswordHasher = {
  async hash(password) {
    const salt = randomBytes(16);
    const key = await derive(password, salt, COST);
    return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
  },
  async verify(password, hash) {
    const [, N, r, p, salt, key] = hash.split("$");
    const expected = Buffer.from(key, "base64url");
    const actual = await derive(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
    return timingSafeEqual(actual, expected);
  },
};

export const secretTokens: SecretTokens = {
  create: () => randomBytes(32).toString("base64url"),
  digest: (token) => createHash("sha256").update(token).digest("hex"),
};
