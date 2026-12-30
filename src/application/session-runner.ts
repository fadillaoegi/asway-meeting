import type { Notice } from "../contracts";
import { DomainError } from "../domain/shared/domain-error";
import type { MeetingSession } from "../domain/session/meeting-session";
import { pollResults } from "../domain/session/polls";
import type { MediaPermissions, SessionEvent } from "../domain/session/types";
import type {
  Clock,
  IdGenerator,
  LiveSession,
  MaterialsRepository,
  Logger,
  MediaGateway,
  MeetingReportRepository,
  ParticipantChannel,
  Scheduler,
  SessionStore,
} from "./ports";
import { participantsByRoom, sessionView } from "./session-view";

const samePermissions = (a: MediaPermissions | undefined, b: MediaPermissions) =>
  a !== undefined && a.mic === b.mic && a.cam === b.cam && a.share === b.share;

/** Terpisah dari ruang rapat, jadi penontonnya hanya menerima share dan tidak ikut mendengar yang lain. */
const shareRoom = (live: LiveSession) => `${live.room}-all`;

const mediaRoom = (live: LiveSession, breakoutId: string | null) =>
  breakoutId ? `${live.room}-${breakoutId}` : live.room;

/**
 * Menjalankan satu perubahan pada rapat, lalu menyebarkan akibatnya: siaran ke peserta dan
 * penyesuaian hak di media server. Perubahan domain sinkron sehingga tidak saling mendahului.
 */
export class SessionRunner {
  constructor(
    private readonly sessions: SessionStore,
    private readonly media: MediaGateway,
    private readonly channel: ParticipantChannel,
    private readonly reports: MeetingReportRepository,
    private readonly materials: MaterialsRepository,
    private readonly scheduler: Scheduler,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  async run<T>(code: string, change: (session: MeetingSession) => T): Promise<T> {
    const live = this.sessions.get(code);
    if (!live) throw new DomainError("not_found", "Rapat sudah berakhir.");
    let result: T;
    try {
      result = change(live.session);
    } finally {
      this.publish(live);
    }
    // Pemanggil baru lanjut setelah media server menerapkan haknya, misalnya sebelum mulai share.
    await live.mediaQueue;
    return result;
  }

  /** Terapkan ulang hak setelah klien tersambung, kalau-kalau berubah sejak token dibuat. */
  reapplyPermissions(code: string, participantId: string) {
    this.sessions.get(code)?.appliedPermissions.delete(participantId);
  }

  greetObserver(code: string, observerId: string) {
    const live = this.sessions.get(code);
    const observer = live?.observers.get(observerId);
    if (!live || !observer) return;
    live.roomShare.delete(observerId);
    this.channel.send(observerId, {
      type: "observing",
      annotations: live.session.annotationsFor(observer),
    });
    this.publish(live);
  }

  private publish(live: LiveSession) {
    const { session } = live;
    const events = session.pullEvents();
    for (const event of events) this.handle(live, event);

    this.saveMaterials(live);

    if (session.ended || session.isEmpty()) {
      this.sessions.delete(session.code);
      for (const id of live.observers.keys()) {
        this.channel.send(id, { type: "closed", reason: "ended" });
        this.channel.close(id);
      }
      for (const id of [null, ...session.breakout.rooms.map((room) => room.id)]) {
        this.enqueue(live, () => this.media.closeRoom(mediaRoom(live, id)));
      }
      if (live.roomShare.size > 0) this.enqueue(live, () => this.media.closeRoom(shareRoom(live)));
      return;
    }
    this.scheduleDeadline(live);
    this.syncPermissions(live);
    const now = this.clock.now();
    const rooms = participantsByRoom(live);
    for (const viewer of [...session.all(), ...live.observers.values()]) {
      this.channel.send(viewer.id, {
        type: "state",
        view: sessionView(live, viewer, rooms.get(viewer.room) ?? [], now),
      });
    }
    this.syncRoomShare(live);
  }

  private scheduleDeadline(live: LiveSession) {
    const due = live.session.nextDeadline();
    if (due === live.scheduledDeadline) return;
    live.scheduledDeadline = due;
    if (due === null) return;
    this.scheduler.after(Math.max(0, due - this.clock.now()), () => {
      const { code } = live.session;
      if (this.sessions.get(code) !== live || live.scheduledDeadline !== due) return;
      live.scheduledDeadline = null;
      void this.run(code, (session) => session.tick(this.clock.now()));
    });
  }

  private syncPermissions(live: LiveSession) {
    for (const p of live.session.joined()) {
      const wanted = live.session.mediaPermissions(p);
      if (samePermissions(live.appliedPermissions.get(p.id), wanted)) continue;
      live.appliedPermissions.set(p.id, wanted);
      this.enqueue(live, () =>
        this.media.setPermissions(mediaRoom(live, p.room), p.id, wanted).catch((error) => {
          // Dilupakan agar perubahan berikutnya mencoba menerapkannya lagi.
          live.appliedPermissions.delete(p.id);
          throw error;
        }),
      );
    }
  }

  private handle(live: LiveSession, event: SessionEvent) {
    const { session } = live;
    const roomOf = (id: string) => mediaRoom(live, session.find(id)?.room ?? null);
    const nearby = (id: string) => {
      const p = session.find(id);
      return p ? session.peersOf(p) : [];
    };
    const hosts = () => session.joined().filter((p) => p.role !== "participant");
    const notify = (id: string, notice: Notice) => this.channel.send(id, { type: "notice", notice });

    switch (event.type) {
      case "admitted":
        // Halaman yang dimuat ulang perlu kredensial share yang baru.
        live.roomShare.delete(event.participantId);
        void this.welcome(live, event.participantId).catch((error) =>
          this.logger.error("Gagal membuat token media", error),
        );
        return;
      case "moved_to_waiting":
        live.appliedPermissions.delete(event.participantId);
        notify(event.participantId, { kind: "moved_to_waiting" });
        this.enqueue(live, () =>
          this.media.disconnect(mediaRoom(live, event.fromRoom), event.participantId),
        );
        return;
      case "moved_room":
        live.appliedPermissions.delete(event.participantId);
        // Kredensial baru dikirim dulu, supaya klien tahu putusnya koneksi lama memang disengaja.
        void this.welcome(live, event.participantId)
          .catch((error) => this.logger.error("Gagal membuat token media", error))
          .then(() =>
            this.enqueue(live, async () => {
              if (session.find(event.participantId)?.room === event.fromRoom) return;
              await this.media.disconnect(mediaRoom(live, event.fromRoom), event.participantId);
            }),
          );
        return;
      case "left":
        live.appliedPermissions.delete(event.participantId);
        this.channel.send(event.participantId, { type: "closed", reason: event.reason });
        this.channel.close(event.participantId);
        if (event.wasJoined) {
          this.enqueue(live, () =>
            this.media.disconnect(mediaRoom(live, event.room), event.participantId),
          );
        }
        return;
      case "ended":
        this.saveReport(live);
        for (const p of session.all()) {
          this.channel.send(p.id, { type: "closed", reason: event.reason });
          this.channel.close(p.id);
        }
        return;
      case "muted_by_host":
        notify(event.participantId, { kind: "muted_by_host" });
        this.enqueue(live, () => this.media.mute(roomOf(event.participantId), event.participantId, "mic"));
        return;
      case "video_stopped_by_host":
        notify(event.participantId, { kind: "video_stopped_by_host" });
        this.enqueue(live, () => this.media.mute(roomOf(event.participantId), event.participantId, "cam"));
        return;
      case "ask_unmute":
      case "ask_start_video":
        notify(event.participantId, { kind: event.type });
        return;
      case "share_stopped":
        notify(event.participantId, { kind: "share_stopped", byName: event.byName });
        return;
      case "role_changed":
        notify(event.participantId, { kind: "role_changed", role: event.role });
        return;
      case "waiting_joined":
        for (const p of hosts()) notify(p.id, { kind: "waiting_joined", name: event.name });
        return;
      case "waiting_message":
        for (const p of session.waiting()) notify(p.id, { kind: "waiting_message", text: event.text });
        return;
      case "breakout_broadcast":
        for (const p of session.joined()) {
          notify(p.id, { kind: "breakout_broadcast", fromName: event.fromName, text: event.text });
        }
        return;
      case "breakout_help": {
        const { name, roomId, roomName } = event;
        for (const p of hosts()) notify(p.id, { kind: "breakout_help", name, roomId, roomName });
        return;
      }
      case "record_request": {
        const { participantId, name } = event;
        for (const p of hosts()) notify(p.id, { kind: "record_request", participantId, name });
        return;
      }
      case "record_denied":
        notify(event.participantId, { kind: "record_denied" });
        return;
      case "broadcast_failed":
        for (const p of hosts()) {
          notify(p.id, { kind: "broadcast_failed", what: event.what, detail: event.detail });
        }
        return;
      case "caption":
        for (const p of nearby(event.participantId)) {
          this.channel.send(p.id, {
            type: "caption",
            participantId: event.participantId,
            caption: event.caption,
          });
        }
        return;
      case "reaction":
        for (const p of nearby(event.participantId)) {
          this.channel.send(p.id, {
            type: "reaction",
            participantId: event.participantId,
            emoji: event.emoji,
          });
        }
        return;
      case "chat":
        for (const id of event.audience) {
          this.channel.send(id, { type: "chat", message: event.message });
        }
        return;
      case "annotation":
        for (const p of [
          ...nearby(event.sharerId),
          ...(session.find(event.sharerId)?.room === null ? live.observers.values() : []),
        ]) {
          this.channel.send(p.id, {
            type: "annotation",
            sharerId: event.sharerId,
            change: event.change,
          });
        }
        return;
    }
  }

  private syncRoomShare(live: LiveSession) {
    const { session, roomShare } = live;
    for (const id of roomShare.keys()) {
      const p = session.find(id) ?? live.observers.get(id);
      if (p?.status === "joined" && (p.share?.toRooms || session.roomShareFor(p))) continue;
      roomShare.delete(id);
      this.enqueue(live, () => this.media.disconnect(shareRoom(live), id));
    }
    for (const p of [...session.joined(), ...live.observers.values()]) {
      const sharing = p.share?.toRooms ?? false;
      if (!sharing && !session.roomShareFor(p)) continue;
      // Setiap share baru butuh akses baru, karena pengirimnya sudah memutus yang lama.
      const access = sharing ? `sharer:${p.share!.startedAt}` : "viewer";
      if (roomShare.get(p.id) === access) continue;
      roomShare.set(p.id, access);
      // Lewat antrean, supaya pemutusan akses lama tidak mengenai koneksi yang baru.
      this.enqueue(live, async () => {
        const media = await this.media.credentials({
          room: shareRoom(live),
          participantId: p.id,
          name: p.name,
          permissions: { mic: false, cam: false, share: sharing },
        });
        if (roomShare.get(p.id) !== access) return;
        this.channel.send(p.id, { type: "room_share", media, sharing });
      });
    }
  }

  private async welcome(live: LiveSession, participantId: string) {
    const p = live.session.find(participantId);
    if (!p) return;
    const media = await this.media.credentials({
      room: mediaRoom(live, p.room),
      participantId,
      name: p.name,
      permissions: live.session.mediaPermissions(p),
    });
    if (live.session.find(participantId)?.status !== "joined") return;
    this.channel.send(participantId, {
      type: "admitted",
      media,
      chat: live.session.chatFor(participantId),
      annotations: live.session.annotationsFor(p),
    });
  }

  private saveMaterials(live: LiveSession) {
    const { session } = live;
    if (live.savedMaterials === session.materialsVersion) return;
    live.savedMaterials = session.materialsVersion;
    void this.materials
      .save(session.code, session.materials())
      .catch((error) => this.logger.error("Bahan rapat gagal disimpan", error));
  }

  private saveReport({ session, meeting }: LiveSession) {
    if (session.liveSince === null) return;
    const report = {
      id: this.ids.uuid(),
      meetingCode: session.code,
      topic: meeting.props.topic,
      startedAt: session.liveSince,
      endedAt: this.clock.now(),
      attendance: session.attendance,
      polls: session.polls
        .all()
        .filter((poll) => poll.status !== "draft")
        .map((poll) => ({
          title: poll.title,
          questions: poll.questions,
          responses: [...poll.responses.values()],
          results: pollResults(poll),
        })),
    };
    void this.reports
      .add(report)
      .catch((error) => this.logger.error("Laporan rapat gagal disimpan", error));
  }

  private enqueue(live: LiveSession, task: () => Promise<void>) {
    live.mediaQueue = live.mediaQueue
      .then(task)
      .catch((error) => this.logger.error("Media server menolak perintah", error));
  }
}
