import type { Pool } from "pg";
import type { AccountRepository, LoginSession, LoginSessionRepository } from "../../application/ports";
import type { Account } from "../../domain/account/account";

interface Row {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: Date;
}

const toAccount = ({ id, email, name, created_at }: Row): Account => ({
  id,
  email,
  name,
  createdAt: created_at.getTime(),
});

export class PostgresAccountRepository implements AccountRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmail(email: string) {
    const { rows } = await this.pool.query<Row>("select * from accounts where email = $1", [email]);
    return rows.length ? { account: toAccount(rows[0]), passwordHash: rows[0].password_hash } : null;
  }

  async add({ id, email, name, createdAt }: Account, passwordHash: string) {
    // Keputusan "sudah terdaftar" ada di database, jadi dua pendaftaran bersamaan tidak lolos berdua.
    const { rowCount } = await this.pool.query(
      `insert into accounts (id, email, name, password_hash, created_at)
       values ($1, $2, $3, $4, $5) on conflict (email) do nothing`,
      [id, email, name, passwordHash, new Date(createdAt)],
    );
    return rowCount === 1;
  }
}

export class PostgresLoginSessionRepository implements LoginSessionRepository {
  constructor(private readonly pool: Pool) {}

  async add({ tokenDigest, accountId, createdAt, expiresAt }: LoginSession) {
    // Sekalian membuang yang sudah kedaluwarsa, jadi tidak perlu tugas terjadwal.
    await this.pool.query("delete from login_sessions where expires_at <= $1", [new Date(createdAt)]);
    await this.pool.query(
      "insert into login_sessions (token_digest, account_id, created_at, expires_at) values ($1, $2, $3, $4)",
      [tokenDigest, accountId, new Date(createdAt), new Date(expiresAt)],
    );
  }

  async findAccount(tokenDigest: string, now: number) {
    const { rows } = await this.pool.query<Row>(
      `select accounts.* from login_sessions join accounts on accounts.id = account_id
       where token_digest = $1 and expires_at > $2`,
      [tokenDigest, new Date(now)],
    );
    return rows.length ? toAccount(rows[0]) : null;
  }

  async delete(tokenDigest: string) {
    await this.pool.query("delete from login_sessions where token_digest = $1", [tokenDigest]);
  }
}
