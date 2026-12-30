import { create } from "zustand";
import type { AnnotationChange, AnnotationShape, Caption, ChatMessage, CloseReason, SessionView } from "@/contracts";
import type { SettingsTab } from "@/client/settings/settings-dialog";

export type Phase = "prejoin" | "connecting" | "lobby" | "live" | "closed";
export type Layout = "speaker" | "gallery";
export type ShareLayout = "standard" | "side-speaker" | "side-gallery";

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "error";
}

export interface FloatingReaction {
  id: number;
  participantId: string;
  emoji: string;
}

export interface CaptionLine extends Caption {
  participantId: string;
  at: number;
  translated: { language: string; text: string } | null;
}

export type RoomDialog =
  | { kind: "rename" | "remove"; participantId: string }
  | { kind: "report"; participantId?: string }
  | { kind: "settings"; tab: SettingsTab }
  | { kind: "share" | "info" | "claim-host" | "assign-host" | "mute-all" | "suspend" | "message-waiting" }
  | { kind: "breakout" | "polls" | "transcript" | "interpretation" | "stream" };

export interface MeetingState {
  phase: Phase;
  view: SessionView | null;
  /** serverNow - Date.now() saat view diterima. */
  clockOffset: number;
  reconnecting: boolean;
  closeReason: CloseReason | null;
  error: string | null;

  chat: ChatMessage[];
  unread: number;
  annotations: Record<string, AnnotationShape[]>;
  reactions: FloatingReaction[];
  toasts: Toast[];
  prompt: "unmute" | "video" | null;
  waitingMessages: string[];

  /** Room yang diundangkan host dan belum dijawab. */
  breakoutInvite: string | null;
  breakoutHelp: { name: string; roomId: string; roomName: string } | null;
  recordRequests: { participantId: string; name: string }[];
  /** Pemberitahuan bahwa rapat direkam, sampai disetujui. */
  recordingConsent: boolean;
  /** Polling atau hasil yang jendelanya sudah ditutup, sebagai `id:status`. */
  dismissedPoll: string;
  captions: CaptionLine[];
  /** Saluran bahasa yang didengarkan; null = suara asli. */
  listenTo: string | null;
  muteOriginal: boolean;
  /** Kunci E2EE rapat ini, hanya ada di browser. */
  e2eeKey: string;
  undecryptable: boolean;

  mic: boolean;
  cam: boolean;
  /** Naik setiap kali track berubah, agar komponen membaca ulang MediaRoom. */
  mediaVersion: number;
  speaking: string[];
  /** Orang terakhir yang bicara selain diri sendiri. */
  activeSpeaker: string | null;
  audioBlocked: boolean;

  participantsOpen: boolean;
  chatOpen: boolean;
  chatTo: string;
  layout: Layout;
  shareLayout: ShareLayout;
  /** Pin hanya memengaruhi layar sendiri. */
  pinned: string[];
  viewedShare: string | null;
  dialog: RoomDialog | null;
}

export const initialMeetingState: MeetingState = {
  phase: "prejoin",
  view: null,
  clockOffset: 0,
  reconnecting: false,
  closeReason: null,
  error: null,
  chat: [],
  unread: 0,
  annotations: {},
  reactions: [],
  toasts: [],
  prompt: null,
  waitingMessages: [],
  breakoutInvite: null,
  breakoutHelp: null,
  recordRequests: [],
  recordingConsent: false,
  dismissedPoll: "",
  captions: [],
  listenTo: null,
  muteOriginal: false,
  e2eeKey: "",
  undecryptable: false,
  mic: false,
  cam: false,
  mediaVersion: 0,
  speaking: [],
  activeSpeaker: null,
  audioBlocked: false,
  participantsOpen: false,
  chatOpen: false,
  chatTo: "everyone",
  layout: "gallery",
  shareLayout: "side-speaker",
  pinned: [],
  viewedShare: null,
  dialog: null,
};

type Annotations = MeetingState["annotations"];

/** Anotasi hanya berlaku selama orangnya masih share. */
export const annotationsIn = (view: SessionView, annotations: Annotations): Annotations =>
  Object.fromEntries(
    Object.entries(annotations).filter(([id]) => view.participants.some((p) => p.id === id && p.share)),
  );

export function annotationsAfter(annotations: Annotations, sharerId: string, change: AnnotationChange): Annotations {
  const shapes = annotations[sharerId] ?? [];
  const next =
    change.op === "reset"
      ? change.shapes
      : change.op === "add"
        ? [...shapes, change.shape]
        : shapes.filter((shape) => !change.ids.includes(shape.id));
  return { ...annotations, [sharerId]: next };
}

export const createMeetingStore = () => create<MeetingState>()(() => initialMeetingState);
export type MeetingStore = ReturnType<typeof createMeetingStore>;
