import { beforeEach, describe, expect, it } from "vitest";
import type { AccountRepository, IdGenerator, LoginSession } from "../../src/application/ports";
import { AccountsUseCase, LOGIN_DAYS } from "../../src/application/use-cases/accounts";
import type { Account } from "../../src/domain/account/account";
import { DEFAULT_MEETING_OPTIONS, Meeting } from "../../src/domain/meeting/meeting";
import { scryptPasswords, secretTokens } from "../../src/infrastructure/credentials";
import { sessionCookie, sessionToken } from "../../src/server/session-cookie";

const DAY = 24 * 60 * 60_000;
const SARI = { name: " Sari  Dewi ", email: " Sari@Contoh.test ", password: "rahasia123" };

let now = 0;
let stored: Map<string, { account: Account; passwordHash: string }>;
let logins: Map<string, LoginSession>;
let accounts: AccountsUseCase;

beforeEach(() => {
  now = 1_000_000;
  stored = new Map();
  logins = new Map();
  const repository: AccountRepository = {
    findByEmail: async (email) => stored.get(email) ?? null,
    add: async (account, passwordHash) => {
      if (stored.has(account.email)) return false;
      stored.set(account.email, { account, passwordHash });
      return true;
    },
  };
  let ids = 0;
  accounts = new AccountsUseCase(
    repository,
    {
      add: async (session) => void logins.set(session.tokenDigest, session),
      delete: async (digest) => void logins.delete(digest),
      findAccount: async (digest, at) => {
        const login = logins.get(digest);
        if (!login || login.expiresAt <= at) return null;
        return [...stored.values()].find(({ account }) => account.id === login.accountId)!.account;
      },
    },
    // Tiruan cepat; scrypt diuji sendiri di bawah.
    { hash: async (password) => `h:${password}`, verify: async (password, hash) => hash === `h:${password}` },
    secretTokens,
    { uuid: () => `akun-${++ids}` } as IdGenerator,
    { now: () => now },
  );
});

describe("akun", () => {
  it("mendaftar langsung masuk, dan hanya sidik jari token yang disimpan", async () => {
    const { account, token } = await accounts.register(SARI);
    expect(account).toEqual({ id: "akun-1", name: "Sari Dewi", email: "sari@contoh.test" });
    expect(await accounts.current(token)).toEqual(account);
    expect(JSON.stringify([...logins])).not.toContain(token);
  });

  it("masuk tanpa membedakan huruf besar pada email, lalu keluar", async () => {
    await accounts.register(SARI);
    const { token } = await accounts.login({ email: "SARI@contoh.TEST", password: SARI.password });
    await accounts.logout(token);
    expect(await accounts.current(token)).toBeNull();
    expect(await accounts.current(undefined)).toBeNull();
    expect(await accounts.current("karangan")).toBeNull();
  });

  it("login berakhir sendiri", async () => {
    const { token } = await accounts.register(SARI);
    now += LOGIN_DAYS * DAY - 1;
    expect(await accounts.current(token)).not.toBeNull();
    now += 1;
    expect(await accounts.current(token)).toBeNull();
  });

  it("menolak data yang tidak layak dan email yang sudah dipakai", async () => {
    await expect(accounts.register({ ...SARI, email: "sari" })).rejects.toThrow("Alamat email tidak valid.");
    await expect(accounts.register({ ...SARI, name: "  " })).rejects.toThrow("Nama tidak boleh kosong.");
    await expect(accounts.register({ ...SARI, password: "pendek1" })).rejects.toThrow("Password harus 8 sampai 128");
    await accounts.register(SARI);
    await expect(accounts.register({ ...SARI, email: "SARI@contoh.test" })).rejects.toThrow("sudah terdaftar");
  });

  it("jawabannya sama untuk password salah dan email yang tidak terdaftar", async () => {
    await accounts.register(SARI);
    const wrong = accounts.login({ email: SARI.email, password: "salah" });
    const unknown = accounts.login({ email: "siapa@contoh.test", password: "salah" });
    await expect(wrong).rejects.toMatchObject({ code: "unauthenticated", message: "Email atau password salah." });
    await expect(unknown).rejects.toMatchObject({ code: "unauthenticated", message: "Email atau password salah." });
  });

  it("membatasi tebakan password, termasuk yang dikirim bersamaan", async () => {
    await accounts.register(SARI);
    const guesses = await Promise.allSettled(
      Array.from({ length: 30 }, (_, n) => accounts.login({ email: SARI.email, password: `tebakan${n}` })),
    );
    const codes = guesses.map((guess) => (guess.status === "rejected" ? guess.reason.code : "lolos"));
    expect(codes.filter((code) => code === "unauthenticated")).toHaveLength(10);
    expect(codes.filter((code) => code === "too_many")).toHaveLength(20);
    // Password yang benar pun ditahan, dan akun lain tidak ikut terkena.
    await expect(accounts.login(SARI)).rejects.toMatchObject({ code: "too_many" });
    await expect(accounts.register({ ...SARI, email: "budi@contoh.test" })).resolves.toBeDefined();
    now += 15 * 60_000;
    await expect(accounts.login(SARI)).resolves.toBeDefined();
  });
});

describe("password", () => {
  it("diacak berbeda setiap kali dan hanya cocok dengan yang benar", async () => {
    const [first, second] = await Promise.all([scryptPasswords.hash("kata sandi é"), scryptPasswords.hash("kata sandi é")]);
    expect(first).not.toBe(second);
    expect(first).not.toContain("kata");
    expect(await scryptPasswords.verify("kata sandi e\u0301", first)).toBe(true);
    expect(await scryptPasswords.verify("kata sandi e", first)).toBe(false);
  });
});

describe("cookie login", () => {
  it("tidak terbaca JavaScript, dan Secure hanya di HTTPS", () => {
    expect(sessionCookie("abc", { days: 1, secure: true })).toBe(
      "asway_session=abc; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax; Secure",
    );
    expect(sessionCookie("", { days: 1, secure: false })).toContain("Max-Age=0");
    expect(sessionToken("lain=1; asway_session=abc; x=2")).toBe("abc");
    expect(sessionToken("bukan_asway_session=abc")).toBeUndefined();
    expect(sessionToken(undefined)).toBeUndefined();
  });
});

describe("rapat dari sebelum ada login", () => {
  const meeting = new Meeting({
    code: "12345678901",
    topic: "Lama",
    kind: "instant",
    passcode: "abc",
    hostKey: "123456",
    ownerId: null,
    claimToken: "bukti",
    createdAt: 0,
    schedule: null,
    options: DEFAULT_MEETING_OPTIONS,
  });

  it("menjadi milik akun yang memegang buktinya, sekali saja", () => {
    expect(meeting.isOwnedBy(null)).toBe(false);
    expect(meeting.claimedBy("sari", "salah")).toBeNull();
    const claimed = meeting.claimedBy("sari", "bukti")!;
    expect(claimed.isOwnedBy("sari")).toBe(true);
    expect(claimed.isOwnedBy("budi")).toBe(false);
    expect(claimed.claimedBy("budi", "bukti")).toBeNull();
  });
});
