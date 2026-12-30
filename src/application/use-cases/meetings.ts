import type {
  CreateMeetingPayload,
  MeetingPreparation,
  MeetingReport,
  OwnedMeetingView,
  PublicMeetingView,
  UpdateMeetingPayload,
} from "../../contracts";
import { DEFAULT_MEETING_OPTIONS, Meeting } from "../../domain/meeting/meeting";
import { nextOccurrence } from "../../domain/meeting/schedule";
import { assertBreakoutPlan } from "../../domain/session/breakout";
import { Polls } from "../../domain/session/polls";
import { DomainError } from "../../domain/shared/domain-error";
import type {
  Clock,
  IdGenerator,
  MaterialsRepository,
  MeetingReportRepository,
  MeetingRepository,
  SessionStore,
} from "../ports";
import type { RecordingsUseCase } from "./recordings";

const PERSONAL_ID_LENGTH = 10;
const MEETING_ID_LENGTH = 11;

/** Membuat dan mengelola undangan rapat. */
export class MeetingsUseCase {
  constructor(
    private readonly meetings: MeetingRepository,
    private readonly sessions: SessionStore,
    private readonly reports: MeetingReportRepository,
    private readonly materials: MaterialsRepository,
    private readonly recordings: Pick<RecordingsUseCase, "deleteAll">,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  /** Setiap akun hanya punya satu ruang pribadi; meminta lagi mengembalikan yang sudah ada. */
  async create(accountId: string, input: CreateMeetingPayload): Promise<OwnedMeetingView> {
    if (input.kind === "personal") {
      const owned = await this.meetings.listByOwner(accountId);
      const existing = owned.find(({ props }) => props.kind === "personal");
      if (existing) return this.toOwnedView(existing);
    }
    const meeting = new Meeting({
      code: await this.freeCode(input.kind === "personal" ? PERSONAL_ID_LENGTH : MEETING_ID_LENGTH),
      topic: input.topic.trim(),
      kind: input.kind,
      passcode: input.passcode ?? this.ids.passcode(),
      hostKey: this.ids.digits(6),
      ownerId: accountId,
      claimToken: null,
      createdAt: this.clock.now(),
      schedule: input.schedule ?? null,
      options: { ...DEFAULT_MEETING_OPTIONS, ...input.options },
    });
    await this.meetings.save(meeting);
    return this.toOwnedView(meeting);
  }

  async lookup(code: string, accountId: string | null): Promise<PublicMeetingView> {
    const meeting = await this.meetings.find(code);
    if (!meeting) throw new DomainError("not_found", "Meeting ID tidak ditemukan.");
    return {
      code: meeting.code,
      topic: meeting.props.topic,
      requiresPasscode: meeting.props.passcode !== "",
      e2ee: meeting.props.options.e2ee,
      live: this.isLive(code),
      viewer: meeting.isOwnedBy(accountId) ? "owner" : accountId ? "account" : "guest",
    };
  }

  async listOwned(accountId: string): Promise<OwnedMeetingView[]> {
    return (await this.meetings.listByOwner(accountId)).map((meeting) => this.toOwnedView(meeting));
  }

  /** Rapat yang sudah dihapus, sudah diambil, atau buktinya salah dilewati begitu saja. */
  async claim(accountId: string, keys: { code: string; ownerToken: string }[]): Promise<void> {
    for (const { code, ownerToken } of keys) {
      const claimed = (await this.meetings.find(code))?.claimedBy(accountId, ownerToken);
      if (claimed) await this.meetings.save(claimed);
    }
  }

  async update(
    code: string,
    accountId: string,
    changes: UpdateMeetingPayload,
  ): Promise<OwnedMeetingView> {
    const meeting = (await this.owned(code, accountId)).with(changes);
    await this.meetings.save(meeting);
    return this.toOwnedView(meeting);
  }

  async delete(code: string, accountId: string): Promise<void> {
    await this.owned(code, accountId);
    if (this.isLive(code)) {
      throw new DomainError("invalid", "Rapat sedang berlangsung. Akhiri dulu sebelum dihapus.");
    }
    await this.recordings.deleteAll(code);
    await this.meetings.delete(code);
    await this.materials.delete(code);
  }

  async listReports(code: string, accountId: string): Promise<MeetingReport[]> {
    await this.owned(code, accountId);
    return this.reports.listByMeeting(code);
  }

  async preparation(code: string, accountId: string): Promise<MeetingPreparation> {
    await this.owned(code, accountId);
    const { polls, breakout } = await this.materials.find(code);
    return { polls, breakout };
  }

  async prepare(
    code: string,
    accountId: string,
    { polls, breakout }: Partial<MeetingPreparation>,
  ): Promise<MeetingPreparation> {
    await this.owned(code, accountId);
    // Sesi yang sudah terbuka memegang salinannya sendiri dan akan menimpa perubahan ini.
    if (this.sessions.get(code)) {
      throw new DomainError("invalid", "Rapat ini sedang dibuka. Atur dari dalam rapat.");
    }
    if (breakout) assertBreakoutPlan(breakout);
    await this.materials.save(code, {
      ...(polls && { polls: Polls.from(polls).drafts() }),
      ...(breakout && { breakout }),
    });
    return this.preparation(code, accountId);
  }

  private async owned(code: string, accountId: string): Promise<Meeting> {
    const meeting = await this.meetings.find(code);
    if (!meeting?.isOwnedBy(accountId)) {
      throw new DomainError("not_found", "Rapat tidak ditemukan.");
    }
    return meeting;
  }

  private isLive(code: string): boolean {
    return (this.sessions.get(code)?.session.liveSince ?? null) !== null;
  }

  private async freeCode(length: number): Promise<string> {
    let code: string;
    do code = this.ids.digits(length);
    while (await this.meetings.find(code));
    return code;
  }

  private toOwnedView(meeting: Meeting): OwnedMeetingView {
    const { code, topic, kind, passcode, hostKey, schedule, options, createdAt } = meeting.props;
    return {
      code,
      topic,
      kind,
      passcode,
      hostKey,
      schedule,
      options,
      createdAt,
      nextStartsAt: schedule ? nextOccurrence(schedule, this.clock.now()) : null,
      live: this.isLive(code),
    };
  }
}
