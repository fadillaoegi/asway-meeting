import type { JoinPayload } from "../../contracts";
import { MeetingSession } from "../../domain/session/meeting-session";
import type { MeetingMaterials } from "../../domain/session/types";
import { DomainError } from "../../domain/shared/domain-error";
import type { Meeting } from "../../domain/meeting/meeting";
import type {
  Clock,
  IdGenerator,
  LiveSession,
  MaterialsRepository,
  MeetingRepository,
  Scheduler,
  SessionStore,
} from "../ports";
import type { SessionRunner } from "../session-runner";

/** Waktu bagi peserta yang koneksinya putus (atau me-refresh) untuk kembali. */
const RECONNECT_GRACE_MS = 12_000;

export interface MeetingLimits {
  maxParticipants: number;
  /** 0 = tanpa batas. */
  maxMinutes: number;
}

/** Masuk rapat dan menangani koneksi yang putus. */
export class AttendanceUseCase {
  constructor(
    private readonly meetings: MeetingRepository,
    private readonly sessions: SessionStore,
    private readonly materials: MaterialsRepository,
    private readonly runner: SessionRunner,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly scheduler: Scheduler,
    private readonly limits: MeetingLimits,
    /** Ada mesin perekam untuk rekaman cloud dan live streaming. */
    private readonly cloud: boolean,
  ) {}

  /** `onAccepted` dipanggil sebelum siaran pertama, agar saluran peserta sudah siap menerima. */
  async join(
    input: JoinPayload,
    accountId: string | null,
    onAccepted: (participantId: string) => void,
  ): Promise<void> {
    const meeting = await this.meetings.find(input.code);
    if (!meeting) throw new DomainError("not_found", "Meeting ID tidak ditemukan.");

    const isOwner = meeting.isOwnedBy(accountId);
    if (!isOwner) meeting.assertPasscode(input.passcode);

    const materials = await this.materials.find(input.code);
    // Tidak ada `await` setelah ini, agar dua orang yang masuk bersamaan tidak membuka dua sesi.
    const live = this.sessions.get(input.code) ?? this.open(meeting, materials);
    const now = this.clock.now();
    await this.runner.run(input.code, (session) => {
      const participant = session.join({
        id: this.ids.uuid(),
        tabId: input.tabId,
        deviceId: input.deviceId,
        name: input.name,
        isOwner,
        canJoinBeforeHost: meeting.canJoinBeforeHost(now),
        now,
      });
      this.startTimeLimit(live);
      onAccepted(participant.id);
    });
  }

  async disconnected(code: string, participantId: string): Promise<void> {
    if (!this.sessions.get(code)) return;
    await this.runner.run(code, (session) => session.disconnected(participantId));
    this.scheduler.after(RECONNECT_GRACE_MS, () => {
      if (!this.sessions.get(code)) return;
      void this.runner.run(code, (session) => session.dropIfOffline(participantId, this.clock.now()));
    });
  }

  private open(meeting: Meeting, materials: MeetingMaterials): LiveSession {
    const { hostKey, options } = meeting.props;
    const live: LiveSession = {
      session: new MeetingSession({
        code: meeting.code,
        hostKey,
        maxParticipants: this.limits.maxParticipants,
        waitingRoom: options.waitingRoom,
        muteOnEntry: options.muteOnEntry,
        e2ee: options.e2ee,
        cloud: this.cloud,
        materials,
      }),
      meeting,
      room: `${meeting.code}-${this.ids.uuid()}`,
      endsAt: null,
      appliedPermissions: new Map(),
      mediaQueue: Promise.resolve(),
      scheduledDeadline: null,
      savedMaterials: 0,
      roomShare: new Map(),
      observers: new Map(),
    };
    this.sessions.set(meeting.code, live);
    return live;
  }

  private startTimeLimit(live: LiveSession) {
    const { session } = live;
    if (!this.limits.maxMinutes || live.endsAt !== null || session.liveSince === null) return;
    const duration = this.limits.maxMinutes * 60_000;
    live.endsAt = session.liveSince + duration;
    this.scheduler.after(duration, () => {
      if (this.sessions.get(session.code) !== live) return;
      void this.runner.run(session.code, (current) => current.finish("time_limit", this.clock.now()));
    });
  }
}
