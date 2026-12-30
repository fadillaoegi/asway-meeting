import type { AccountView, LoginPayload, RegisterPayload } from "../../contracts";
import { type Account, normalizeEmail, openAccount } from "../../domain/account/account";
import { DomainError } from "../../domain/shared/domain-error";
import type { AccountRepository, Clock, IdGenerator, LoginSessionRepository, PasswordHasher, SecretTokens } from "../ports";

export const LOGIN_DAYS = 30;
const LOGIN_MS = LOGIN_DAYS * 24 * 60 * 60_000;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60_000;

export interface SignedIn {
  account: AccountView;
  /** Rahasia untuk cookie; server hanya menyimpan sidik jarinya. */
  token: string;
}

const toView = ({ id, name, email }: Account): AccountView => ({ id, name, email });

/** Mendaftar, masuk, dan keluar. */
export class AccountsUseCase {
  private readonly attempts = new Map<string, { count: number; since: number }>();
  private decoy: Promise<string> | undefined;

  constructor(
    private readonly accounts: AccountRepository,
    private readonly sessions: LoginSessionRepository,
    private readonly passwords: PasswordHasher,
    private readonly tokens: SecretTokens,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async register({ password, ...input }: RegisterPayload): Promise<SignedIn> {
    const account = openAccount({ ...input, password, id: this.ids.uuid(), now: this.clock.now() });
    const added = await this.accounts.add(account, await this.passwords.hash(password));
    if (!added) throw new DomainError("invalid", "Email ini sudah terdaftar. Silakan masuk.");
    return this.signIn(account);
  }

  async login(input: LoginPayload): Promise<SignedIn> {
    const email = normalizeEmail(input.email);
    // Dicatat sebelum diperiksa, supaya banyak percobaan bersamaan tetap terhitung.
    this.countAttempt(email);
    const found = await this.accounts.findByEmail(email);
    // Email yang tidak terdaftar diperiksa selama yang terdaftar, supaya tidak bisa ditebak dari waktunya.
    const hash = found?.passwordHash ?? (await (this.decoy ??= this.passwords.hash(this.tokens.create())));
    const correct = await this.passwords.verify(input.password, hash);
    if (!found || !correct) throw new DomainError("unauthenticated", "Email atau password salah.");
    this.attempts.delete(email);
    return this.signIn(found.account);
  }

  async current(token: string | undefined): Promise<AccountView | null> {
    if (!token) return null;
    const account = await this.sessions.findAccount(this.tokens.digest(token), this.clock.now());
    return account && toView(account);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.sessions.delete(this.tokens.digest(token));
  }

  private async signIn(account: Account): Promise<SignedIn> {
    const token = this.tokens.create();
    const now = this.clock.now();
    await this.sessions.add({
      tokenDigest: this.tokens.digest(token),
      accountId: account.id,
      createdAt: now,
      expiresAt: now + LOGIN_MS,
    });
    return { account: toView(account), token };
  }

  private countAttempt(email: string) {
    const now = this.clock.now();
    for (const [key, { since }] of this.attempts) {
      if (now - since >= FAILURE_WINDOW_MS) this.attempts.delete(key);
    }
    const attempt = this.attempts.get(email) ?? { count: 0, since: now };
    if (attempt.count >= MAX_FAILURES) {
      throw new DomainError("too_many", "Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.");
    }
    this.attempts.set(email, { ...attempt, count: attempt.count + 1 });
  }
}
