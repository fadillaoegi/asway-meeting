import type {
  CreatedMeeting,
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

  async create(input: CreateMeetingPayload): Promise<CreatedMeeting> {
    const ownerToken = this.ids.uuid();
    const meeting = new Meeting({
      code: await this.freeCode(input.kind === "personal" ? PERSONAL_ID_LENGTH : MEETING_ID_LENGTH),
      topic: input.topic.trim(),
      kind: input.kind,
      passcode: input.passcode ?? this.ids.passcode(),
      hostKey: this.ids.digits(6),
      ownerToken,
      createdAt: this.clock.now(),
      schedule: input.schedule ?? null,
      options: { ...DEFAULT_MEETING_OPTIONS, ...input.options },
    });
    await this.meetings.save(meeting);
    return { meeting: this.toOwnedView(meeting), ownerToken };
  }

  async lookup(code: string): Promise<PublicMeetingView> {
    const meeting = await this.meetings.find(code);
    if (!meeting) throw new DomainError("not_found", "Meeting ID tidak ditemukan.");
    return {
      code: meeting.code,
      topic: meeting.props.topic,
      requiresPasscode: meeting.props.passcode !== "",
      e2ee: meeting.props.options.e2ee,
      live: this.isLive(code),
    };
  }

  /** Rapat yang sudah dihapus atau token-nya salah dilewati begitu saja. */
  async listOwned(keys: { code: string; ownerToken: string }[]): Promise<OwnedMeetingView[]> {
    const found = await Promise.all(
      keys.map(async ({ code, ownerToken }) => {
        const meeting = await this.meetings.find(code);
        return meeting?.isOwnedBy(ownerToken) ? this.toOwnedView(meeting) : null;
      }),
    );
    return found.filter((view) => view !== null);
  }

  async update(
    code: string,
    ownerToken: string | undefined,
    changes: UpdateMeetingPayload,
  ): Promise<OwnedMeetingView> {
    const meeting = (await this.owned(code, ownerToken)).with(changes);
    await this.meetings.save(meeting);
    return this.toOwnedView(meeting);
  }

  async delete(code: string, ownerToken: string | undefined): Promise<void> {
    await this.owned(code, ownerToken);
    if (this.isLive(code)) {
      throw new DomainError("invalid", "Rapat sedang berlangsung. Akhiri dulu sebelum dihapus.");
    }
    await this.recordings.deleteAll(code);
    await this.meetings.delete(code);
    await this.materials.delete(code);
  }

  async listReports(code: string, ownerToken: string | undefined): Promise<MeetingReport[]> {
    await this.owned(code, ownerToken);
    return this.reports.listByMeeting(code);
  }

  async preparation(code: string, ownerToken: string | undefined): Promise<MeetingPreparation> {
    await this.owned(code, ownerToken);
    const { polls, breakout } = await this.materials.find(code);
    return { polls, breakout };
  }

  async prepare(
    code: string,
    ownerToken: string | undefined,
    { polls, breakout }: Partial<MeetingPreparation>,
  ): Promise<MeetingPreparation> {
    await this.owned(code, ownerToken);
    // Sesi yang sudah terbuka memegang salinannya sendiri dan akan menimpa perubahan ini.
    if (this.sessions.get(code)) {
      throw new DomainError("invalid", "Rapat ini sedang dibuka. Atur dari dalam rapat.");
    }
    if (breakout) assertBreakoutPlan(breakout);
    await this.materials.save(code, {
      ...(polls && { polls: Polls.from(polls).drafts() }),
      ...(breakout && { breakout }),
    });
    return this.preparation(code, ownerToken);
  }

  private async owned(code: string, ownerToken: string | undefined): Promise<Meeting> {
    const meeting = await this.meetings.find(code);
    if (!meeting?.isOwnedBy(ownerToken)) {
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
