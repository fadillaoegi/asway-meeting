import {
  type LocalTrackPublication,
  type LocalVideoTrack,
  type Participant,
  ParticipantEvent,
  Room,
  RoomEvent,
  type RoomOptions,
  Track,
  VideoQuality,
} from "livekit-client";
import type { MediaCredentials } from "@/contracts";
import { t } from "@/client/i18n";
import { type Preferences, usePreferences } from "@/client/preferences";
import {
  audioConstraints,
  type CapturedShare,
  type ShareOptions,
  videoResolution,
} from "./capture";
import { createEncryption } from "./e2ee";
import { applyEffects, createVideoProcessor, processorOn, sameEffects } from "./video-effects";

export type TrackKind = "cam" | "share";

const PERMISSION_TIMEOUT_MS = 5000;

export interface MediaRoomHandlers {
  /** Track, mute, atau koneksi berubah; tampilan perlu dihitung ulang. */
  onChange(): void;
  onSpeakers(ids: string[]): void;
  onAudioBlocked(blocked: boolean): void;
  onShareEnded(): void;
  onDisconnected(): void;
  onRoomShareLost(): void;
  /** Ada media yang tidak bisa dibuka; biasanya karena kuncinya berbeda. */
  onUndecryptable(): void;
}

/** Pembungkus LiveKit: satu-satunya bagian klien yang tahu media server apa yang dipakai. */
export class MediaRoom {
  private room: Room;
  private share: {
    captured: CapturedShare;
    options: ShareOptions;
    publications: LocalTrackPublication[];
    /** Salinan yang dikirim ke ruang "share ke semua room". */
    copies: MediaStreamTrack[];
  } | null = null;
  private roomShare: { room: Room; sharing: boolean } | null = null;
  private leaving = false;
  private current: string | null = null;
  private preferenceQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly handlers: MediaRoomHandlers,
    /** Halaman perekam menggambar videonya sendiri, jadi ukuran elemennya tidak bisa dijadikan acuan. */
    private readonly fitQualityToSize = true,
  ) {
    this.room = this.createRoom();
  }

  /**
   * Satu objek Room per koneksi. Bila dipakai ulang, publikasi yang masih menggantung dari
   * ruangan lama mengunci kamera dan mic di ruangan baru.
   */
  private createRoom(encryption?: RoomOptions["encryption"]) {
    const { handlers } = this;
    const room = new Room({
      // Rekaman dan picture-in-picture harus tetap jalan saat tab ini tidak terlihat.
      adaptiveStream: this.fitQualityToSize && { pauseVideoInBackground: false },
      dynacast: true,
      publishDefaults: { simulcast: true, dtx: true },
      encryption,
    });
    const isCurrent = () => this.room === room;
    const isShown = () => isCurrent() || this.roomShare?.room === room;
    const changed = () => {
      if (isShown()) handlers.onChange();
    };
    for (const event of [
      RoomEvent.ParticipantConnected,
      RoomEvent.ParticipantDisconnected,
      RoomEvent.TrackMuted,
      RoomEvent.TrackUnmuted,
      RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished,
      RoomEvent.Reconnected,
    ] as const) {
      room.on(event, changed);
    }
    return room
      .on(RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === Track.Kind.Audio) {
          // Harus berada di halaman agar tidak dibuang browser saat sedang diputar.
          document.body.append(track.attach());
        }
        changed();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        for (const element of track.detach()) element.remove();
        changed();
      })
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (isCurrent()) handlers.onSpeakers(speakers.map((s) => s.identity));
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (isShown()) handlers.onAudioBlocked(!room.canPlaybackAudio);
      })
      .on(RoomEvent.EncryptionError, () => {
        if (isShown()) handlers.onUndecryptable();
      })
      .on(RoomEvent.Disconnected, () => {
        if (encryption && "worker" in encryption) encryption.worker.terminate();
        if (isCurrent() && !this.leaving) handlers.onDisconnected();
        if (this.roomShare?.room === room) {
          this.roomShare = null;
          handlers.onRoomShareLost();
        }
      });
  }

  get connected() {
    return this.room.state !== "disconnected";
  }

  /** Ruang media yang sedang tersambung; berbeda untuk tiap breakout room. */
  get roomName() {
    return this.connected ? this.current : null;
  }

  async connect({ room, url, token }: MediaCredentials, encryptionKey: string | null) {
    this.leaving = false;
    this.current = room;
    let connection: Room;
    if (encryptionKey) {
      const encryption = await createEncryption(encryptionKey);
      if (this.current !== room) {
        encryption.worker.terminate();
        return;
      }
      connection = this.createRoom(encryption);
      this.room = connection;
      await connection.setE2EEEnabled(true);
    } else {
      connection = this.createRoom();
      this.room = connection;
    }
    await connection.connect(url, token);
    const { speakerId } = usePreferences.getState();
    if (speakerId) await connection.switchActiveDevice("audiooutput", speakerId).catch(() => false);
  }

  async disconnect() {
    this.leaving = true;
    this.releaseShare();
    await this.room.disconnect();
  }

  async unblockAudio() {
    await Promise.all([this.room.startAudio(), this.roomShare?.room.startAudio()]);
  }

  // ---------------------------------------------------------------- share ke semua breakout room

  get roomShareRole() {
    return this.roomShare && (this.roomShare.sharing ? "sharer" : "viewer");
  }

  async joinRoomShare({ url, token }: MediaCredentials, sharing: boolean, encryptionKey: string | null) {
    this.leaveRoomShare();
    const encryption = encryptionKey ? await createEncryption(encryptionKey) : undefined;
    const room = this.createRoom(encryption);
    const joined = { room, sharing };
    this.roomShare = joined;
    try {
      if (encryption) await room.setE2EEEnabled(true);
      await room.connect(url, token);
    } catch (error) {
      if (this.roomShare === joined) this.roomShare = null;
      throw error;
    }
    if (this.roomShare !== joined) return void room.disconnect();
    const { speakerId } = usePreferences.getState();
    if (speakerId) await room.switchActiveDevice("audiooutput", speakerId).catch(() => false);
    await this.copyShareToRooms();
  }

  leaveRoomShare() {
    const { roomShare } = this;
    this.roomShare = null;
    void roomShare?.room.disconnect();
    for (const track of this.share?.copies.splice(0) ?? []) track.stop();
  }

  /** Dipanggil dari dua arah, karena ruangnya bisa siap sebelum atau sesudah share dimulai. */
  private async copyShareToRooms() {
    const { share, roomShare } = this;
    if (!share || !roomShare?.sharing || roomShare.room.state !== "connected" || share.copies.length > 0) return;
    const { video, audio } = share.captured;
    const copy = (track: MediaStreamTrack | null) => track?.clone() ?? null;
    const copies = { ...share.captured, video: copy(video), audio: copy(audio) };
    share.copies.push(...[copies.video, copies.audio].filter((track) => track !== null));
    share.publications.push(...(await this.publishTracks(roomShare.room, copies, share.options)));
  }

  // ---------------------------------------------------------------- mic & kamera

  get micOn() {
    return this.room.localParticipant.isMicrophoneEnabled;
  }

  get camOn() {
    return this.room.localParticipant.isCameraEnabled;
  }

  /** Kamera sedang mengirim avatar sebagai ganti gambar orangnya. */
  get avatarOn() {
    const cam = this.room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
    return this.camOn && !!processorOn(cam as LocalVideoTrack | undefined)?.effects.avatar;
  }

  async setMic(on: boolean) {
    await this.whileCurrent((room) =>
      room.localParticipant.setMicrophoneEnabled(on, audioConstraints(usePreferences.getState())),
    );
  }

  /** Kegagalan karena ruangannya sudah ditinggalkan bukan kesalahan bagi ruangan yang baru. */
  private async whileCurrent(action: (room: Room) => Promise<unknown>) {
    const { room } = this;
    try {
      await action(room);
    } catch (error) {
      if (room === this.room) throw error;
    }
  }

  async setCam(on: boolean) {
    await this.whileCurrent(async (room) => {
      // Efek yang baru dipilih harus terpasang dulu sebelum kameranya terlihat.
      if (on) await this.preferenceQueue;
      const preferences = usePreferences.getState();
      const existing = room.localParticipant.getTrackPublication(Track.Source.Camera);
      // Efek dipasang sejak track dibuat, jadi gambar asli tidak sempat terkirim.
      const processor = on && !existing ? await createVideoProcessor(preferences) : undefined;
      if (room !== this.room) return;
      await room.localParticipant.setCameraEnabled(on, {
        deviceId: preferences.camId || undefined,
        resolution: videoResolution(preferences),
        processor,
      });
    });
  }

  /**
   * Terapkan pengaturan perangkat, suara, dan efek yang baru diubah di tengah rapat. Diantrekan
   * karena efek yang lambat dimuat bisa menimpa pilihan yang lebih baru.
   */
  applyPreferences(next: Preferences, previous: Preferences): Promise<void> {
    const task = this.preferenceQueue.then(() => this.applyChange(next, previous));
    this.preferenceQueue = task.catch(() => undefined);
    return task;
  }

  private async applyChange(next: Preferences, previous: Preferences) {
    const local = this.room.localParticipant;
    const mic = local.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    const cam = local.getTrackPublication(Track.Source.Camera)?.videoTrack as
      | LocalVideoTrack
      | undefined;

    if (next.speakerId !== previous.speakerId) {
      await this.room.switchActiveDevice("audiooutput", next.speakerId || "default");
      await this.roomShare?.room.switchActiveDevice("audiooutput", next.speakerId || "default");
    }
    const audioChanged =
      next.micId !== previous.micId ||
      next.noiseSuppression !== previous.noiseSuppression ||
      next.originalSound !== previous.originalSound;
    if (mic && audioChanged) await mic.restartTrack(audioConstraints(next));

    if (cam && (next.camId !== previous.camId || next.hd !== previous.hd)) {
      await cam.restartTrack({
        deviceId: next.camId || undefined,
        resolution: videoResolution(next),
      });
    }
    if (cam && !sameEffects(next, previous)) {
      // Kamera yang mati dibuat ulang saat dinyalakan lagi, lengkap dengan efek barunya.
      if (cam.isMuted) await local.unpublishTrack(cam);
      // Pilihan terakhir, supaya mengklik beberapa latar berturut-turut tidak memuat semuanya.
      else await applyEffects(cam, usePreferences.getState());
      this.handlers.onChange();
    }
  }

  // ---------------------------------------------------------------- share

  get activeShare() {
    return this.share?.captured ?? null;
  }

  async publishShare(captured: CapturedShare, options: ShareOptions) {
    await this.waitUntilShareAllowed();
    const share = { captured, options, publications: [] as LocalTrackPublication[], copies: [] };
    this.share = share;
    const primary = captured.video ?? captured.audio;
    primary?.addEventListener("ended", () => this.handlers.onShareEnded());
    share.publications.push(...(await this.publishTracks(this.room, captured, options)));
    await this.copyShareToRooms();
  }

  private async publishTracks(
    { localParticipant: local }: Room,
    captured: Pick<CapturedShare, "kind" | "video" | "audio">,
    options: ShareOptions,
  ) {
    const publications: LocalTrackPublication[] = [];
    if (captured.video) {
      const motion = options.optimizeForVideo || captured.kind === "video";
      captured.video.contentHint = motion ? "motion" : "detail";
      publications.push(
        await local.publishTrack(captured.video, {
          source: Track.Source.ScreenShare,
          simulcast: false,
          videoEncoding: { maxBitrate: motion ? 4_000_000 : 2_500_000, maxFramerate: motion ? 30 : 15 },
        }),
      );
    }
    if (captured.audio) {
      publications.push(
        await local.publishTrack(captured.audio, {
          source: Track.Source.ScreenShareAudio,
          dtx: false,
          red: false,
        }),
      );
    }
    return publications;
  }

  /** Penonton tetap melihat gambar terakhir karena pengiriman dihentikan, bukan digelapkan. */
  async pauseShare(paused: boolean) {
    for (const publication of this.share?.publications ?? []) {
      if (paused) await publication.pauseUpstream();
      else await publication.resumeUpstream();
    }
  }

  async stopShare() {
    const share = this.share;
    if (!share) return;
    this.releaseShare();
    if (this.roomShare?.sharing) this.leaveRoomShare();
    for (const { track } of share.publications) {
      if (track) await this.room.localParticipant.unpublishTrack(track).catch(() => undefined);
    }
    this.handlers.onChange();
  }

  private releaseShare() {
    this.share?.captured.release();
    for (const track of this.share?.copies ?? []) track.stop();
    this.share = null;
  }

  private async waitUntilShareAllowed() {
    const local = this.room.localParticipant;
    const allowed = () =>
      local.permissions?.canPublishSources.some((s) => Track.sourceFromProto(s) === Track.Source.ScreenShare);
    if (allowed()) return;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        local.off(ParticipantEvent.ParticipantPermissionsChanged, check);
        reject(new Error(t("Media server tidak memberi izin share screen.")));
      }, PERMISSION_TIMEOUT_MS);
      const check = () => {
        if (!allowed()) return;
        clearTimeout(timer);
        local.off(ParticipantEvent.ParticipantPermissionsChanged, check);
        resolve();
      };
      local.on(ParticipantEvent.ParticipantPermissionsChanged, check);
    });
  }

  // ---------------------------------------------------------------- untuk tampilan

  /** Track video yang bisa ditampilkan, atau null bila mati. */
  videoTrack(participantId: string, kind: TrackKind): Track | null {
    const source = kind === "cam" ? Track.Source.Camera : Track.Source.ScreenShare;
    const publication = this.participant(participantId)?.getTrackPublication(source);
    if (!publication?.track || publication.isMuted) return null;
    return publication.track;
  }

  /** Suara asli dan suara penerjemah diatur di sini; suara dari share screen tidak ikut. */
  setVoiceVolume(participantId: string, volume: number) {
    const participant = this.room.remoteParticipants.get(participantId);
    if (participant && (participant.getVolume(Track.Source.Microphone) ?? 1) !== volume) {
      participant.setVolume(volume, Track.Source.Microphone);
    }
  }

  /** Semua suara rapat sekeras yang terdengar, termasuk suara sendiri; dipakai untuk merekam. */
  audioTracks(): Map<MediaStreamTrack, number> {
    const tracks = new Map<MediaStreamTrack, number>();
    for (const p of [
      this.room.localParticipant,
      ...this.room.remoteParticipants.values(),
      ...(this.roomShare?.room.remoteParticipants.values() ?? []),
    ]) {
      for (const publication of p.trackPublications.values()) {
        const track = publication.track?.mediaStreamTrack;
        if (!track || publication.kind !== Track.Kind.Audio || publication.isMuted) continue;
        const isVoice = publication.source === Track.Source.Microphone;
        const remote = this.room.remoteParticipants.get(p.identity);
        tracks.set(track, (isVoice ? remote?.getVolume(Track.Source.Microphone) : undefined) ?? 1);
      }
    }
    return tracks;
  }

  /** Makin banyak orang makin kecil kotaknya, jadi cukup menerima gambar yang lebih kecil. */
  fitCameraQuality(shown: number) {
    const quality = shown <= 2 ? VideoQuality.HIGH : shown <= 9 ? VideoQuality.MEDIUM : VideoQuality.LOW;
    for (const p of this.room.remoteParticipants.values()) {
      p.getTrackPublication(Track.Source.Camera)?.setVideoQuality(quality);
    }
  }

  audioLevel(participantId: string): number {
    return this.participant(participantId)?.audioLevel ?? 0;
  }

  private participant(id: string): Participant | undefined {
    return id === this.room.localParticipant.identity
      ? this.room.localParticipant
      : (this.room.remoteParticipants.get(id) ?? this.roomShare?.room.remoteParticipants.get(id));
  }
}
