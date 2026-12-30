import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DEFAULT_MEETING_OPTIONS, Meeting } from "../../src/domain/meeting/meeting";
import {
  PostgresAccountRepository,
  PostgresLoginSessionRepository,
} from "../../src/infrastructure/postgres/account-repositories";
import { migrate } from "../../src/infrastructure/postgres/database";
import { PostgresMeetingRepository } from "../../src/infrastructure/postgres/meeting-repository";
import { migrations } from "../../src/infrastructure/postgres/migrations";

const SERVER = process.env.TEST_DATABASE_URL ?? "postgres://asway:asway-local-development-only@127.0.0.1:5433/asway";
/** Setiap kali dijalankan memakai database baru, jadi data pengembangan tidak tersentuh. */
const NAME = `asway_test_${randomUUID().replaceAll("-", "")}`;
const admin = new Pool({ connectionString: SERVER });
let database: Pool;
let directory: string;

const LEGACY = {
  code: "11111111111",
  topic: "Rapat lama",
  kind: "scheduled",
  passcode: "abc",
  hostKey: "123456",
  ownerToken: "bukti-lama",
  createdAt: 1_700_000_000_123,
  schedule: { startsAt: 1_800_000_000_000, durationMinutes: 60, timeZone: "Asia/Jakarta", recurrence: "weekly" },
  options: { waitingRoom: true },
};

const newAccount = async (email = `${randomUUID()}@contoh.test`) => {
  const account = { id: randomUUID(), email, name: "Sari", createdAt: 1_700_000_000_456 };
  return { account, added: await new PostgresAccountRepository(database).add(account, "sandi-teracak") };
};

beforeAll(async () => {
  await admin.query(`create database ${NAME}`);
  const url = new URL(SERVER);
  url.pathname = NAME;
  database = new Pool({ connectionString: url.toString() });
  directory = await mkdtemp(join(tmpdir(), "asway-db-"));
  await writeFile(join(directory, "meetings.json"), JSON.stringify({ [LEGACY.code]: LEGACY }));
  // Beberapa server yang menyala bersamaan tidak boleh saling mengganggu.
  await Promise.all([1, 2, 3].map(() => migrate(database, migrations(directory))));
});

afterAll(async () => {
  await database?.end();
  await admin.query(`drop database if exists ${NAME}`);
  await admin.end();
  await rm(directory, { recursive: true, force: true });
});

it("memindahkan rapat dari meetings.json sekali saja", async () => {
  const meetings = new PostgresMeetingRepository(database);
  const { ownerToken, ...rest } = LEGACY;
  expect((await meetings.find(LEGACY.code))!.props).toEqual({
    ...rest,
    options: { ...DEFAULT_MEETING_OPTIONS, waitingRoom: true },
    ownerId: null,
    claimToken: ownerToken,
  });
  await meetings.delete(LEGACY.code);
  await migrate(database, migrations(directory));
  expect(await meetings.find(LEGACY.code)).toBeNull();
});

it("migrasi yang gagal tidak meninggalkan perubahan setengah jalan", async () => {
  const broken = {
    name: "999-rusak",
    run: async (client: { query(sql: string): Promise<unknown> }) => {
      await client.query("create table setengah_jadi (id int)");
      await client.query("bukan sql");
    },
  };
  await expect(migrate(database, [broken])).rejects.toThrow();
  const { rows } = await database.query("select to_regclass('setengah_jadi') as found");
  expect(rows[0].found).toBeNull();
});

it("satu email hanya bisa didaftarkan sekali, walau bersamaan", async () => {
  const results = await Promise.all(Array.from({ length: 8 }, () => newAccount("sama@contoh.test")));
  expect(results.filter(({ added }) => added)).toHaveLength(1);
  const found = await new PostgresAccountRepository(database).findByEmail("sama@contoh.test");
  expect(found).toEqual({ account: results.find(({ added }) => added)!.account, passwordHash: "sandi-teracak" });
});

it("login berlaku sampai kedaluwarsa atau dihapus, dan yang kedaluwarsa dibuang", async () => {
  const sessions = new PostgresLoginSessionRepository(database);
  const { account } = await newAccount();
  await sessions.add({ tokenDigest: "satu", accountId: account.id, createdAt: 1000, expiresAt: 2000 });
  expect(await sessions.findAccount("satu", 1999)).toEqual(account);
  expect(await sessions.findAccount("satu", 2000)).toBeNull();
  await sessions.add({ tokenDigest: "dua", accountId: account.id, createdAt: 3000, expiresAt: 4000 });
  const { rows } = await database.query("select token_digest from login_sessions");
  expect(rows).toEqual([{ token_digest: "dua" }]);
  await sessions.delete("dua");
  expect(await sessions.findAccount("dua", 3500)).toBeNull();
});

it("rapat tersimpan utuh, bisa diubah, dan hanya terdaftar pada pemiliknya", async () => {
  const meetings = new PostgresMeetingRepository(database);
  const [{ account: sari }, { account: budi }] = [await newAccount(), await newAccount()];
  const meeting = new Meeting({
    code: "22222222222",
    topic: "Rapat ‘kutip’; drop table meetings; --",
    kind: "instant",
    passcode: "",
    hostKey: "123456",
    ownerId: sari.id,
    claimToken: null,
    createdAt: 1_700_000_000_789,
    schedule: null,
    options: { ...DEFAULT_MEETING_OPTIONS, joinBeforeHostMinutes: 10 },
  });
  await meetings.save(meeting);
  expect((await meetings.find(meeting.code))!.props).toEqual(meeting.props);
  await meetings.save(meeting.with({ topic: "Baru" }));
  expect((await meetings.listByOwner(sari.id)).map(({ props }) => props.topic)).toEqual(["Baru"]);
  expect(await meetings.listByOwner(budi.id)).toEqual([]);
});
