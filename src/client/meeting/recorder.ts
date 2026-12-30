import type { MediaRoom } from "@/client/gateways/media-room";
import { t } from "@/client/i18n";
import { HEIGHT, SceneComposer, WIDTH } from "./composer";
import type { MeetingStore } from "./store";

const FPS = 15;
const TYPES = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/webm;codecs=vp8,opus", "video/webm"];

/** Timer halaman melambat saat tab tersembunyi; timer di worker tidak. */
function createTicker(onTick: () => void) {
  const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${1000 / FPS})`]));
  const worker = new Worker(url);
  worker.onmessage = onTick;
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}

/** Merekam rapat di komputer sendiri: gambar disusun ulang di kanvas, semua suara dicampur. */
export class MeetingRecorder {
  readonly startedAt = Date.now();
  private readonly canvas = new OffscreenCanvas(WIDTH, HEIGHT);
  private readonly composer: SceneComposer;
  private readonly sources = new Map<MediaStreamTrack, { input: AudioNode; gain: GainNode }>();
  private readonly chunks: Blob[] = [];
  private audio: AudioContext | null = null;
  private output: MediaStreamAudioDestinationNode | null = null;
  private writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
  private recorder: MediaRecorder | null = null;
  private stopTicking = () => {};

  constructor(
    store: MeetingStore,
    private readonly media: MediaRoom,
  ) {
    this.composer = new SceneComposer(this.canvas.getContext("2d", { alpha: false })!, store, media);
  }

  get paused() {
    return this.recorder?.state === "paused";
  }

  start() {
    const mimeType = TYPES.find((type) => window.MediaRecorder?.isTypeSupported(type));
    if (!mimeType || !("MediaStreamTrackGenerator" in window)) {
      throw new Error(t("Merekam baru didukung di Chrome dan Edge."));
    }
    const picture = new MediaStreamTrackGenerator({ kind: "video" });
    this.writer = picture.writable.getWriter();
    this.audio = new AudioContext();
    this.output = this.audio.createMediaStreamDestination();
    this.recorder = new MediaRecorder(new MediaStream([picture, ...this.output.stream.getAudioTracks()]), {
      mimeType,
      videoBitsPerSecond: 2_500_000,
    });
    this.recorder.ondataavailable = ({ data }) => data.size > 0 && this.chunks.push(data);
    this.recorder.start(5000);
    this.stopTicking = createTicker(() => this.tick());
  }

  pause(paused: boolean) {
    if (paused) this.recorder?.pause();
    else this.recorder?.resume();
  }

  async stop(): Promise<Blob> {
    const { recorder } = this;
    if (recorder && recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
        recorder.stop();
      });
    }
    this.stopTicking();
    void this.writer?.close().catch(() => undefined);
    this.composer.release();
    void this.audio?.close();
    return new Blob(this.chunks, { type: recorder?.mimeType });
  }

  private tick() {
    this.mixAudio();
    this.composer.draw();
    // Encoder yang tertinggal cukup melewatkan frame, jangan menumpuknya di memori.
    if (!this.writer || (this.writer.desiredSize ?? 0) <= 0) return;
    const frame = new VideoFrame(this.canvas, { timestamp: performance.now() * 1000 });
    this.writer.write(frame).catch(() => frame.close());
  }

  private mixAudio() {
    const wanted = this.media.audioTracks();
    for (const [track, { input, gain }] of this.sources) {
      if (wanted.has(track)) continue;
      input.disconnect();
      gain.disconnect();
      this.sources.delete(track);
    }
    for (const [track, volume] of wanted) {
      let source = this.sources.get(track);
      if (!source) {
        const input = this.audio!.createMediaStreamSource(new MediaStream([track]));
        source = { input, gain: this.audio!.createGain() };
        input.connect(source.gain).connect(this.output!);
        this.sources.set(track, source);
      }
      source.gain.gain.value = volume;
    }
  }
}
