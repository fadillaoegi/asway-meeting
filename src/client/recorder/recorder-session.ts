import type { ServerMessage } from "@/contracts";
import { MediaRoom } from "@/client/gateways/media-room";
import { Signaling } from "@/client/gateways/signaling";
import { HEIGHT, SceneComposer, WIDTH } from "@/client/meeting/composer";
import { voiceVolume } from "@/client/meeting/listening";
import { annotationsAfter, annotationsIn, createMeetingStore } from "@/client/meeting/store";

/** Perekaman tetap dimulai walau ada kamera yang gambarnya belum datang selama ini. */
const PATIENCE_MS = 4000;
/** Sama dengan rekamannya. Menggambar lebih sering hanya menghabiskan CPU mesin perekam. */
const FRAME_MS = 1000 / 30;

/** Mesin perekam tidak tahu bahasa penonton rekaman, jadi ditulis dalam keduanya. */
const EMPTY_TEXT = "Semua peserta sedang di breakout room / Everyone is in breakout rooms";

/**
 * Peserta tak terlihat yang layarnya direkam. LiveKit Egress membuka halaman ini di Chrome dan
 * menunggu tulisan START_RECORDING dan END_RECORDING di console.
 */
export class RecorderSession {
  private readonly store = createMeetingStore();
  private readonly media = new MediaRoom(
    {
      onChange: () => this.adjust(),
      onSpeakers: (ids) => this.store.setState((s) => ({ activeSpeaker: ids[0] ?? s.activeSpeaker })),
      onAudioBlocked: () => {},
      onShareEnded: () => {},
      onDisconnected: () => this.end(),
      onRoomShareLost: () => {},
      onUndecryptable: () => {},
    },
    false,
  );
  private readonly signaling = new Signaling({
    onMessage: (message) => this.receive(message),
    onReconnecting: () => {},
    onLost: () => this.end(),
  });
  private composer: SceneComposer | null = null;
  private waitingSince: number | null = null;
  private drawnAt = 0;
  private started = false;
  private ended = false;

  async start(canvas: HTMLCanvasElement, access: { observer: string; url: string; token: string }) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.composer = new SceneComposer(canvas.getContext("2d", { alpha: false })!, this.store, this.media, () => EMPTY_TEXT);
    try {
      await Promise.all([
        this.signaling.observe(access.observer),
        this.media.connect({ room: "main", url: access.url, token: access.token }, null),
      ]);
    } catch (error) {
      console.error("Halaman perekam gagal tersambung:", error);
      return this.end();
    }
    this.waitingSince = performance.now();
    this.loop();
  }

  dispose() {
    this.ended = true;
    this.signaling.close();
    this.media.leaveRoomShare();
    void this.media.disconnect();
    this.composer?.release();
  }

  private loop = (now = 0) => {
    if (this.ended) return;
    requestAnimationFrame(this.loop);
    // Toleransi kecil, karena jadwal layar tidak persis kelipatan 1/30 detik.
    if (now - this.drawnAt < FRAME_MS - 4) return;
    this.drawnAt = now;
    this.composer!.draw();
    if (!this.started && this.isReady()) {
      this.started = true;
      console.log("START_RECORDING");
    }
  };

  private isReady() {
    const { view } = this.store.getState();
    if (!view) return false;
    if (performance.now() - this.waitingSince! > PATIENCE_MS) return true;
    const arrived = view.participants.every((p) => !p.cam || this.media.videoTrack(p.id, "cam"));
    return arrived && this.composer!.ready;
  }

  private end() {
    if (this.ended) return;
    console.log("END_RECORDING");
    this.dispose();
  }

  private receive(message: Exclude<ServerMessage, { type: "ack" }>) {
    switch (message.type) {
      case "state":
        this.store.setState(({ annotations }) => ({
          view: message.view,
          annotations: annotationsIn(message.view, annotations),
        }));
        if (!message.view.roomShare) this.media.leaveRoomShare();
        return this.adjust();
      case "observing":
        return this.store.setState({ annotations: message.annotations });
      case "annotation":
        return this.store.setState(({ annotations }) => ({
          annotations: annotationsAfter(annotations, message.sharerId, message.change),
        }));
      case "room_share":
        return void this.media.joinRoomShare(message.media, false, null).catch(() => undefined);
      case "closed":
        return this.end();
    }
  }

  /** Suara penerjemah tidak ikut; yang direkam adalah suara asli rapat. */
  private adjust() {
    const participants = this.store.getState().view?.participants ?? [];
    for (const p of participants) this.media.setVoiceVolume(p.id, voiceVolume(p, participants, null, false));
    this.media.fitCameraQuality(participants.length);
  }
}
