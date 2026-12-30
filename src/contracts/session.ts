import { z } from "zod";
import type { BreakoutOptions, BreakoutRoom, BreakoutStatus } from "../domain/session/breakout";
import type { Interpreter } from "../domain/session/interpretation";
import { pollSchema } from "./meetings";
import type { CloudRecording, LiveStream } from "../domain/session/broadcast";
import type { PollQuestion, PollStatus, QuestionResult } from "../domain/session/polls";
import type {
  AnnotationChange,
  AnnotationShape,
  BroadcastKind,
  Caption,
  ChatMessage,
  Feedback,
  ParticipantStatus,
  RecordingState,
  Role,
  SessionSettings,
  ShareState,
} from "../domain/session/types";

export type * from "../domain/session/breakout";
export type * from "../domain/session/broadcast";
export type * from "../domain/session/interpretation";
export type * from "../domain/session/polls";
export type * from "../domain/session/types";

// Batas ini berlaku untuk semua pesan dari browser; server tidak memercayai klien.
const id = z.string().min(1).max(64);
const emoji = z.string().min(1).max(16);
const unit = z.number().min(-0.5).max(1.5);

export const joinSchema = z.object({
  code: z.string().regex(/^\d{10,11}$/),
  passcode: z.string().max(10).optional(),
  name: z.string().min(1).max(200),
  tabId: z.string().min(16).max(64),
  deviceId: z.string().min(16).max(64),
  ownerToken: z.string().max(100).optional(),
});
export type JoinPayload = z.infer<typeof joinSchema>;

const settingsSchema = z
  .object({
    locked: z.boolean(),
    waitingRoom: z.boolean(),
    muteOnEntry: z.boolean(),
    allowUnmute: z.boolean(),
    allowVideo: z.boolean(),
    allowRename: z.boolean(),
    allowReactions: z.boolean(),
    allowAnnotate: z.boolean(),
    allowPhotos: z.boolean(),
    captions: z.boolean(),
    chat: z.enum(["none", "hosts", "everyone", "direct"]),
    shareWho: z.enum(["hosts", "all"]),
    shareMode: z.enum(["single", "multiple"]),
    shareTakeover: z.enum(["hosts", "all"]),
    immersive: z.enum(["none", "auditorium", "classroom", "cafe"]),
  })
  .partial()
  .strict();

export const REPORT_REASONS = [
  "spam",
  "harassment",
  "inappropriate",
  "impersonation",
  "other",
] as const;

const command = <N extends string, S extends z.ZodRawShape>(name: N, shape: S) =>
  z.object({ name: z.literal(name), ...shape });

export const commandSchema = z.discriminatedUnion("name", [
  command("media_ready", {}),
  command("report_media", { mic: z.boolean(), cam: z.boolean(), avatar: z.boolean().optional() }),
  /** JPEG kecil dalam base64 ("/9j/" adalah awal setiap JPEG); null = kembali ke inisial. */
  command("set_photo", { jpeg: z.string().max(100_000).regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/).nullable() }),
  command("leave", { newHostId: id.optional() }),
  command("end", {}),

  command("admit", { ids: z.union([z.literal("all"), z.array(id).max(1000)]) }),
  command("send_to_waiting", { participantId: id }),
  command("message_waiting", { text: z.string().trim().min(1).max(1000) }),
  command("remove", { participantId: id }),
  command("report", {
    participantId: id.optional(),
    reason: z.enum(REPORT_REASONS),
    detail: z.string().max(2000),
  }),

  command("mute", { participantId: id }),
  command("mute_all", { allowUnmute: z.boolean() }),
  command("ask_unmute", { participantId: id }),
  command("ask_unmute_all", {}),
  command("stop_video", { participantId: id }),
  command("ask_start_video", { participantId: id }),

  command("make_host", { participantId: id }),
  command("set_cohost", { participantId: id, cohost: z.boolean() }),
  command("reclaim_host", {}),
  command("claim_host", { hostKey: z.string().max(10) }),
  command("allow_multi_pin", { participantId: id, allowed: z.boolean() }),
  command("rename", { participantId: id, newName: z.string().min(1).max(200) }),

  command("update_settings", { changes: settingsSchema }),
  command("suspend_activities", {}),
  command("spotlight", { participantId: id, mode: z.enum(["replace", "add", "remove"]) }),

  command("share_start", {
    kind: z.enum(["screen", "region", "audio", "video", "camera", "whiteboard"]),
    toRooms: z.boolean().optional(),
  }),
  command("share_stop", { participantId: id.optional() }),
  command("share_update", { paused: z.boolean().optional(), annotation: z.boolean().optional() }),
  command("annotate", {
    sharerId: id,
    shape: z.object({
      id,
      tool: z.enum(["pen", "highlighter", "line", "arrow", "rect", "ellipse", "text"]),
      color: z.string().regex(/^#[0-9a-f]{6}$/i),
      width: z.number().min(1).max(40),
      points: z.array(z.tuple([unit, unit])).min(1).max(2000),
      text: z.string().max(300).optional(),
    }),
  }),
  command("annotate_clear", {
    sharerId: id,
    scope: z.union([z.enum(["all", "mine"]), z.object({ id })]),
  }),

  command("chat_send", {
    to: z.union([z.enum(["everyone", "hosts"]), z.object({ participantId: id })]),
    text: z.string().max(4000),
    fileId: id.optional(),
    replyToId: id.optional(),
  }),
  command("chat_edit", { messageId: id, text: z.string().max(4000) }),
  command("chat_delete", { messageId: id }),
  command("chat_react", { messageId: id, emoji }),

  command("react", { emoji }),
  command("raise_hand", { raised: z.boolean() }),
  command("lower_hand", { participantId: id }),
  command("lower_all_hands", {}),
  command("breakout_create", {
    count: z.number().int().min(1).max(50),
    mode: z.enum(["auto", "manual", "choose", "prepared"]),
  }),
  command("breakout_options", {
    changes: z
      .object({
        allowChoose: z.boolean(),
        allowReturn: z.boolean(),
        autoMove: z.boolean(),
        durationMinutes: z.number().int().min(1).max(24 * 60).nullable(),
        countdownSeconds: z.number().int().min(0).max(120),
      })
      .partial()
      .strict(),
  }),
  command("breakout_room", {
    edit: z.discriminatedUnion("op", [
      z.object({ op: z.literal("add") }),
      z.object({ op: z.literal("rename"), roomId: id, name: z.string().max(64) }),
      z.object({ op: z.literal("remove"), roomId: id }),
    ]),
  }),
  command("breakout_assign", { participantId: id, roomId: id.nullable() }),
  command("breakout_open", {}),
  command("breakout_close", {}),
  command("breakout_join", { roomId: id }),
  command("breakout_return", {}),
  command("breakout_broadcast", { text: z.string().trim().min(1).max(1000) }),
  command("breakout_help", {}),

  command("poll_save", { poll: pollSchema }),
  command("poll_manage", {
    pollId: id,
    action: z.enum(["delete", "launch", "end", "share", "unshare"]),
  }),
  command("poll_submit", {
    pollId: id,
    answers: z.record(id, z.union([z.array(z.number().int().min(0).max(9)).max(10), z.string().max(1000)])),
  }),

  command("interpretation_set", {
    active: z.boolean(),
    interpreters: z
      .array(
        z.object({
          participantId: id,
          languages: z.tuple([z.string().min(2).max(20), z.string().min(2).max(20)]),
        }),
      )
      .max(20),
  }),
  command("interpretation_channel", { language: z.string().min(2).max(20) }),

  command("record_state", { state: z.enum(["on", "paused"]).nullable() }),
  command("record_request", {}),
  command("record_allow", { participantId: id, allowed: z.boolean() }),

  command("cloud_record", { action: z.enum(["start", "pause", "resume", "stop"]) }),
  command("stream_start", {
    url: z.string().trim().min(1).max(500),
    key: z.string().trim().min(1).max(500),
    watchUrl: z.url({ protocol: /^https?$/ }).max(500).nullable(),
  }),
  command("stream_stop", {}),

  command("caption", {
    id,
    text: z.string().trim().min(1).max(1000),
    language: z.string().max(20),
    final: z.boolean(),
  }),
  command("feedback", { value: z.enum(["yes", "no", "slower", "faster"]).nullable() }),
]);
export type SessionCommand = z.infer<typeof commandSchema>;

export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join"), id: z.number().int(), payload: joinSchema }),
  z.object({ type: z.literal("command"), id: z.number().int(), command: commandSchema }),
  /** Halaman perekam milik server: hanya menerima keadaan rapat. */
  z.object({ type: z.literal("observe"), id: z.number().int(), token: z.string().max(100) }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export interface ParticipantView {
  id: string;
  name: string;
  role: Role;
  isOwner: boolean;
  online: boolean;
  joinedAt: number;
  mic: boolean;
  cam: boolean;
  avatar: boolean;
  /** Id foto profil; null = tampilkan inisial. */
  photo: string | null;
  videoBlocked: boolean;
  canMultiPin: boolean;
  handRaisedAt: number | null;
  feedback: Feedback | null;
  share: ShareState | null;
  recording: RecordingState | null;
  canRecord: boolean;
  /** Saluran bahasa tempat penerjemah ini berbicara; null = terdengar oleh semua. */
  channel: string | null;
}

export interface InterpretationView {
  active: boolean;
  languages: string[];
  /** Hanya terisi untuk host dan co-host. */
  interpreters: Interpreter[];
  /** Pasangan bahasa bila Anda penerjemah. */
  mine: [string, string] | null;
}

export interface BreakoutPerson {
  id: string;
  name: string;
  isHost: boolean;
  assignedTo: string | null;
  room: string | null;
}

export interface BreakoutView {
  status: BreakoutStatus;
  options: BreakoutOptions;
  /** Untuk peserta biasa hanya berisi room yang boleh dimasukinya. */
  rooms: BreakoutRoom[];
  /** Untuk peserta biasa hanya terisi bila boleh memilih room. */
  people: BreakoutPerson[];
  current: BreakoutRoom | null;
  assigned: BreakoutRoom | null;
  /** Jumlah room yang disiapkan sebelum rapat; hanya untuk host. */
  prepared: number;
  endsAt: number | null;
  closesAt: number | null;
}

export interface PollView {
  id: string;
  title: string;
  anonymous: boolean;
  quiz: boolean;
  status: PollStatus;
  questions: PollQuestion[];
  answered: boolean;
  responses: number;
  /** null bila belum boleh dilihat. */
  results: QuestionResult[] | null;
  shared: boolean;
}

/** Keadaan rapat dari sudut pandang satu peserta. */
export interface SessionView {
  code: string;
  topic: string;
  selfId: string;
  status: ParticipantStatus;
  /** Untuk menghitung durasi tanpa bergantung pada jam perangkat peserta. */
  serverNow: number;
  liveSince: number | null;
  endsAt: number | null;
  settings: SessionSettings;
  /** Hanya yang seruangan; di breakout room berarti anggota room itu. */
  participants: ParticipantView[];
  /** Host bisa sedang berada di ruangan lain. */
  hostName: string | null;
  /** Hanya terisi untuk host dan co-host. */
  waiting: { id: string; name: string; photo: string | null }[];
  spotlight: string[];
  breakout: BreakoutView;
  /** Host di ruangan lain yang sedang share ke semua room. */
  roomShare: ParticipantView | null;
  polls: PollView[];
  interpretation: InterpretationView;
  e2ee: boolean;
  /** Rekaman ke cloud dan live streaming tersedia untuk rapat ini. */
  cloud: boolean;
  /** Hanya ruang utama yang direkam dan disiarkan; di breakout room bernilai null, kecuali untuk host. */
  recording: CloudRecording | null;
  stream: LiveStream | null;
  can: { unmute: boolean; startVideo: boolean; record: boolean };
  entry: { muted: boolean; videoOff: boolean };
  passcode: string;
  hostKey: string | null;
}

export interface MediaCredentials {
  /** Berubah saat berpindah ke atau dari breakout room. */
  room: string;
  url: string;
  token: string;
}

export type Notice =
  | { kind: "muted_by_host" }
  | { kind: "video_stopped_by_host" }
  | { kind: "ask_unmute" }
  | { kind: "ask_start_video" }
  | { kind: "share_stopped"; byName: string }
  | { kind: "moved_to_waiting" }
  | { kind: "role_changed"; role: Role }
  | { kind: "waiting_joined"; name: string }
  | { kind: "waiting_message"; text: string }
  | { kind: "breakout_broadcast"; fromName: string; text: string }
  | { kind: "breakout_help"; name: string; roomId: string; roomName: string }
  | { kind: "record_request"; participantId: string; name: string }
  | { kind: "record_denied" }
  | { kind: "broadcast_failed"; what: BroadcastKind; detail: string };

export type CloseReason =
  | "left"
  | "removed"
  | "denied"
  | "ended"
  | "timeout"
  | "time_limit"
  | "superseded";

export type ServerMessage =
  | { type: "ack"; id: number; ok: true }
  | { type: "ack"; id: number; ok: false; code: string; message: string }
  | { type: "state"; view: SessionView }
  /** Ruang media khusus untuk share ke semua room. */
  | { type: "room_share"; media: MediaCredentials; sharing: boolean }
  | {
      type: "admitted";
      media: MediaCredentials;
      chat: ChatMessage[];
      annotations: Record<string, AnnotationShape[]>;
    }
  /** Sambutan untuk halaman perekam, yang media-nya diatur mesin perekam. */
  | { type: "observing"; annotations: Record<string, AnnotationShape[]> }
  | { type: "notice"; notice: Notice }
  | { type: "reaction"; participantId: string; emoji: string }
  | { type: "chat"; message: ChatMessage }
  | { type: "caption"; participantId: string; caption: Caption }
  | { type: "annotation"; sharerId: string; change: AnnotationChange }
  | { type: "closed"; reason: CloseReason };

export const SOCKET_PATH = "/ws";
