import type { Pool, PoolClient } from "pg";
import type { MeetingRepository } from "../../application/ports";
import { DEFAULT_MEETING_OPTIONS, Meeting, type MeetingOptions, type MeetingProps } from "../../domain/meeting/meeting";

interface Row {
  code: string;
  owner_id: string | null;
  claim_token: string | null;
  topic: string;
  kind: MeetingProps["kind"];
  passcode: string;
  host_key: string;
  schedule: MeetingProps["schedule"];
  options: Partial<MeetingOptions>;
  created_at: Date;
}

const toMeeting = (row: Row) =>
  new Meeting({
    code: row.code,
    ownerId: row.owner_id,
    claimToken: row.claim_token,
    topic: row.topic,
    kind: row.kind,
    passcode: row.passcode,
    hostKey: row.host_key,
    schedule: row.schedule,
    // Rapat yang dibuat sebelum sebuah opsi ada memakai nilai bawaannya.
    options: { ...DEFAULT_MEETING_OPTIONS, ...row.options },
    createdAt: row.created_at.getTime(),
  });

export const saveMeeting = (database: Pool | PoolClient, props: MeetingProps) =>
  database.query(
    `insert into meetings
       (code, owner_id, claim_token, topic, kind, passcode, host_key, schedule, options, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     on conflict (code) do update set
       owner_id = excluded.owner_id, claim_token = excluded.claim_token, topic = excluded.topic,
       passcode = excluded.passcode, schedule = excluded.schedule, options = excluded.options`,
    [
      props.code,
      props.ownerId,
      props.claimToken,
      props.topic,
      props.kind,
      props.passcode,
      props.hostKey,
      props.schedule && JSON.stringify(props.schedule),
      JSON.stringify(props.options),
      new Date(props.createdAt),
    ],
  );

export class PostgresMeetingRepository implements MeetingRepository {
  constructor(private readonly pool: Pool) {}

  async find(code: string) {
    const { rows } = await this.pool.query<Row>("select * from meetings where code = $1", [code]);
    return rows.length ? toMeeting(rows[0]) : null;
  }
  async listByOwner(accountId: string) {
    const { rows } = await this.pool.query<Row>(
      "select * from meetings where owner_id = $1 order by created_at desc",
      [accountId],
    );
    return rows.map(toMeeting);
  }
  async save(meeting: Meeting) {
    await saveMeeting(this.pool, meeting.props);
  }
  async delete(code: string) {
    await this.pool.query("delete from meetings where code = $1", [code]);
  }
}
