import type { PreparedRoom } from "./breakout";
import type { PollDraft } from "./polls";

export type Role = "host" | "cohost" | "participant";

/** waiting_host: rapat belum dimulai host. waiting: di waiting room. */
export type ParticipantStatus = "waiting_host" | "waiting" | "joined";

export type Feedback = "yes" | "no" | "slower" | "faster";

export type ShareKind = "screen" | "region" | "audio" | "video" | "camera" | "whiteboard";

export type RecordingState = "on" | "paused";

/** Hal yang dikerjakan mesin perekam di server. */
export type BroadcastKind = "recording" | "stream";

export interface ShareState {
  kind: ShareKind;
  paused: boolean;
  annotation: boolean;
  startedAt: number;
  /** Host membagikannya ke semua breakout room sekaligus. */
  toRooms: boolean;
}

export interface Participant {
  readonly id: string;
  /** Rahasia per tab browser; membuktikan identitas saat menyambung ulang. */
  readonly tabId: string;
  readonly deviceId: string;
  name: string;
  role: Role;
  isOwner: boolean;
  status: ParticipantStatus;
  /** Id breakout room tempatnya berada; null = ruang utama. */
  room: string | null;
  online: boolean;
  requestedAt: number;
  joinedAt: number | null;
  mic: boolean;
  cam: boolean;
  /** Kameranya mengirim avatar, bukan gambar orang. */
  avatar: boolean;
  /** Foto profil, tampil saat kameranya mati. Hanya ada selama rapat; `id` berganti tiap kali fotonya diganti. */
  photo: { id: string; jpeg: string } | null;
  /** Izin perorangan saat peserta umumnya dilarang unmute / menyalakan video. */
  micGranted: boolean;
  camGranted: boolean;
  /** Host mematikan video peserta ini; tetap terkunci sampai host memintanya menyala. */
  videoBlocked: boolean;
  canMultiPin: boolean;
  handRaisedAt: number | null;
  feedback: Feedback | null;
  share: ShareState | null;
  /** Sedang merekam di komputernya sendiri. */
  recording: RecordingState | null;
  canRecord: boolean;
  hostKeyAttempts: number;
}

/** Kepada siapa peserta biasa boleh mengirim chat. */
export type ChatPolicy = "none" | "hosts" | "everyone" | "direct";
export type ImmersiveScene = "none" | "auditorium" | "classroom" | "cafe";

export interface SessionSettings {
  locked: boolean;
  waitingRoom: boolean;
  muteOnEntry: boolean;
  allowUnmute: boolean;
  allowVideo: boolean;
  allowRename: boolean;
  allowReactions: boolean;
  allowAnnotate: boolean;
  allowPhotos: boolean;
  captions: boolean;
  chat: ChatPolicy;
  shareWho: "hosts" | "all";
  shareMode: "single" | "multiple";
  shareTakeover: "hosts" | "all";
  immersive: ImmersiveScene;
}

export interface MediaPermissions {
  mic: boolean;
  cam: boolean;
  share: boolean;
}

export type ChatTarget =
  | { kind: "everyone" }
  | { kind: "hosts" }
  | { kind: "direct"; id: string; name: string };

export interface ChatFile {
  id: string;
  name: string;
  size: number;
  type: string;
}

export interface ChatMessage {
  id: string;
  fromId: string;
  fromName: string;
  to: ChatTarget;
  text: string;
  file: ChatFile | null;
  replyTo: { id: string; fromName: string; text: string } | null;
  sentAt: number;
  editedAt: number | null;
  deleted: boolean;
  reactions: Record<string, string[]>;
}

export type AnnotationTool =
  | "pen"
  | "highlighter"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "text";

export interface AnnotationShape {
  id: string;
  authorId: string;
  tool: AnnotationTool;
  color: string;
  width: number;
  /** Koordinat ternormalisasi 0..1 terhadap gambar yang dibagikan. */
  points: [number, number][];
  text?: string;
}

/** Potongan ucapan; `final` false berarti masih bisa berubah. */
export interface Caption {
  id: string;
  name: string;
  text: string;
  language: string;
  final: boolean;
}

export interface AttendanceEntry {
  participantId: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
  leftAt: number | null;
}

/** Bahan rapat yang bertahan setelah rapat berakhir. */
export interface MeetingMaterials {
  polls: PollDraft[];
  breakout: PreparedRoom[];
  whiteboard: AnnotationShape[];
}

export type AnnotationChange =
  | { op: "reset"; shapes: AnnotationShape[] }
  | { op: "add"; shape: AnnotationShape }
  | { op: "remove"; ids: string[] };

export type LeaveReason = "left" | "removed" | "denied" | "ended" | "timeout" | "time_limit";

export type SessionEvent =
  | { type: "admitted"; participantId: string }
  | { type: "moved_to_waiting"; participantId: string; fromRoom: string | null }
  | { type: "moved_room"; participantId: string; fromRoom: string | null }
  | {
      type: "left";
      participantId: string;
      name: string;
      reason: LeaveReason;
      wasJoined: boolean;
      room: string | null;
    }
  | { type: "muted_by_host"; participantId: string }
  | { type: "video_stopped_by_host"; participantId: string }
  | { type: "ask_unmute"; participantId: string }
  | { type: "ask_start_video"; participantId: string }
  | { type: "share_stopped"; participantId: string; byName: string }
  | { type: "role_changed"; participantId: string; role: Role }
  | { type: "waiting_joined"; name: string }
  | { type: "waiting_message"; text: string }
  | { type: "reaction"; participantId: string; emoji: string }
  | { type: "chat"; message: ChatMessage; audience: string[] }
  | { type: "annotation"; sharerId: string; change: AnnotationChange }
  | { type: "breakout_broadcast"; fromName: string; text: string }
  | { type: "breakout_help"; name: string; roomId: string; roomName: string }
  | { type: "record_request"; participantId: string; name: string }
  | { type: "record_denied"; participantId: string }
  | { type: "broadcast_failed"; what: BroadcastKind; detail: string }
  | { type: "caption"; participantId: string; caption: Caption }
  | { type: "ended"; reason: "ended" | "time_limit" };
