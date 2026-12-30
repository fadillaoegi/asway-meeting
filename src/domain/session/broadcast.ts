import { DomainError } from "../shared/domain-error";

/** starting: mesin perekam sedang disiapkan, jadi belum ada yang terekam. */
export interface CloudRecording {
  readonly id: string;
  status: "starting" | "on" | "paused";
  /** Yang memulai; orang ini tidak perlu diberi tahu bahwa rapat direkam. */
  readonly startedBy: string;
}

export interface LiveStream {
  readonly id: string;
  status: "starting" | "live";
  readonly startedBy: string;
  /** Nama layanan tujuan yang boleh dilihat semua orang, misalnya "youtube.com". */
  readonly service: string;
  /** Halaman untuk menonton, bila host mengisinya. */
  readonly watchUrl: string | null;
}

export interface StreamTarget {
  /** rtmp:// atau rtmps:// */
  url: string;
  key: string;
  watchUrl: string | null;
}

/** Alamat tujuan lengkap. Memuat stream key, jadi tidak boleh disimpan atau dikirim ke peserta. */
export function streamAddress({ url, key }: StreamTarget): string {
  const base = url.trim().replace(/\/+$/, "");
  if (!/^rtmps?:\/\/[^\s/]+\/\S+$/i.test(base)) {
    throw new DomainError("invalid", "URL streaming harus seperti rtmp://alamat-server/aplikasi.");
  }
  if (!/^\S+$/.test(key.trim())) throw new DomainError("invalid", "Stream key wajib diisi tanpa spasi.");
  return `${base}/${key.trim()}`;
}

function serviceName(url: string): string {
  const host = url.trim().replace(/^rtmps?:\/\//i, "").split(/[/:]/)[0].toLowerCase();
  const isName = /\.[a-z]+$/.test(host);
  return isName ? host.split(".").slice(-2).join(".") : "server sendiri";
}

/** Rekaman cloud dan live streaming yang sedang berjalan di satu rapat. */
export class Broadcast {
  recording: CloudRecording | null = null;
  stream: LiveStream | null = null;

  startRecording(id: string, startedBy: string) {
    if (this.recording) throw new DomainError("invalid", "Rapat ini sudah direkam ke cloud.");
    this.recording = { id, status: "starting", startedBy };
  }

  pauseRecording() {
    const recording = this.requireRecording();
    if (recording.status === "starting") {
      throw new DomainError("invalid", "Rekaman masih disiapkan. Coba sebentar lagi.");
    }
    recording.status = "paused";
  }

  resumeRecording() {
    const recording = this.requireRecording();
    if (recording.status !== "paused") throw new DomainError("invalid", "Rekaman tidak sedang dijeda.");
    recording.status = "starting";
  }

  /** Mesin perekam sudah benar-benar merekam. */
  recordingStarted(id: string) {
    if (this.recording?.id === id && this.recording.status === "starting") this.recording.status = "on";
  }

  stopRecording() {
    this.recording = null;
  }

  startStream(id: string, startedBy: string, target: StreamTarget) {
    if (this.stream) throw new DomainError("invalid", "Rapat ini sudah disiarkan langsung.");
    this.stream = {
      id,
      status: "starting",
      startedBy,
      service: serviceName(target.url),
      watchUrl: target.watchUrl,
    };
  }

  streamStarted(id: string) {
    if (this.stream?.id === id) this.stream.status = "live";
  }

  /** Sambungan ke layanan tujuan putus dan sedang dicoba lagi. */
  streamInterrupted(id: string) {
    if (this.stream?.id === id) this.stream.status = "starting";
  }

  stopStream() {
    this.stream = null;
  }

  private requireRecording(): CloudRecording {
    if (!this.recording) throw new DomainError("invalid", "Rapat ini tidak sedang direkam ke cloud.");
    return this.recording;
  }
}
