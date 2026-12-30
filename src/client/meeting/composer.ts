import type { ParticipantView } from "@/contracts";
import type { MediaRoom } from "@/client/gateways/media-room";
import { ASPECT, bestGrid, GAP } from "./grid";
import { drawShapes } from "./shape-canvas";
import type { MeetingStore } from "./store";

export const WIDTH = 1280;
export const HEIGHT = 720;
const MAX_TILES = 25;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Menyusun gambar rapat di kanvas; dipakai rekaman lokal maupun halaman perekam di server. */
export class SceneComposer {
  private readonly videos = new Map<MediaStreamTrack, HTMLVideoElement>();

  constructor(
    private readonly context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    private readonly store: MeetingStore,
    private readonly media: MediaRoom,
  ) {}

  /** Semua video yang harus tampil sudah punya gambar. */
  get ready() {
    return [...this.videos.values()].every((video) => video.videoWidth > 0);
  }

  release() {
    for (const video of this.videos.values()) video.srcObject = null;
    this.videos.clear();
  }

  draw() {
    const { view, activeSpeaker, annotations } = this.store.getState();
    if (!view) return;
    const { context } = this;
    context.fillStyle = "#0f1413";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    const used = new Set<MediaStreamTrack>();
    const people = view.participants;
    const sharer = [...people, ...(view.roomShare ? [view.roomShare] : [])]
      .filter((p) => p.share && p.share.kind !== "audio")
      .toSorted((a, b) => b.share!.startedAt - a.share!.startedAt)[0];

    if (sharer) {
      const video = this.video(sharer.id, "share", used);
      const whiteboard = sharer.share!.kind === "whiteboard";
      const aspect = video?.videoWidth ? video.videoWidth / video.videoHeight : ASPECT;
      const width = Math.min(WIDTH, HEIGHT * aspect);
      const box = { x: (WIDTH - width) / 2, y: (HEIGHT - width / aspect) / 2, width, height: width / aspect };
      if (whiteboard) {
        context.fillStyle = "#ffffff";
        context.fillRect(box.x, box.y, box.width, box.height);
      } else if (video) {
        context.drawImage(video, box.x, box.y, box.width, box.height);
      }
      drawShapes(context, annotations[sharer.id] ?? [], box);
      const speaker = people.find((p) => p.id === activeSpeaker) ?? sharer;
      this.person(speaker, { x: WIDTH - 256, y: 16, width: 240, height: 135 }, used);
    } else if (people.length === 0) {
      context.fillStyle = "#a5b3af";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = "24px sans-serif";
      context.fillText("Semua peserta sedang di breakout room", WIDTH / 2, HEIGHT / 2);
    } else {
      const spotlight = people.filter((p) => view.spotlight.includes(p.id));
      const shown = (spotlight.length > 0 ? spotlight : people).slice(0, MAX_TILES);
      const { columns, tileWidth } = bestGrid(shown.length, WIDTH - 2 * GAP, HEIGHT - 2 * GAP);
      const tileHeight = tileWidth / ASPECT;
      const rows = Math.ceil(shown.length / columns);
      const top = (HEIGHT - rows * tileHeight - (rows - 1) * GAP) / 2;
      shown.forEach((p, index) => {
        const row = Math.floor(index / columns);
        const inRow = Math.min(columns, shown.length - row * columns);
        const left = (WIDTH - inRow * tileWidth - (inRow - 1) * GAP) / 2;
        const x = left + (index % columns) * (tileWidth + GAP);
        this.person(p, { x, y: top + row * (tileHeight + GAP), width: tileWidth, height: tileHeight }, used);
      });
    }

    for (const [track, video] of this.videos) {
      if (used.has(track)) continue;
      video.srcObject = null;
      this.videos.delete(track);
    }
  }

  private person(p: ParticipantView, box: Box, used: Set<MediaStreamTrack>) {
    const { context } = this;
    const video = this.video(p.id, "cam", used);
    context.save();
    context.beginPath();
    context.roundRect(box.x, box.y, box.width, box.height, 10);
    context.clip();
    context.fillStyle = "#232b29";
    context.fillRect(box.x, box.y, box.width, box.height);
    context.textBaseline = "middle";
    if (video?.videoWidth) {
      const scale = Math.max(box.width / video.videoWidth, box.height / video.videoHeight);
      const [width, height] = [video.videoWidth * scale, video.videoHeight * scale];
      context.drawImage(video, box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height);
    } else {
      context.fillStyle = "#ffffff";
      context.textAlign = "center";
      context.font = `600 ${Math.max(14, box.height / 9)}px sans-serif`;
      context.fillText(p.name, box.x + box.width / 2, box.y + box.height / 2, box.width - 24);
    }
    if (video?.videoWidth) {
      context.textAlign = "left";
      context.font = "14px sans-serif";
      const width = Math.min(context.measureText(p.name).width, box.width - 28);
      context.fillStyle = "rgb(0 0 0 / 0.6)";
      context.fillRect(box.x + 6, box.y + box.height - 28, width + 12, 22);
      context.fillStyle = "#ffffff";
      context.fillText(p.name, box.x + 12, box.y + box.height - 16, box.width - 28);
    }
    context.restore();
  }

  private video(participantId: string, kind: "cam" | "share", used: Set<MediaStreamTrack>) {
    const track = this.media.videoTrack(participantId, kind)?.mediaStreamTrack;
    if (!track) return null;
    used.add(track);
    let video = this.videos.get(track);
    if (!video) {
      video = document.createElement("video");
      video.muted = true;
      video.srcObject = new MediaStream([track]);
      void video.play().catch(() => undefined);
      this.videos.set(track, video);
    }
    return video;
  }
}
