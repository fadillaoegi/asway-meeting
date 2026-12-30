import path from "node:path";
import type { MeetingProps } from "../../domain/meeting/meeting";
import { JsonStore } from "../json-store";
import type { Migration } from "./database";
import { saveMeeting } from "./meeting-repository";

/** Hanya ditambah di ujung; yang sudah pernah dijalankan jangan diubah. */
export const migrations = (dataDirectory: string): Migration[] => [
  {
    name: "001-akun-dan-rapat",
    run: (client) =>
      client.query(`
        create table accounts (
          id uuid primary key,
          email text not null unique,
          name text not null,
          password_hash text not null,
          created_at timestamptz not null
        );
        create table login_sessions (
          token_digest text primary key,
          account_id uuid not null references accounts on delete cascade,
          created_at timestamptz not null,
          expires_at timestamptz not null
        );
        create index on login_sessions (account_id);
        create index on login_sessions (expires_at);
        create table meetings (
          code text primary key,
          owner_id uuid references accounts,
          -- Hanya untuk rapat dari sebelum ada login, sampai pembuatnya masuk dan mengambilnya.
          claim_token text,
          topic text not null,
          kind text not null check (kind in ('instant', 'scheduled', 'personal')),
          passcode text not null,
          host_key text not null,
          schedule jsonb,
          options jsonb not null,
          created_at timestamptz not null,
          check (owner_id is not null or claim_token is not null)
        );
        create index on meetings (owner_id);
      `),
  },
  {
    name: "002-rapat-dari-meetings-json",
    // File aslinya dibiarkan sebagai cadangan.
    async run(client) {
      type Stored = Omit<MeetingProps, "ownerId" | "claimToken"> & { ownerToken: string };
      const file = new JsonStore<Record<string, Stored>>(path.join(dataDirectory, "meetings.json"), {});
      for (const { ownerToken, ...props } of Object.values(await file.read())) {
        await saveMeeting(client, { ...props, ownerId: null, claimToken: ownerToken });
      }
    },
  },
];
