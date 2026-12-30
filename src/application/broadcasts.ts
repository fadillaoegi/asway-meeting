import { isUnfinished, type Recording, type RecordingPart } from "../domain/recording/recording";
import { type StreamTarget, streamAddress } from "../domain/session/broadcast";
import type { MeetingSession } from "../domain/session/meeting-session";
import type { BroadcastKind } from "../domain/session/types";
import { DomainError } from "../domain/shared/domain-error";
import type {
  Clock,
  ExportStatus,
  IdGenerator,
  LiveSession,
  Logger,
  MediaExporter,
  ParticipantChannel,
  RecordingRepository,
  Scheduler,
  SessionStore,
} from "./ports";
import type { SessionRunner } from "./session-runner";
import { createObserver } from "./session-view";

const POLL_MS = 1500;
/** Mesin perekam yang tidak mengenal pekerjaannya sebanyak ini berturut-turut dianggap gagal. */
const MAX_UNKNOWN = 10;

/** Siaran yang putus sebelum selama ini tidak dimulai ulang; URL atau stream key-nya mungkin salah. */
const MIN_LIVE_MS = 30_000;
/** Pekerjaan yang tidak kunjung selesai setelah dihentikan dilepas, supaya tidak diperiksa selamanya. */
const STOP_TIMEOUT_MS = 10 * 60_000;

const UNAVAILABLE = "Mesin perekam tidak menjawab atau sedang penuh. Coba lagi sebentar.";
const REFUSED = "Server tujuan menolak atau memutus siaran. Periksa URL dan stream key.";

interface Job {
  id: string;
  what: BroadcastKind;
  code: string;
  /** null untuk pekerjaan peninggalan server yang sempat mati. */
  live: LiveSession | null;
  /** Id rekaman atau siaran di sesi rapat. */
  target: string;
  partId: string | null;
  observer: string | null;
  stopping: boolean;
  stoppedAt: number;
  runningSince: number;
  /** Memulai siaran yang sama sebagai pekerjaan baru; hanya untuk live streaming. */
  restart: (() => Promise<void>) | null;
  running: boolean;
  unknown: number;
}

export type RecordAction = "start" | "pause" | "resume" | "stop";

/**
 * Menjalankan rekaman cloud dan live streaming. Yang diinginkan host dicatat di sesi rapat, lalu
 * kelas ini membuat mesin perekam mengikutinya, termasuk saat rapat berakhir atau mesinnya mati.
 */
export class Broadcasts {
  private readonly jobs = new Map<string, Job>();
  private watching = false;
  private unreachable = false;

  constructor(
    private readonly exporter: MediaExporter | null,
    private readonly sessions: SessionStore,
    private readonly recordings: RecordingRepository,
    private readonly runner: SessionRunner,
    private readonly channel: ParticipantChannel,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly scheduler: Scheduler,
    private readonly logger: Logger,
  ) {}

  async record(code: string, actorId: string, action: RecordAction): Promise<void> {
    if (action === "start") {
      const id = this.ids.uuid();
      await this.runner.run(code, (session) => session.startCloudRecording(actorId, id));
      return this.startPart(code, id);
    }
    if (action === "resume") {
      const id = await this.runner.run(code, (session) => {
        session.resumeCloudRecording(actorId);
        return session.broadcast.recording!.id;
      });
      return this.startPart(code, id);
    }
    await this.runner.run(code, (session) =>
      action === "pause" ? session.pauseCloudRecording(actorId) : session.stopCloudRecording(actorId),
    );
    await this.stopUnwanted();
  }

  async startStream(code: string, actorId: string, target: StreamTarget): Promise<void> {
    const address = streamAddress(target);
    const id = this.ids.uuid();
    await this.runner.run(code, (session) => session.startStream(actorId, id, target));
    await this.launch(code, "stream", id, null, (room, observer) =>
      this.exporter!.stream({ room, observer, address }),
    );
  }

  async stopStream(code: string, actorId: string): Promise<void> {
    await this.runner.run(code, (session) => session.stopStream(actorId));
    await this.stopUnwanted();
  }

  /** Halaman perekam masuk memakai kunci yang dibuat untuk satu pekerjaan. */
  observe(token: string, onAccepted: (code: string) => void) {
    const [code] = token.split(".");
    if (!this.sessions.get(code)?.observers.has(token)) {
      throw new DomainError("not_found", "Perekaman ini sudah selesai.");
    }
    onAccepted(code);
    this.runner.greetObserver(code, token);
  }

  /** Rekaman yang belum selesai saat server mati dihentikan, lalu filenya dicatat. */
  async recover(): Promise<void> {
    if (!this.exporter) return;
    for (const recording of await this.recordings.listUnfinished()) {
      for (const part of recording.parts.filter(isUnfinished)) {
        this.jobs.set(part.jobId, {
          id: part.jobId,
          what: "recording",
          code: recording.meetingCode,
          live: null,
          target: recording.id,
          partId: part.id,
          observer: null,
          stopping: part.status === "processing",
          stoppedAt: this.clock.now(),
          runningSince: 0,
          restart: null,
          running: true,
          unknown: 0,
        });
      }
    }
    this.watch();
  }

  private async startPart(code: string, recordingId: string) {
    const live = this.sessions.get(code);
    if (!live) return;
    const existing = await this.recordings.find(recordingId);
    const startedAt = this.clock.now();
    const partId = this.ids.uuid();
    const file = `${recordingId}-${partId.slice(0, 8)}.mp4`;
    await this.launch(
      code,
      "recording",
      recordingId,
      partId,
      (room, observer) => this.exporter!.record({ room, observer, file }),
      async (jobId) => {
        const part: RecordingPart = {
          id: partId,
          jobId,
          file,
          status: "recording",
          startedAt,
          durationMs: 0,
          bytes: 0,
        };
        if (existing) return this.recordings.update(recordingId, ({ parts }) => void parts.push(part));
        const recording: Recording = {
          id: recordingId,
          meetingCode: code,
          topic: live.meeting.props.topic,
          startedAt,
          parts: [part],
          ownerKey: this.ids.uuid(),
          shareKey: null,
        };
        return this.recordings.save(recording);
      },
    );
  }

  private async launch(
    code: string,
    what: BroadcastKind,
    target: string,
    partId: string | null,
    start: (room: string, observer: string) => Promise<string>,
    onStarted?: (jobId: string) => Promise<void>,
  ) {
    const live = this.sessions.get(code);
    if (!live) return;
    const observer = `${code}.${this.ids.uuid()}`;
    live.observers.set(observer, createObserver(observer));
    let id: string;
    try {
      id = await start(live.room, observer);
    } catch (error) {
      this.logger.error("Mesin perekam gagal dimulai", error);
      live.observers.delete(observer);
      return this.change(code, live, (session) => session.broadcastFailed(what, target, UNAVAILABLE));
    }
    await onStarted?.(id);
    this.jobs.set(id, {
      id,
      what,
      code,
      live,
      target,
      partId,
      observer,
      stopping: false,
      stoppedAt: 0,
      runningSince: 0,
      restart: what === "stream" ? () => this.launch(code, what, target, partId, start) : null,
      running: false,
      unknown: 0,
    });
    // Host bisa saja sudah menghentikannya selagi mesin perekam disiapkan.
    await this.stopUnwanted();
    this.watch();
  }

  private isWanted({ live, code, what, target }: Job): boolean {
    if (!live || this.sessions.get(code) !== live) return false;
    const current = live.session.broadcast[what];
    return current?.id === target && current.status !== "paused";
  }

  private async stopUnwanted() {
    for (const job of [...this.jobs.values()]) {
      if (!job.stopping && !this.isWanted(job)) await this.stopJob(job);
    }
  }

  private async stopJob(job: Job) {
    job.stopping = true;
    job.stoppedAt = this.clock.now();
    try {
      await this.updatePart(job, (part) => {
        part.status = "processing";
      });
      await this.exporter!.stop(job.id);
    } catch (error) {
      // Dicoba lagi pada pemeriksaan berikutnya, selama memang tidak diinginkan.
      job.stopping = this.isWanted(job);
      this.logger.error("Mesin perekam gagal dihentikan", error);
    }
  }

  private watch() {
    if (this.watching || this.jobs.size === 0) return;
    this.watching = true;
    this.scheduler.after(POLL_MS, () => {
      void this.poll()
        .then(() => {
          this.unreachable = false;
        })
        .catch((error) => {
          if (!this.unreachable) this.logger.error("Status perekaman gagal dibaca", error);
          this.unreachable = true;
        })
        .finally(() => {
          this.watching = false;
          this.watch();
        });
    });
  }

  private async poll() {
    await this.stopUnwanted();
    const statuses = await this.exporter!.status([...this.jobs.keys()]);
    for (const job of [...this.jobs.values()]) {
      const status = statuses.get(job.id);
      if (!status) {
        if (++job.unknown >= MAX_UNKNOWN) await this.finish(job, null);
        continue;
      }
      job.unknown = 0;
      if (status.state === "running" && !job.running) {
        job.running = true;
        job.runningSince = this.clock.now();
        await this.change(job.code, job.live, ({ broadcast }) =>
          job.what === "recording" ? broadcast.recordingStarted(job.target) : broadcast.streamStarted(job.target),
        );
      }
      if (status.retries > 0 && !job.stopping) {
        await this.reconnectStream(job);
        continue;
      }
      const expired = job.stopping && this.clock.now() - job.stoppedAt > STOP_TIMEOUT_MS;
      if (expired || status.state === "complete" || status.state === "failed") {
        await this.finish(job, status.file);
      }
    }
  }

  /**
   * Bila sambungan ke tujuan putus, mesin perekam mencoba tanpa batas, tetap mengaku berjalan, dan bisa
   * macet. Pekerjaan baru lebih pasti: ia langsung tersambung, atau langsung gagal.
   */
  private async reconnectStream(job: Job) {
    const wasLive = job.running && this.clock.now() - job.runningSince >= MIN_LIVE_MS;
    if (!wasLive || !this.isWanted(job)) {
      await this.change(job.code, job.live, (session) => session.broadcastFailed(job.what, job.target, REFUSED));
      return this.stopUnwanted();
    }
    await this.change(job.code, job.live, ({ broadcast }) => broadcast.streamInterrupted(job.target));
    await this.stopJob(job);
    await job.restart?.();
  }

  private async finish(job: Job, file: ExportStatus["file"]) {
    this.jobs.delete(job.id);
    if (job.observer) {
      job.live?.observers.delete(job.observer);
      this.channel.send(job.observer, { type: "closed", reason: "ended" });
      this.channel.close(job.observer);
    }
    if (job.partId) await this.finishPart(job, file);
    // Bagian lama boleh selesai setelah rekamannya dilanjutkan; itu bukan kegagalan.
    if (job.stopping || !this.isWanted(job)) return;
    await this.change(job.code, job.live, (session) =>
      session.broadcastFailed(
        job.what,
        job.target,
        job.what === "stream" ? REFUSED : job.running ? "Mesin perekam berhenti di tengah jalan." : UNAVAILABLE,
      ),
    );
  }

  private async finishPart(job: Job, file: ExportStatus["file"]) {
    // Dihentikan sebelum ada yang sempat terekam: tidak ada yang perlu ditampilkan.
    const discarded = !file && job.stopping && !job.running;
    let left = 0;
    await this.recordings.update(job.target, (recording) => {
      if (discarded) recording.parts = recording.parts.filter((part) => part.id !== job.partId);
      left = recording.parts.length;
      const part = recording.parts.find(({ id }) => id === job.partId);
      if (part) Object.assign(part, file ? { status: "ready", ...file } : { status: "failed" });
    });
    if (discarded && left === 0) await this.recordings.delete(job.target);
  }

  private async updatePart(job: Job, change: (part: RecordingPart) => void) {
    if (!job.partId) return;
    await this.recordings.update(job.target, ({ parts }) => {
      const part = parts.find(({ id }) => id === job.partId);
      if (part) change(part);
    });
  }

  /** Rapat boleh jadi sudah berakhir, atau dimulai lagi sebagai sesi baru. */
  private async change(code: string, live: LiveSession | null, change: (session: MeetingSession) => void) {
    if (live && this.sessions.get(code) === live) await this.runner.run(code, change);
  }
}
