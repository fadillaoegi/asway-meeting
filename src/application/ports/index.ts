import type { MediaCredentials, MeetingReport, ServerMessage, UploadedFile } from "../../contracts";
import type { Account } from "../../domain/account/account";
import type { Meeting } from "../../domain/meeting/meeting";
import type { MeetingSession } from "../../domain/session/meeting-session";
import type { Recording } from "../../domain/recording/recording";
import type { MediaPermissions, MeetingMaterials, Participant } from "../../domain/session/types";

export interface MeetingRepository {
  find(code: string): Promise<Meeting | null>;
  listByOwner(accountId: string): Promise<Meeting[]>;
  save(meeting: Meeting): Promise<void>;
  delete(code: string): Promise<void>;
}

export interface AccountRepository {
  findByEmail(email: string): Promise<{ account: Account; passwordHash: string } | null>;
  /** false = emailnya sudah dipakai. */
  add(account: Account, passwordHash: string): Promise<boolean>;
}

/** Satu browser yang sedang masuk. */
export interface LoginSession {
  tokenDigest: string;
  accountId: string;
  createdAt: number;
  expiresAt: number;
}

export interface LoginSessionRepository {
  add(session: LoginSession): Promise<void>;
  findAccount(tokenDigest: string, now: number): Promise<Account | null>;
  delete(tokenDigest: string): Promise<void>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export interface SecretTokens {
  /** Acak dan tidak bisa ditebak. */
  create(): string;
  /** Sidik jari yang aman disimpan; tidak bisa dikembalikan menjadi token. */
  digest(token: string): string;
}

/** Rapat yang sedang berlangsung beserta data pendampingnya. */
export interface LiveSession {
  session: MeetingSession;
  meeting: Meeting;
  /** Nama room di media server; unik per sesi agar token lama tidak berlaku di sesi baru. */
  room: string;
  endsAt: number | null;
  appliedPermissions: Map<string, MediaPermissions>;
  mediaQueue: Promise<void>;
  /** Tenggat rapat yang sudah dipasangi timer. */
  scheduledDeadline: number | null;
  /** Versi bahan rapat yang terakhir disimpan. */
  savedMaterials: number;
  /** Akses ke ruang media "share ke semua room" yang sudah diberikan, per peserta. */
  roomShare: Map<string, string>;
  /** Halaman perekam yang ikut menerima keadaan ruang utama, dengan kuncinya sebagai id. */
  observers: Map<string, Participant>;
}

export interface SessionStore {
  get(code: string): LiveSession | undefined;
  set(code: string, live: LiveSession): void;
  delete(code: string): void;
}

export interface MediaGateway {
  credentials(input: {
    room: string;
    participantId: string;
    name: string;
    permissions: MediaPermissions;
  }): Promise<MediaCredentials>;
  setPermissions(room: string, participantId: string, permissions: MediaPermissions): Promise<void>;
  mute(room: string, participantId: string, source: "mic" | "cam"): Promise<void>;
  disconnect(room: string, participantId: string): Promise<void>;
  closeRoom(room: string): Promise<void>;
}

export interface ExportStatus {
  state: "starting" | "running" | "stopping" | "complete" | "failed";
  file: { durationMs: number; bytes: number } | null;
  /** Berapa kali siaran mencoba menyambung ulang ke tujuannya. */
  retries: number;
}

/** Mesin perekam: membuka halaman perekam, lalu menyimpan atau menyiarkan yang terlihat di sana. */
export interface MediaExporter {
  /** `observer` adalah kunci halaman perekam. Mengembalikan id pekerjaan. */
  record(input: { room: string; observer: string; file: string }): Promise<string>;
  stream(input: { room: string; observer: string; address: string }): Promise<string>;
  stop(jobId: string): Promise<void>;
  /** Pekerjaan yang tidak dikenal tidak ada di hasilnya. */
  status(jobIds: string[]): Promise<Map<string, ExportStatus>>;
}

export interface RecordingRepository {
  find(id: string): Promise<Recording | null>;
  /** Kunci pemilik maupun kunci berbagi. */
  findByKey(key: string): Promise<Recording | null>;
  /** Terbaru lebih dulu. */
  listByMeeting(code: string): Promise<Recording[]>;
  listUnfinished(): Promise<Recording[]>;
  save(recording: Recording): Promise<void>;
  update(id: string, change: (recording: Recording) => void): Promise<void>;
  delete(id: string): Promise<void>;
}

/** `end` termasuk byte terakhir; null = sampai habis. `start` null berarti `end` byte terakhir. */
export interface ByteRange {
  start: number | null;
  end: number | null;
}

export interface RecordingFiles {
  /** null bila filenya tidak ada. `start` null pada hasil berarti rentangnya di luar isi file. */
  open(
    file: string,
    range: ByteRange | null,
  ): Promise<{ size: number; start: number | null; end: number; body: ReadableStream<Uint8Array> | null } | null>;
  delete(file: string): Promise<void>;
}

/** Saluran realtime ke tiap peserta. */
export interface ParticipantChannel {
  send(participantId: string, message: ServerMessage): void;
  close(participantId: string): void;
}

export interface FileStorage {
  save(file: { name: string; type: string; bytes: Uint8Array }): Promise<UploadedFile>;
  describe(id: string): Promise<UploadedFile | null>;
  read(id: string): Promise<{ file: UploadedFile; bytes: Uint8Array } | null>;
}

export type BackgroundType = "image/jpeg" | "video/mp4" | "video/quicktime" | "video/webm";

/** Gambar atau video latar unggahan. Tanpa `driveId`, filenya masih di disk server. */
export interface StoredBackground {
  id: string;
  type: BackgroundType;
  createdAt: number;
  driveId: string | null;
  /** Sudah dihapus pemiliknya, tinggal dibereskan di tempat penyimpanannya. */
  deleted: boolean;
}

export interface BackgroundRepository {
  find(id: string): Promise<StoredBackground | null>;
  list(): Promise<StoredBackground[]>;
  add(background: StoredBackground): Promise<void>;
  update(id: string, changes: Partial<Omit<StoredBackground, "id">>): Promise<void>;
  remove(id: string): Promise<void>;
}

/** File sementara di disk server. */
export interface LocalFiles {
  write(id: string, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<Uint8Array | null>;
  remove(id: string): Promise<void>;
}

/** Penyimpanan jauh, misalnya Google Drive. */
export interface RemoteDrive {
  upload(file: { name: string; type: string; bytes: Uint8Array }): Promise<string>;
  /** null = filenya tidak ada lagi. */
  download(fileId: string): Promise<Uint8Array | null>;
  remove(fileId: string): Promise<void>;
}

export interface Report {
  meetingCode: string;
  reporterName: string;
  reportedName: string | null;
  reason: string;
  detail: string;
  at: number;
}

export interface ReportRepository {
  add(report: Report): Promise<void>;
}

export interface MeetingReportRepository {
  add(report: MeetingReport): Promise<void>;
  listByMeeting(code: string): Promise<MeetingReport[]>;
}

/** Polling dan whiteboard milik sebuah rapat, dipakai lagi setiap kali rapatnya dimulai. */
export interface MaterialsRepository {
  find(code: string): Promise<MeetingMaterials>;
  save(code: string, changes: Partial<MeetingMaterials>): Promise<void>;
  delete(code: string): Promise<void>;
}

export interface IdGenerator {
  /** 0 <= n < 1 */
  random(): number;
  uuid(): string;
  digits(length: number): string;
  passcode(): string;
}

export interface Clock {
  now(): number;
}

export interface Scheduler {
  after(ms: number, task: () => void): void;
}

export interface Logger {
  error(message: string, error: unknown): void;
}
