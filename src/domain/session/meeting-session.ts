import { DomainError } from "../shared/domain-error";
import { type BreakoutMode, type BreakoutOptions, BreakoutRooms } from "./breakout";
import { Broadcast, type StreamTarget } from "./broadcast";
import { Interpretation, type Interpreter } from "./interpretation";
import { type PollAnswer, type PollDraft, Polls } from "./polls";
import type {
  AnnotationShape,
  AttendanceEntry,
  BroadcastKind,
  Caption,
  ChatFile,
  ChatMessage,
  Feedback,
  LeaveReason,
  MediaPermissions,
  MeetingMaterials,
  Participant,
  RecordingState,
  Role,
  SessionEvent,
  SessionSettings,
  ShareKind,
} from "./types";

export const MAX_SPOTLIGHTS = 9;
const MAX_HOST_KEY_ATTEMPTS = 5;
const MAX_ANNOTATIONS = 2000;
const MAX_NAME = 64;

export interface SessionInit {
  code: string;
  hostKey: string;
  maxParticipants: number;
  waitingRoom: boolean;
  muteOnEntry: boolean;
  e2ee?: boolean;
  /** Server punya mesin perekam untuk rekaman cloud dan live streaming. */
  cloud?: boolean;
  materials?: MeetingMaterials;
}

export interface JoinInput {
  id: string;
  tabId: string;
  deviceId: string;
  name: string;
  /** Sudah dibuktikan lewat owner token. */
  isOwner: boolean;
  canJoinBeforeHost: boolean;
  now: number;
}

export type ChatDestination = "everyone" | "hosts" | { participantId: string };

interface StoredMessage {
  message: ChatMessage;
  audience: string[];
}

export function isPrivileged(p: Pick<Participant, "role">): boolean {
  return p.role !== "participant";
}

function cleanName(name: string): string {
  const cleaned = name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
  if (!cleaned) throw new DomainError("invalid", "Nama tidak boleh kosong.");
  return cleaned;
}

/** Aggregate: seluruh aturan yang berlaku selama satu rapat berjalan. */
export class MeetingSession {
  readonly code: string;
  readonly settings: SessionSettings;
  /** Sejak host pertama kali hadir. */
  startedAt: number | null = null;
  /** Sejak ada yang benar-benar berada di dalam rapat. */
  liveSince: number | null = null;
  ended = false;
  spotlight: string[] = [];
  readonly breakout: BreakoutRooms;
  readonly polls: Polls;
  readonly interpretation = new Interpretation();
  readonly broadcast = new Broadcast();
  /** Naik setiap kali bahan rapat berubah, agar penyimpanannya tahu kapan harus menulis. */
  materialsVersion = 0;
  readonly attendance: AttendanceEntry[] = [];

  private readonly participants = new Map<string, Participant>();
  private readonly chat: StoredMessage[] = [];
  private readonly annotations = new Map<string, AnnotationShape[]>();
  private readonly bannedTabs = new Set<string>();
  private readonly bannedDevices = new Set<string>();
  private whiteboard: AnnotationShape[];
  /** Pemilik whiteboard yang isinya akan disimpan; ditentukan saat dibuka karena perannya bisa berubah. */
  private readonly keptBoards = new Set<string>();
  private events: SessionEvent[] = [];
  /** Terisi bila host berpindah karena koneksi putus, sehingga pemilik otomatis kembali jadi host. */
  private interimHost: { id: string; previousRole: Role } | null = null;

  constructor(private readonly init: SessionInit) {
    this.code = init.code;
    this.polls = Polls.from(init.materials?.polls ?? []);
    this.breakout = new BreakoutRooms(init.materials?.breakout);
    this.whiteboard = init.materials?.whiteboard ?? [];
    this.settings = {
      locked: false,
      waitingRoom: init.waitingRoom,
      muteOnEntry: init.muteOnEntry,
      allowUnmute: true,
      allowVideo: true,
      allowRename: true,
      allowReactions: true,
      allowAnnotate: true,
      allowPhotos: true,
      captions: false,
      chat: "direct",
      shareWho: "all",
      shareMode: "single",
      shareTakeover: "all",
      immersive: "none",
    };
  }

  // ---------------------------------------------------------------- queries

  all(): Participant[] {
    return [...this.participants.values()];
  }

  joined(): Participant[] {
    return this.all().filter((p) => p.status === "joined");
  }

  /** Semua yang seruangan dengannya, termasuk dirinya. */
  peersOf(p: Pick<Participant, "room">): Participant[] {
    return this.joined().filter((other) => other.room === p.room);
  }

  /** Orang di ruangan lain yang share-nya ditujukan ke semua room, termasuk ke `viewer`. */
  roomShareFor(viewer: Pick<Participant, "room">): Participant | undefined {
    return this.joined().find((p) => p.share?.toRooms && p.room !== viewer.room);
  }

  waiting(): Participant[] {
    return this.all().filter((p) => p.status === "waiting");
  }

  find(id: string): Participant | undefined {
    return this.participants.get(id);
  }

  host(): Participant | undefined {
    return this.joined().find((p) => p.role === "host");
  }

  isEmpty(): boolean {
    return this.participants.size === 0;
  }

  mediaPermissions(p: Participant): MediaPermissions {
    if (p.status !== "joined") return { mic: false, cam: false, share: false };
    const privileged = isPrivileged(p);
    return {
      mic: privileged || this.settings.allowUnmute || p.micGranted,
      cam: privileged || (!p.videoBlocked && (this.settings.allowVideo || p.camGranted)),
      share: p.share !== null && p.share.kind !== "whiteboard",
    };
  }

  /** Hanya pesan yang terkirim saat peserta sudah di dalam rapat dan ditujukan kepadanya. */
  chatFor(id: string): ChatMessage[] {
    return this.chat.filter((m) => m.audience.includes(id)).map((m) => m.message);
  }

  annotationsFor(viewer: Pick<Participant, "room">): Record<string, AnnotationShape[]> {
    const nearby = new Set(this.peersOf(viewer).map((p) => p.id));
    return Object.fromEntries([...this.annotations].filter(([sharerId]) => nearby.has(sharerId)));
  }

  materials(): MeetingMaterials {
    return {
      polls: this.polls.drafts(),
      breakout: this.breakout.prepared,
      whiteboard: this.whiteboard,
    };
  }

  pullEvents(): SessionEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  // ---------------------------------------------------------------- masuk & keluar

  join(input: JoinInput): Participant {
    const returning = this.all().find((p) => p.tabId === input.tabId);
    if (returning) {
      returning.online = true;
      returning.mic = false;
      returning.cam = false;
      returning.recording = null;
      if (returning.status === "joined") {
        this.emit({ type: "admitted", participantId: returning.id });
      }
      return returning;
    }

    const name = cleanName(input.name);
    const previousOwner = this.all().find((p) => p.isOwner);
    // Tab kedua milik pembuat rapat masuk sebagai peserta biasa selama tab pertama masih hadir.
    const isOwner = input.isOwner && !previousOwner?.online;

    if (!isOwner) {
      if (this.bannedTabs.has(input.tabId) || this.bannedDevices.has(input.deviceId)) {
        throw new DomainError("removed", "Host telah mengeluarkan Anda dari rapat ini.");
      }
      if (this.settings.locked) {
        throw new DomainError("locked", "Rapat ini sudah dikunci oleh host.");
      }
    }
    if (this.participants.size >= this.init.maxParticipants) {
      throw new DomainError("full", `Rapat sudah penuh (maksimal ${this.init.maxParticipants}).`);
    }

    const participant: Participant = {
      id: input.id,
      tabId: input.tabId,
      deviceId: input.deviceId,
      name,
      role: "participant",
      isOwner,
      status: "waiting_host",
      room: null,
      online: true,
      requestedAt: input.now,
      joinedAt: null,
      mic: false,
      cam: false,
      avatar: false,
      photo: null,
      micGranted: false,
      camGranted: false,
      videoBlocked: false,
      canMultiPin: false,
      handRaisedAt: null,
      feedback: null,
      share: null,
      recording: null,
      canRecord: false,
      hostKeyAttempts: 0,
    };
    this.participants.set(participant.id, participant);

    if (isOwner) {
      this.enterAsOwner(participant, previousOwner, input.now);
    } else if (this.startedAt !== null || input.canJoinBeforeHost) {
      if (this.settings.waitingRoom) this.putInWaitingRoom(participant);
      else this.admitOne(participant, input.now);
    }
    return participant;
  }

  private enterAsOwner(owner: Participant, ghost: Participant | undefined, now: number) {
    this.admitOne(owner, now);
    const current = this.host();
    if (ghost) {
      ghost.isOwner = false;
      const ghostWasHost = ghost.role === "host";
      this.removeParticipant(ghost, "timeout", now);
      if (ghostWasHost) this.setRole(owner, "host");
    } else if (!current) {
      this.setRole(owner, "host");
    } else if (this.interimHost) {
      this.restoreOwner(owner);
    }
    this.start(now);
  }

  private start(now: number) {
    if (this.startedAt !== null) return;
    this.startedAt = now;
    for (const p of this.all()) {
      if (p.status !== "waiting_host") continue;
      if (this.settings.waitingRoom) this.putInWaitingRoom(p);
      else this.admitOne(p, now);
    }
  }

  private putInWaitingRoom(p: Participant) {
    p.status = "waiting";
    this.emit({ type: "waiting_joined", name: p.name });
  }

  private admitOne(p: Participant, now: number) {
    p.status = "joined";
    p.joinedAt = now;
    if (!p.isOwner) {
      this.breakout.welcome(p.id, p.name);
      const { status, options, assignments } = this.breakout;
      if (status === "open" && options.autoMove) p.room = assignments.get(p.id) ?? null;
    }
    this.liveSince ??= now;
    this.attendance.push({
      participantId: p.id,
      name: p.name,
      isHost: p.isOwner,
      joinedAt: now,
      leftAt: null,
    });
    this.emit({ type: "admitted", participantId: p.id });
  }

  disconnected(id: string) {
    const p = this.participants.get(id);
    if (p) p.online = false;
  }

  /** Dipanggil setelah masa tenggang sambung ulang habis. */
  dropIfOffline(id: string, now: number) {
    const p = this.participants.get(id);
    if (!p || p.online) return;
    this.removeParticipant(p, "timeout", now);
    this.ensureHost(true);
  }

  leave(id: string, now: number, newHostId?: string) {
    const p = this.require(id);
    if (newHostId && p.role === "host") this.makeHost(id, newHostId);
    this.removeParticipant(p, "left", now);
    this.ensureHost(false);
  }

  end(actorId: string, now: number) {
    this.requireHost(actorId);
    this.finish("ended", now);
  }

  finish(reason: "ended" | "time_limit", now: number) {
    if (this.ended) return;
    // Whiteboard yang masih terbuka ikut tersimpan.
    for (const p of this.joined()) this.stopSharing(p);
    this.ended = true;
    for (const entry of this.attendance) entry.leftAt ??= now;
    this.emit({ type: "ended", reason });
  }

  private recordDeparture(id: string, now: number) {
    const entry = this.attendance.findLast((e) => e.participantId === id);
    if (entry) entry.leftAt ??= now;
  }

  private removeParticipant(p: Participant, reason: LeaveReason, now: number) {
    this.stopSharing(p);
    this.recordDeparture(p.id, now);
    this.breakout.assignments.delete(p.id);
    this.interpretation.remove(p.id);
    this.participants.delete(p.id);
    this.spotlight = this.spotlight.filter((id) => id !== p.id);
    this.emit({
      type: "left",
      participantId: p.id,
      name: p.name,
      reason,
      wasJoined: p.status === "joined",
      room: p.room,
    });
    if (p.status === "joined" && this.joined().length === 0) this.finish("ended", now);
  }

  /** Rapat yang sudah dimulai selalu punya host selama masih ada orang di dalamnya. */
  private ensureHost(involuntary: boolean) {
    if (this.ended || this.startedAt === null || this.host()) return;
    const byArrival = this.joined().sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0));
    const online = byArrival.filter((p) => p.online);
    const next = online.find((p) => p.role === "cohost") ?? online[0] ?? byArrival[0];
    if (!next) return;
    const temporary = involuntary || this.interimHost !== null;
    this.interimHost = temporary ? { id: next.id, previousRole: next.role } : null;
    this.setRole(next, "host");
  }

  private restoreOwner(owner: Participant) {
    const current = this.host();
    if (current && current.id !== owner.id) {
      const previous =
        this.interimHost?.id === current.id ? this.interimHost.previousRole : "participant";
      this.setRole(current, previous);
    }
    this.interimHost = null;
    this.setRole(owner, "host");
  }

  // ---------------------------------------------------------------- waiting room

  admit(actorId: string, ids: string[] | "all", now: number) {
    this.requirePrivileged(actorId);
    for (const p of this.waiting()) {
      if (ids === "all" || ids.includes(p.id)) this.admitOne(p, now);
    }
  }

  sendToWaitingRoom(actorId: string, targetId: string, now: number) {
    const target = this.requireManageable(actorId, targetId);
    if (target.status !== "joined") return;
    this.stopSharing(target);
    this.recordDeparture(targetId, now);
    this.interpretation.remove(targetId);
    const fromRoom = target.room;
    Object.assign(target, {
      status: "waiting",
      room: null,
      recording: null,
      role: "participant",
      mic: false,
      cam: false,
      handRaisedAt: null,
      feedback: null,
    } satisfies Partial<Participant>);
    this.spotlight = this.spotlight.filter((id) => id !== targetId);
    this.emit({ type: "moved_to_waiting", participantId: targetId, fromRoom });
  }

  messageWaitingRoom(actorId: string, text: string) {
    this.requirePrivileged(actorId);
    this.emit({ type: "waiting_message", text });
  }

  /** Peserta yang dikeluarkan tidak bisa masuk lagi; yang ditolak di waiting room masih bisa. */
  remove(actorId: string, targetId: string, now: number) {
    const target = this.requireManageable(actorId, targetId);
    if (target.status !== "joined") {
      this.removeParticipant(target, "denied", now);
      return;
    }
    this.bannedTabs.add(target.tabId);
    const sharesDevice = this.all().some(
      (p) => p.id !== target.id && p.deviceId === target.deviceId,
    );
    if (!sharesDevice) this.bannedDevices.add(target.deviceId);
    this.removeParticipant(target, "removed", now);
  }

  // ---------------------------------------------------------------- audio & video

  reportMedia(id: string, mic: boolean, cam: boolean, avatar = false) {
    const p = this.requireJoined(id);
    const allowed = this.mediaPermissions(p);
    const wasOn = { mic: p.mic, cam: p.cam };
    p.mic = mic && allowed.mic;
    p.cam = cam && allowed.cam;
    p.avatar = p.cam && avatar;
    // Izin perorangan hanya berlaku sampai peserta mematikan sendiri mic/kameranya.
    if (wasOn.mic && !p.mic) p.micGranted = false;
    if (wasOn.cam && !p.cam) p.camGranted = false;
  }

  mute(actorId: string, targetId: string) {
    this.requirePrivileged(actorId);
    this.forceMute(this.requireJoined(targetId));
  }

  muteAll(actorId: string, allowUnmute: boolean) {
    this.requirePrivileged(actorId);
    this.settings.allowUnmute = allowUnmute;
    for (const p of this.peersOf(this.require(actorId))) if (p.id !== actorId) this.forceMute(p);
  }

  /** Host tidak bisa menyalakan mic orang lain, hanya meminta. */
  askUnmute(actorId: string, targetId: string | "all") {
    this.requirePrivileged(actorId);
    const targets =
      targetId === "all"
        ? this.peersOf(this.require(actorId)).filter((p) => p.id !== actorId)
        : [this.requireJoined(targetId)];
    for (const p of targets) {
      if (p.mic) continue;
      p.micGranted = true;
      this.emit({ type: "ask_unmute", participantId: p.id });
    }
  }

  stopVideo(actorId: string, targetId: string) {
    this.forceStopVideo(this.requireManageable(actorId, targetId));
  }

  askStartVideo(actorId: string, targetId: string) {
    this.requirePrivileged(actorId);
    const target = this.requireJoined(targetId);
    target.videoBlocked = false;
    target.camGranted = true;
    this.emit({ type: "ask_start_video", participantId: targetId });
  }

  private forceMute(p: Participant) {
    p.micGranted = false;
    if (!p.mic) return;
    p.mic = false;
    this.emit({ type: "muted_by_host", participantId: p.id });
  }

  private forceStopVideo(p: Participant) {
    p.camGranted = false;
    p.videoBlocked = true;
    if (!p.cam) return;
    p.cam = false;
    this.emit({ type: "video_stopped_by_host", participantId: p.id });
  }

  // ---------------------------------------------------------------- share screen

  startShare(id: string, kind: ShareKind, now: number, toRooms = false) {
    const p = this.requireJoined(id);
    if (toRooms) {
      this.requirePrivileged(id);
      if (!this.breakout.active || kind === "whiteboard") {
        throw new DomainError("invalid", "Tidak bisa share ke semua room sekarang.");
      }
      // Hanya satu yang tampil di semua room pada satu waktu.
      for (const other of this.joined()) {
        if (other.id !== id && other.share?.toRooms) this.stopSharing(other, p.name);
      }
    }
    if (!isPrivileged(p) && this.settings.shareWho === "hosts") {
      throw new DomainError("forbidden", "Host menonaktifkan share screen untuk peserta.");
    }
    const others = this.peersOf(p).filter((other) => other.share && other.id !== id);
    if (others.length > 0 && this.settings.shareMode === "single") {
      if (!isPrivileged(p) && this.settings.shareTakeover === "hosts") {
        throw new DomainError("share_busy", "Tidak bisa share saat peserta lain sedang share.");
      }
      for (const other of others) this.stopSharing(other, p.name);
    }
    this.stopSharing(p);
    p.share = { kind, paused: false, annotation: true, startedAt: now, toRooms };
    if (kind !== "whiteboard" || !this.keepsWhiteboard(p)) return;
    this.keptBoards.add(id);
    if (this.whiteboard.length > 0) {
      const shapes = [...this.whiteboard];
      this.annotations.set(id, shapes);
      this.emit({ type: "annotation", sharerId: id, change: { op: "reset", shapes: [...shapes] } });
    }
  }

  stopShare(actorId: string, targetId: string) {
    const target = this.requireJoined(targetId);
    if (actorId === targetId) return this.stopSharing(target);
    this.requirePrivileged(actorId);
    this.stopSharing(target, this.require(actorId).name);
  }

  updateShare(id: string, change: { paused?: boolean; annotation?: boolean }) {
    const share = this.requireJoined(id).share;
    if (!share) throw new DomainError("invalid", "Anda tidak sedang share screen.");
    if (change.paused !== undefined) share.paused = change.paused;
    if (change.annotation !== undefined) {
      share.annotation = change.annotation;
      // Pada whiteboard, gambar adalah isinya; yang dibatasi hanya siapa yang boleh menggambar.
      if (!change.annotation && share.kind !== "whiteboard") this.clearShapes(id, () => true);
    }
  }

  /**
   * Hanya whiteboard host dan co-host di ruang utama yang disimpan dan dibuka lagi, supaya isi
   * rapat sebelumnya tidak terlihat oleh peserta rapat berikutnya. Isi rapat terenkripsi ujung ke
   * ujung tidak pernah disimpan.
   */
  private keepsWhiteboard(p: Participant): boolean {
    return isPrivileged(p) && p.room === null && !this.init.e2ee;
  }

  private stopSharing(p: Participant, byName?: string) {
    if (!p.share) return;
    if (this.keptBoards.delete(p.id)) {
      this.whiteboard = this.annotations.get(p.id) ?? [];
      this.materialsVersion++;
    }
    p.share = null;
    this.annotations.delete(p.id);
    if (byName) this.emit({ type: "share_stopped", participantId: p.id, byName });
  }

  // ---------------------------------------------------------------- anotasi

  annotate(authorId: string, sharerId: string, shape: Omit<AnnotationShape, "authorId">) {
    const author = this.requireJoined(authorId);
    const sharer = this.requireJoined(sharerId);
    const isSharer = authorId === sharerId;
    const enabled = sharer.share?.annotation || (isSharer && sharer.share?.kind === "whiteboard");
    const allowed = isSharer || isPrivileged(author) || this.settings.allowAnnotate;
    if (!enabled || !allowed || author.room !== sharer.room) {
      throw new DomainError("forbidden", "Anotasi dinonaktifkan.");
    }
    const shapes = this.annotations.get(sharerId) ?? [];
    if (shapes.length >= MAX_ANNOTATIONS) {
      throw new DomainError("invalid", "Terlalu banyak anotasi. Hapus sebagian dulu.");
    }
    const stored = { ...shape, authorId };
    shapes.push(stored);
    this.annotations.set(sharerId, shapes);
    this.emit({ type: "annotation", sharerId, change: { op: "add", shape: stored } });
  }

  clearAnnotations(actorId: string, sharerId: string, scope: "all" | "mine" | { id: string }) {
    const canManageAll = actorId === sharerId || isPrivileged(this.requireJoined(actorId));
    if (scope === "all") {
      if (!canManageAll) throw new DomainError("forbidden", "Anda hanya bisa menghapus milik sendiri.");
      return this.clearShapes(sharerId, () => true);
    }
    if (scope === "mine") return this.clearShapes(sharerId, (s) => s.authorId === actorId);
    this.clearShapes(sharerId, (s) => s.id === scope.id && (canManageAll || s.authorId === actorId));
  }

  private clearShapes(sharerId: string, match: (shape: AnnotationShape) => boolean) {
    const shapes = this.annotations.get(sharerId) ?? [];
    const ids = shapes.filter(match).map((s) => s.id);
    if (ids.length === 0) return;
    this.annotations.set(sharerId, shapes.filter((s) => !ids.includes(s.id)));
    this.emit({ type: "annotation", sharerId, change: { op: "remove", ids } });
  }

  // ---------------------------------------------------------------- chat

  sendChat(
    fromId: string,
    input: { id: string; to: ChatDestination; text: string; file: ChatFile | null; replyToId?: string },
    now: number,
  ) {
    const from = this.requireJoined(fromId);
    const text = input.text.trim();
    if (!text && !input.file) throw new DomainError("invalid", "Pesan kosong.");
    this.assertMayChat(from, input.to);

    let to: ChatMessage["to"];
    let audience: string[];
    if (input.to === "everyone") {
      to = { kind: "everyone" };
      audience = this.peersOf(from).map((p) => p.id);
    } else if (input.to === "hosts") {
      to = { kind: "hosts" };
      audience = this.peersOf(from).filter((p) => isPrivileged(p) || p.id === fromId).map((p) => p.id);
    } else {
      const target = this.requireJoined(input.to.participantId);
      if (target.room !== from.room) {
        throw new DomainError("forbidden", "Orang itu sedang berada di room lain.");
      }
      to = { kind: "direct", id: target.id, name: target.name };
      audience = [fromId, target.id];
    }

    const quoted = this.chat.find(
      (m) => m.message.id === input.replyToId && m.audience.includes(fromId),
    )?.message;
    const message: ChatMessage = {
      id: input.id,
      fromId,
      fromName: from.name,
      to,
      text,
      file: input.file,
      replyTo: quoted
        ? { id: quoted.id, fromName: quoted.fromName, text: quoted.text.slice(0, 140) }
        : null,
      sentAt: now,
      editedAt: null,
      deleted: false,
      reactions: {},
    };
    this.chat.push({ message, audience });
    this.emit({ type: "chat", message, audience });
  }

  editChat(actorId: string, messageId: string, text: string, now: number) {
    const stored = this.requireMessage(actorId, messageId);
    if (stored.message.fromId !== actorId) {
      throw new DomainError("forbidden", "Anda hanya bisa mengubah pesan sendiri.");
    }
    const trimmed = text.trim();
    if (!trimmed) throw new DomainError("invalid", "Pesan kosong.");
    stored.message = { ...stored.message, text: trimmed, editedAt: now };
    this.emitChat(stored);
  }

  deleteChat(actorId: string, messageId: string) {
    const stored = this.requireMessage(actorId, messageId);
    const moderates = isPrivileged(this.require(actorId)) && stored.message.to.kind === "everyone";
    if (stored.message.fromId !== actorId && !moderates) {
      throw new DomainError("forbidden", "Anda tidak bisa menghapus pesan ini.");
    }
    stored.message = { ...stored.message, text: "", file: null, deleted: true, reactions: {} };
    this.emitChat(stored);
  }

  reactToChat(actorId: string, messageId: string, emoji: string) {
    this.assertMayReact(this.requireJoined(actorId));
    const stored = this.requireMessage(actorId, messageId);
    const reactions = { ...stored.message.reactions };
    const current = reactions[emoji] ?? [];
    const next = current.includes(actorId)
      ? current.filter((id) => id !== actorId)
      : [...current, actorId];
    if (next.length > 0) reactions[emoji] = next;
    else delete reactions[emoji];
    stored.message = { ...stored.message, reactions };
    this.emitChat(stored);
  }

  private emitChat({ message, audience }: StoredMessage) {
    this.emit({ type: "chat", message, audience });
  }

  private assertMayChat(from: Participant, to: ChatDestination) {
    if (isPrivileged(from)) return;
    const policy = this.settings.chat;
    const toHost =
      to === "hosts" ||
      (typeof to === "object" && isPrivileged(this.requireJoined(to.participantId)));
    const allowed =
      policy === "direct" ||
      (policy === "everyone" && (to === "everyone" || toHost)) ||
      (policy === "hosts" && toHost);
    if (!allowed) throw new DomainError("forbidden", "Host membatasi pengiriman chat ini.");
  }

  private requireMessage(actorId: string, messageId: string): StoredMessage {
    const stored = this.chat.find((m) => m.message.id === messageId);
    if (!stored || stored.message.deleted || !stored.audience.includes(actorId)) {
      throw new DomainError("not_found", "Pesan tidak ditemukan.");
    }
    return stored;
  }

  // ---------------------------------------------------------------- reaksi

  react(id: string, emoji: string) {
    this.assertMayReact(this.requireJoined(id));
    this.emit({ type: "reaction", participantId: id, emoji });
  }

  raiseHand(id: string, raised: boolean, now: number) {
    const p = this.requireJoined(id);
    p.handRaisedAt = raised ? (p.handRaisedAt ?? now) : null;
  }

  lowerHand(actorId: string, targetId: string | "all") {
    this.requirePrivileged(actorId);
    const targets =
      targetId === "all" ? this.peersOf(this.require(actorId)) : [this.requireJoined(targetId)];
    for (const p of targets) p.handRaisedAt = null;
  }

  setFeedback(id: string, feedback: Feedback | null) {
    const p = this.requireJoined(id);
    this.assertMayReact(p);
    p.feedback = feedback;
  }

  private assertMayReact(p: Participant) {
    if (!isPrivileged(p) && !this.settings.allowReactions) {
      throw new DomainError("forbidden", "Host menonaktifkan reaksi.");
    }
  }

  // ---------------------------------------------------------------- peran

  makeHost(actorId: string, targetId: string) {
    this.requireHost(actorId);
    const target = this.requireJoined(targetId);
    if (targetId === actorId) return;
    this.interimHost = null;
    // Seperti Zoom: host lama yang masih di rapat menjadi co-host.
    this.setRole(this.require(actorId), "cohost");
    this.setRole(target, "host");
  }

  setCohost(actorId: string, targetId: string, cohost: boolean) {
    this.requireHost(actorId);
    const target = this.requireJoined(targetId);
    if (target.role === "host") return;
    this.setRole(target, cohost ? "cohost" : "participant");
  }

  reclaimHost(actorId: string) {
    const owner = this.requireJoined(actorId);
    if (!owner.isOwner) throw new DomainError("forbidden", "Hanya pemilik rapat yang bisa.");
    this.restoreOwner(owner);
  }

  claimHost(actorId: string, hostKey: string, now: number) {
    const p = this.requireJoined(actorId);
    if (this.host()) throw new DomainError("forbidden", "Rapat ini sudah memiliki host.");
    if (p.hostKeyAttempts >= MAX_HOST_KEY_ATTEMPTS) {
      throw new DomainError("forbidden", "Terlalu banyak percobaan host key.");
    }
    if (hostKey !== this.init.hostKey) {
      p.hostKeyAttempts++;
      throw new DomainError("forbidden", "Host key salah.");
    }
    this.setRole(p, "host");
    this.start(now);
  }

  setMultiPin(actorId: string, targetId: string, allowed: boolean) {
    this.requirePrivileged(actorId);
    this.requireJoined(targetId).canMultiPin = allowed;
  }

  rename(actorId: string, targetId: string, name: string) {
    const actor = this.require(actorId);
    const allowed = isPrivileged(actor) || (actorId === targetId && this.settings.allowRename);
    if (!allowed) throw new DomainError("forbidden", "Host menonaktifkan ganti nama.");
    this.require(targetId).name = cleanName(name);
  }

  /** Berlaku juga di waiting room, supaya host bisa mengenali siapa yang menunggu. */
  setPhoto(id: string, photo: Participant["photo"]) {
    this.require(id).photo = photo;
  }

  photoOf(p: Participant): Participant["photo"] {
    return this.settings.allowPhotos ? p.photo : null;
  }

  private setRole(p: Participant, role: Role) {
    if (p.role === role) return;
    p.role = role;
    this.emit({ type: "role_changed", participantId: p.id, role });
  }

  // ---------------------------------------------------------------- keamanan & tampilan

  updateSettings(actorId: string, changes: Partial<SessionSettings>) {
    this.requirePrivileged(actorId);
    if (changes.captions && this.init.e2ee) {
      // Caption lewat server sebagai teks biasa, jadi isinya tidak lagi terenkripsi.
      throw new DomainError("invalid", "Live caption tidak tersedia pada rapat terenkripsi ujung ke ujung.");
    }
    // Yang sedang menyala tetap menyala; larangan berlaku begitu mereka mematikannya.
    if (changes.allowUnmute === false) for (const p of this.joined()) p.micGranted = p.mic;
    if (changes.allowVideo === false) for (const p of this.joined()) p.camGranted = p.cam;
    if (changes.allowVideo === true) for (const p of this.joined()) p.videoBlocked = false;
    if (changes.shareWho === "hosts") {
      const byName = this.require(actorId).name;
      for (const p of this.joined()) if (!isPrivileged(p)) this.stopSharing(p, byName);
    }
    Object.assign(this.settings, changes);
  }

  suspendActivities(actorId: string) {
    const actor = this.requirePrivileged(actorId);
    this.finishBreakout();
    for (const p of this.joined()) {
      if (p.id === actorId) continue;
      this.revokeRecording(p);
      this.forceMute(p);
      this.stopSharing(p, actor.name);
      if (!isPrivileged(p)) this.forceStopVideo(p);
    }
    Object.assign(this.settings, {
      locked: true,
      allowUnmute: false,
      allowVideo: false,
      allowRename: false,
      allowReactions: false,
      allowAnnotate: false,
      allowPhotos: false,
      chat: "none",
      shareWho: "hosts",
    } satisfies Partial<SessionSettings>);
  }

  setSpotlight(actorId: string, targetId: string, mode: "replace" | "add" | "remove") {
    this.requirePrivileged(actorId);
    if (mode === "remove") {
      this.spotlight = this.spotlight.filter((id) => id !== targetId);
      return;
    }
    this.requireJoined(targetId);
    if (mode === "replace") {
      this.spotlight = [targetId];
    } else if (!this.spotlight.includes(targetId)) {
      if (this.spotlight.length >= MAX_SPOTLIGHTS) {
        throw new DomainError("invalid", `Spotlight maksimal ${MAX_SPOTLIGHTS} orang.`);
      }
      this.spotlight = [...this.spotlight, targetId];
    }
  }

  // ---------------------------------------------------------------- breakout rooms

  createBreakout(actorId: string, count: number, mode: BreakoutMode, random: () => number) {
    this.requirePrivileged(actorId);
    const people = this.joined().filter((p) => p.role !== "host");
    this.breakout.create(count, mode, people, random);
  }

  updateBreakoutOptions(actorId: string, changes: Partial<BreakoutOptions>) {
    this.requirePrivileged(actorId);
    Object.assign(this.breakout.options, changes);
  }

  editBreakoutRoom(
    actorId: string,
    edit: { op: "add" } | { op: "rename"; roomId: string; name: string } | { op: "remove"; roomId: string },
  ) {
    this.requirePrivileged(actorId);
    if (edit.op === "add") this.breakout.addRoom();
    else if (edit.op === "rename") this.breakout.rename(edit.roomId, edit.name);
    else this.breakout.remove(edit.roomId);
  }

  /** Yang sudah berada di dalam room langsung dipindah; yang di ruang utama cukup diundang. */
  assignBreakout(actorId: string, targetId: string, roomId: string | null) {
    this.requirePrivileged(actorId);
    const target = this.requireJoined(targetId);
    this.breakout.assign(targetId, roomId);
    if (this.breakout.status !== "open") return;
    if (target.room !== null || (this.breakout.options.autoMove && roomId)) this.moveTo(target, roomId);
  }

  openBreakout(actorId: string, now: number) {
    this.requirePrivileged(actorId);
    this.breakout.open(now);
    if (!this.breakout.options.autoMove) return;
    for (const p of this.joined()) {
      const roomId = this.breakout.assignments.get(p.id);
      if (roomId) this.moveTo(p, roomId);
    }
  }

  closeBreakout(actorId: string, now: number) {
    this.requirePrivileged(actorId);
    this.breakout.beginClosing(now);
    this.tick(now);
  }

  joinBreakout(id: string, roomId: string) {
    const p = this.requireJoined(id);
    if (this.breakout.status !== "open") {
      throw new DomainError("invalid", "Breakout rooms sedang tidak dibuka.");
    }
    this.breakout.require(roomId);
    const invited = this.breakout.assignments.get(id) === roomId;
    if (!invited && !isPrivileged(p) && !this.breakout.options.allowChoose) {
      throw new DomainError("forbidden", "Anda tidak ditempatkan di room ini.");
    }
    // Host yang berkeliling tidak menjadi anggota tetap room yang dikunjunginya.
    if (!isPrivileged(p)) this.breakout.assign(id, roomId);
    this.moveTo(p, roomId);
  }

  returnToMain(id: string) {
    const p = this.requireJoined(id);
    const { allowReturn } = this.breakout.options;
    if (!allowReturn && !isPrivileged(p) && this.breakout.status !== "closing") {
      throw new DomainError("forbidden", "Host belum mengizinkan kembali ke ruang utama.");
    }
    this.moveTo(p, null);
  }

  broadcastToBreakout(actorId: string, text: string) {
    const { name: fromName } = this.requirePrivileged(actorId);
    this.emit({ type: "breakout_broadcast", fromName, text });
  }

  askBreakoutHelp(id: string) {
    const p = this.requireJoined(id);
    if (!p.room) throw new DomainError("invalid", "Anda tidak sedang berada di breakout room.");
    const { id: roomId, name: roomName } = this.breakout.require(p.room);
    this.emit({ type: "breakout_help", name: p.name, roomId, roomName });
  }

  private finishBreakout() {
    for (const p of this.joined()) {
      this.moveTo(p, null);
      if (p.share) p.share.toRooms = false;
    }
    this.breakout.closed();
  }

  private moveTo(p: Participant, roomId: string | null) {
    if (p.room === roomId) return;
    this.stopSharing(p);
    const fromRoom = p.room;
    Object.assign(p, { room: roomId, mic: false, cam: false, handRaisedAt: null } satisfies Partial<Participant>);
    this.emit({ type: "moved_room", participantId: p.id, fromRoom });
  }

  /** Waktu terdekat saat `tick` perlu dipanggil. */
  nextDeadline(): number | null {
    return this.breakout.closesAt ?? this.breakout.endsAt;
  }

  tick(now: number) {
    const { breakout } = this;
    if (breakout.endsAt !== null && breakout.endsAt <= now) breakout.beginClosing(now);
    if (breakout.closesAt !== null && breakout.closesAt <= now) this.finishBreakout();
  }

  // ---------------------------------------------------------------- polling

  savePoll(actorId: string, draft: PollDraft) {
    this.requirePrivileged(actorId);
    this.polls.save(draft);
    this.materialsVersion++;
  }

  managePoll(actorId: string, pollId: string, action: "delete" | "launch" | "end" | "share" | "unshare") {
    this.requirePrivileged(actorId);
    if (action === "delete") {
      this.polls.remove(pollId);
      this.materialsVersion++;
    } else if (action === "launch") this.polls.launch(pollId);
    else if (action === "end") this.polls.end(pollId);
    else this.polls.share(pollId, action === "share");
  }

  submitPoll(id: string, pollId: string, answers: Record<string, PollAnswer>) {
    this.polls.submit(pollId, id, this.requireJoined(id).name, answers);
  }

  // ---------------------------------------------------------------- interpretasi bahasa

  setInterpretation(actorId: string, active: boolean, interpreters: Interpreter[]) {
    this.requirePrivileged(actorId);
    for (const { participantId } of interpreters) this.requireJoined(participantId);
    this.interpretation.assign(interpreters);
    if (active) this.interpretation.start();
    else this.interpretation.stop();
  }

  switchInterpretationChannel(id: string, language: string) {
    this.requireJoined(id);
    this.interpretation.switchTo(id, language);
  }

  // ---------------------------------------------------------------- rekaman lokal

  mayRecord(p: Participant): boolean {
    return isPrivileged(p) || p.canRecord;
  }

  setRecording(id: string, state: RecordingState | null) {
    const p = this.requireJoined(id);
    if (state && !this.mayRecord(p)) {
      throw new DomainError("forbidden", "Minta izin host sebelum merekam.");
    }
    p.recording = state;
  }

  requestRecording(id: string) {
    const p = this.requireJoined(id);
    if (!this.mayRecord(p)) this.emit({ type: "record_request", participantId: id, name: p.name });
  }

  allowRecording(actorId: string, targetId: string, allowed: boolean) {
    this.requirePrivileged(actorId);
    const target = this.requireJoined(targetId);
    if (allowed) target.canRecord = true;
    else this.revokeRecording(target);
  }

  private revokeRecording(p: Participant) {
    p.canRecord = false;
    if (!p.recording || isPrivileged(p)) return;
    p.recording = null;
    this.emit({ type: "record_denied", participantId: p.id });
  }

  // ---------------------------------------------------------------- rekaman cloud & live streaming

  /** Pada rapat E2EE server tidak bisa membuka medianya, jadi tidak ada yang bisa direkam. */
  get canBroadcast(): boolean {
    return Boolean(this.init.cloud) && !this.init.e2ee;
  }

  startCloudRecording(actorId: string, recordingId: string) {
    this.requirePrivileged(actorId);
    this.assertCanBroadcast();
    this.broadcast.startRecording(recordingId, actorId);
  }

  pauseCloudRecording(actorId: string) {
    this.requirePrivileged(actorId);
    this.broadcast.pauseRecording();
  }

  resumeCloudRecording(actorId: string) {
    this.requirePrivileged(actorId);
    this.broadcast.resumeRecording();
  }

  stopCloudRecording(actorId: string) {
    this.requirePrivileged(actorId);
    this.broadcast.stopRecording();
  }

  startStream(actorId: string, streamId: string, target: StreamTarget) {
    this.requireHost(actorId);
    this.assertCanBroadcast();
    this.broadcast.startStream(streamId, actorId, target);
  }

  /** Co-host boleh menghentikan, supaya siaran tidak terus berjalan saat host sibuk. */
  stopStream(actorId: string) {
    this.requirePrivileged(actorId);
    this.broadcast.stopStream();
  }

  /** Mesin perekam berhenti sendiri, bukan karena diminta. */
  broadcastFailed(what: BroadcastKind, id: string, detail: string) {
    if (this.broadcast[what]?.id !== id) return;
    this.broadcast[what] = null;
    this.emit({ type: "broadcast_failed", what, detail });
  }

  private assertCanBroadcast() {
    if (this.init.e2ee) {
      throw new DomainError("forbidden", "Rapat terenkripsi ujung ke ujung tidak bisa direkam ke cloud atau disiarkan.");
    }
    if (!this.init.cloud) {
      throw new DomainError("forbidden", "Rekaman cloud dan live streaming belum aktif di server ini.");
    }
  }

  // ---------------------------------------------------------------- live caption

  caption(id: string, input: Omit<Caption, "name">) {
    const p = this.requireJoined(id);
    if (!this.settings.captions) throw new DomainError("forbidden", "Live caption tidak aktif.");
    if (!p.mic) return;
    this.emit({ type: "caption", participantId: id, caption: { ...input, name: p.name } });
  }

  // ---------------------------------------------------------------- guard

  require(id: string): Participant {
    const p = this.participants.get(id);
    if (!p) throw new DomainError("not_found", "Peserta tidak ditemukan.");
    return p;
  }

  private requireJoined(id: string): Participant {
    const p = this.require(id);
    if (p.status !== "joined") throw new DomainError("forbidden", "Peserta belum berada di rapat.");
    return p;
  }

  private requirePrivileged(id: string): Participant {
    const p = this.requireJoined(id);
    if (!isPrivileged(p)) {
      throw new DomainError("forbidden", "Hanya host atau co-host yang bisa melakukan ini.");
    }
    return p;
  }

  private requireHost(id: string): Participant {
    const p = this.requireJoined(id);
    if (p.role !== "host") throw new DomainError("forbidden", "Hanya host yang bisa melakukan ini.");
    return p;
  }

  /** Co-host tidak bisa mengeluarkan host maupun mematikan videonya. */
  private requireManageable(actorId: string, targetId: string): Participant {
    this.requirePrivileged(actorId);
    const target = this.require(targetId);
    if (target.id === actorId || target.role === "host") {
      throw new DomainError("forbidden", "Tindakan ini tidak bisa dilakukan pada host.");
    }
    return target;
  }

  private emit(event: SessionEvent) {
    this.events.push(event);
  }
}
