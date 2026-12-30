import { DomainError } from "../shared/domain-error";
import { nextOccurrence, type Schedule } from "./schedule";

export type MeetingKind = "instant" | "scheduled" | "personal";

export interface MeetingOptions {
  waitingRoom: boolean;
  joinBeforeHost: boolean;
  /** Berapa menit sebelum jadwal peserta boleh masuk; null = kapan saja. */
  joinBeforeHostMinutes: number | null;
  muteOnEntry: boolean;
  hostVideo: boolean;
  participantVideo: boolean;
  /** Enkripsi ujung ke ujung. Kuncinya hanya dipegang peserta, tidak pernah sampai ke server. */
  e2ee: boolean;
}

export const DEFAULT_MEETING_OPTIONS: MeetingOptions = {
  waitingRoom: true,
  joinBeforeHost: false,
  joinBeforeHostMinutes: null,
  muteOnEntry: false,
  hostVideo: true,
  participantVideo: true,
  e2ee: false,
};

export interface MeetingProps {
  /** Meeting ID yang diketik peserta: 11 digit, atau 10 digit untuk Personal Meeting ID. */
  code: string;
  topic: string;
  kind: MeetingKind;
  passcode: string;
  /** 6 digit; dipakai untuk "Claim Host" dari dalam rapat. */
  hostKey: string;
  /** Akun pemilik; null = dibuat sebelum ada login dan belum diambil pembuatnya. */
  ownerId: string | null;
  /** Bukti pembuat rapat dari sebelum ada login, tersimpan di browsernya. */
  claimToken: string | null;
  createdAt: number;
  schedule: Schedule | null;
  options: MeetingOptions;
}

export type MeetingChanges = Partial<
  Pick<MeetingProps, "topic" | "passcode" | "schedule" | "options">
>;

const MAX_TOPIC = 200;

/** Definisi rapat (undangan). Keadaan saat rapat berlangsung ada di MeetingSession. */
export class Meeting {
  constructor(readonly props: MeetingProps) {
    if (!/^\d{10,11}$/.test(props.code)) {
      throw new DomainError("invalid", "Meeting ID harus 10 atau 11 digit.");
    }
    if (!props.topic.trim() || props.topic.length > MAX_TOPIC) {
      throw new DomainError("invalid", `Topik wajib diisi, maksimal ${MAX_TOPIC} karakter.`);
    }
    if (!/^[\w@*-]{0,10}$/.test(props.passcode)) {
      throw new DomainError("invalid", "Passcode maksimal 10 karakter: huruf, angka, atau @ * _ -");
    }
    if (!props.passcode && !props.options.waitingRoom) {
      throw new DomainError("invalid", "Rapat harus punya passcode atau waiting room.");
    }
  }

  get code() {
    return this.props.code;
  }

  isOwnedBy(accountId: string | null): boolean {
    return accountId !== null && accountId === this.props.ownerId;
  }

  /** Rapat dari sebelum ada login menjadi milik akun yang memegang buktinya; null = tidak berhak. */
  claimedBy(accountId: string, token: string): Meeting | null {
    const { ownerId, claimToken } = this.props;
    if (ownerId !== null || claimToken === null || claimToken !== token) return null;
    return new Meeting({ ...this.props, ownerId: accountId, claimToken: null });
  }

  assertPasscode(passcode: string | undefined): void {
    if (this.props.passcode && passcode !== this.props.passcode) {
      throw new DomainError("wrong_passcode", "Passcode salah. Silakan coba lagi.");
    }
  }

  canJoinBeforeHost(now: number): boolean {
    const { options, schedule } = this.props;
    if (!options.joinBeforeHost) return false;
    if (options.joinBeforeHostMinutes === null || !schedule) return true;
    const next = nextOccurrence(schedule, now);
    return next !== null && now >= next - options.joinBeforeHostMinutes * 60_000;
  }

  with(changes: MeetingChanges): Meeting {
    return new Meeting({ ...this.props, ...changes });
  }
}
