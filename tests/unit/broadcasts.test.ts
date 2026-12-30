import { beforeEach, describe, expect, it } from "vitest";
import { Broadcasts } from "../../src/application/broadcasts";
import type {
  ExportStatus,
  LiveSession,
  MediaExporter,
  MediaGateway,
  RecordingRepository,
} from "../../src/application/ports";
import { SessionRunner } from "../../src/application/session-runner";
import type { Recording } from "../../src/domain/recording/recording";
import { Meeting, DEFAULT_MEETING_OPTIONS } from "../../src/domain/meeting/meeting";
import { streamAddress } from "../../src/domain/session/broadcast";
import { MeetingSession } from "../../src/domain/session/meeting-session";
import { InMemorySessionStore } from "../../src/infrastructure/in-memory-session-store";

const CODE = "12345678901";
const TARGET = { url: "rtmp://a.rtmp.youtube.com/live2", key: "rahasia", watchUrl: null };

/** Mesin perekam tiruan yang keadaannya diatur oleh tes. */
class FakeExporter implements MediaExporter {
  jobs = new Map<string, ExportStatus>();
  stopped: string[] = [];
  addresses: string[] = [];
  observers: string[] = [];
  broken = false;
  onStart = async () => {};

  async record({ observer }: { observer: string }) {
    return this.start(observer);
  }
  async stream({ observer, address }: { observer: string; address: string }) {
    this.addresses.push(address);
    return this.start(observer);
  }
  private async start(observer: string) {
    if (this.broken) throw new Error("tidak ada yang menjawab");
    this.observers.push(observer);
    const id = `job-${this.jobs.size + 1}`;
    this.jobs.set(id, { state: "starting", file: null, retries: 0 });
    await this.onStart();
    return id;
  }
  async stop(id: string) {
    this.stopped.push(id);
  }
  async status() {
    return this.jobs;
  }
}

class FakeRecordings implements RecordingRepository {
  items = new Map<string, Recording>();
  find = async (id: string) => this.items.get(id) ?? null;
  findByKey = async () => null;
  listByMeeting = async () => [...this.items.values()];
  listUnfinished = async () => [...this.items.values()];
  save = async (recording: Recording) => void this.items.set(recording.id, recording);
  update = async (id: string, change: (recording: Recording) => void) => {
    const found = this.items.get(id);
    if (found) change(found);
  };
  delete = async (id: string) => void this.items.delete(id);
}

let exporter: FakeExporter;
let recordings: FakeRecordings;
let sessions: InMemorySessionStore;
let session: MeetingSession;
let broadcasts: Broadcasts;
let sent: { to: string; message: unknown }[];
let timers: (() => void)[];
let now: number;

beforeEach(() => setup());

function setup({ cloud = true, e2ee = false } = {}) {
  exporter = new FakeExporter();
  recordings = new FakeRecordings();
  sessions = new InMemorySessionStore();
  sent = [];
  timers = [];
  now = 1000;
  let ids = 0;
  const id = { uuid: () => `id-${++ids}`, random: () => 0, digits: () => "1", passcode: () => "a" };
  const clock = { now: () => now };
  const scheduler = { after: (_ms: number, task: () => void) => void timers.push(task) };
  const channel = { send: (to: string, message: unknown) => void sent.push({ to, message }), close: () => {} };
  const logger = { error: () => {} };
  const media: MediaGateway = {
    credentials: async () => ({ room: "", url: "", token: "" }),
    setPermissions: async () => {},
    mute: async () => {},
    disconnect: async () => {},
    closeRoom: async () => {},
  };
  const materials = {
    find: async () => ({ polls: [], breakout: [], whiteboard: [] }),
    save: async () => {},
    delete: async () => {},
  };
  const reports = { add: async () => {}, listByMeeting: async () => [] };
  const runner = new SessionRunner(sessions, media, channel, reports, materials, scheduler, id, clock, logger);
  broadcasts = new Broadcasts(exporter, sessions, recordings, runner, channel, id, clock, scheduler, logger);

  session = new MeetingSession({
    code: CODE,
    hostKey: "123456",
    maxParticipants: 10,
    waitingRoom: false,
    muteOnEntry: false,
    cloud,
    e2ee,
  });
  const live: LiveSession = {
    session,
    meeting: new Meeting({
      code: CODE,
      topic: "Rapat uji",
      kind: "instant",
      passcode: "abc",
      hostKey: "123456",
      ownerId: "pemilik",
      claimToken: null,
      createdAt: 0,
      schedule: null,
      options: { ...DEFAULT_MEETING_OPTIONS, e2ee },
    }),
    room: "ruang",
    endsAt: null,
    appliedPermissions: new Map(),
    mediaQueue: Promise.resolve(),
    scheduledDeadline: null,
    savedMaterials: 0,
    roomShare: new Map(),
    observers: new Map(),
  };
  sessions.set(CODE, live);
  for (const name of ["host", "budi"]) {
    session.join({
      id: name,
      tabId: `tab-${name}`,
      deviceId: `device-${name}`,
      name,
      isOwner: name === "host",
      canJoinBeforeHost: false,
      now: 1000,
    });
  }
}

/** Menjalankan satu putaran pemeriksaan mesin perekam. */
async function tick() {
  for (const task of timers.splice(0)) task();
  for (let i = 0; i < 50; i++) await Promise.resolve();
}
const set = (job: string, state: ExportStatus["state"], file: ExportStatus["file"] = null, retries = 0) =>
  exporter.jobs.set(job, { state, file, retries });
const recording = () => [...recordings.items.values()][0];
const parts = () => recording().parts.map((part) => part.status);
const failures = () => sent.filter(({ message }) => JSON.stringify(message).includes("broadcast_failed"));

describe("rekaman cloud", () => {
  it("baru dinyatakan merekam setelah mesinnya benar-benar jalan", async () => {
    await broadcasts.record(CODE, "host", "start");
    expect(session.broadcast.recording?.status).toBe("starting");
    set("job-1", "running");
    await tick();
    expect(session.broadcast.recording?.status).toBe("on");
  });

  it("melanjutkan sebagai bagian baru, walau bagian lama belum selesai dirapikan", async () => {
    await broadcasts.record(CODE, "host", "start");
    set("job-1", "running");
    await tick();
    await broadcasts.record(CODE, "host", "pause");
    expect(exporter.stopped).toEqual(["job-1"]);
    await broadcasts.record(CODE, "host", "resume");
    set("job-1", "complete", { durationMs: 5000, bytes: 10 });
    set("job-2", "running");
    await tick();
    expect(parts()).toEqual(["ready", "recording"]);
    expect(session.broadcast.recording?.status).toBe("on");
    expect(failures()).toHaveLength(0);
  });

  it("ikut berhenti saat rapat berakhir", async () => {
    await broadcasts.record(CODE, "host", "start");
    set("job-1", "running");
    await tick();
    sessions.delete(CODE);
    await tick();
    expect(exporter.stopped).toEqual(["job-1"]);
    set("job-1", "complete", { durationMs: 5000, bytes: 10 });
    await tick();
    expect(parts()).toEqual(["ready"]);
  });

  it("tidak meninggalkan catatan bila dibatalkan sebelum sempat merekam", async () => {
    await broadcasts.record(CODE, "host", "start");
    await broadcasts.record(CODE, "host", "stop");
    set("job-1", "failed");
    await tick();
    expect(recordings.items.size).toBe(0);
    expect(failures()).toHaveLength(0);
  });

  it("menghentikan mesin bila host berubah pikiran selagi mesinnya disiapkan", async () => {
    exporter.onStart = async () => {
      session.stopCloudRecording("host");
    };
    await broadcasts.record(CODE, "host", "start");
    expect(exporter.stopped).toEqual(["job-1"]);
  });

  it("memberi tahu host, bukan peserta, bila mesinnya mati atau tidak menjawab", async () => {
    await broadcasts.record(CODE, "host", "start");
    set("job-1", "running");
    await tick();
    set("job-1", "failed");
    await tick();
    expect(session.broadcast.recording).toBeNull();
    expect(parts()).toEqual(["failed"]);
    expect(failures().map(({ to }) => to)).toEqual(["host"]);

    exporter.broken = true;
    await broadcasts.record(CODE, "host", "start");
    expect(session.broadcast.recording).toBeNull();
    expect(failures()).toHaveLength(2);
  });

  it("merapikan rekaman yang tertinggal saat server mati", async () => {
    await broadcasts.record(CODE, "host", "start");
    sessions.delete(CODE);
    timers = [];
    const leftover = recording();
    setup();
    recordings.items.set(leftover.id, leftover);
    set("job-1", "running");
    await broadcasts.recover();
    await tick();
    expect(exporter.stopped).toEqual(["job-1"]);
    set("job-1", "complete", { durationMs: 5000, bytes: 10 });
    await tick();
    expect(parts()).toEqual(["ready"]);
  });

  it("hanya untuk host dan co-host, dan tidak pada rapat E2EE atau server tanpa mesin perekam", async () => {
    await expect(broadcasts.record(CODE, "budi", "start")).rejects.toThrow(/host atau co-host/);
    setup({ e2ee: true });
    await expect(broadcasts.record(CODE, "host", "start")).rejects.toThrow(/terenkripsi/);
    setup({ cloud: false });
    await expect(broadcasts.record(CODE, "host", "start")).rejects.toThrow(/belum aktif/);
  });
});

describe("halaman perekam", () => {
  it("menerima keadaan rapat tanpa passcode dan tidak dihitung sebagai peserta", async () => {
    await broadcasts.record(CODE, "host", "start");
    const [observer] = exporter.observers;
    broadcasts.observe(observer, () => {});
    const views = sent.filter(({ to }) => to === observer).map(({ message }) => message);
    expect(views[0]).toMatchObject({ type: "observing" });
    expect(views.at(-1)).toMatchObject({ type: "state", view: { passcode: "", hostKey: null } });
    expect(views.at(-1)).toHaveProperty("view.participants.length", 2);
  });

  it("ditolak dengan kunci palsu atau setelah perekaman selesai", async () => {
    expect(() => broadcasts.observe(`${CODE}.palsu`, () => {})).toThrow(/sudah selesai/);
    await broadcasts.record(CODE, "host", "start");
    const [observer] = exporter.observers;
    set("job-1", "failed");
    await tick();
    expect(() => broadcasts.observe(observer, () => {})).toThrow(/sudah selesai/);
  });
});

describe("live streaming", () => {
  it("mengirim ke alamat lengkap tanpa membocorkan stream key", async () => {
    await broadcasts.startStream(CODE, "host", TARGET);
    expect(exporter.addresses).toEqual(["rtmp://a.rtmp.youtube.com/live2/rahasia"]);
    set("job-1", "running");
    await tick();
    expect(session.broadcast.stream).toMatchObject({ status: "live", service: "youtube.com" });
    expect(JSON.stringify(sent)).not.toContain("rahasia");
    await broadcasts.stopStream(CODE, "host");
    expect(exporter.stopped).toEqual(["job-1"]);
  });

  it("memulai ulang siaran yang putus, dan menyerah bila tujuannya menolak", async () => {
    await broadcasts.startStream(CODE, "host", TARGET);
    set("job-1", "running");
    await tick();
    now += 60_000;
    set("job-1", "running", null, 1);
    await tick();
    expect(session.broadcast.stream?.status).toBe("starting");
    expect(exporter.stopped).toEqual(["job-1"]);
    set("job-1", "complete");
    set("job-2", "running");
    await tick();
    expect(session.broadcast.stream?.status).toBe("live");
    expect(failures()).toHaveLength(0);

    now += 60_000;
    set("job-2", "running", null, 1);
    await tick();
    set("job-3", "failed");
    await tick();
    expect(session.broadcast.stream).toBeNull();
    expect(failures()).toHaveLength(1);
  });

  it("tidak mengulang siaran yang putus begitu dimulai", async () => {
    await broadcasts.startStream(CODE, "host", TARGET);
    set("job-1", "running", null, 1);
    await tick();
    expect(session.broadcast.stream).toBeNull();
    expect(exporter.jobs.size).toBe(1);
    expect(failures()).toHaveLength(1);
  });

  it("hanya bisa dimulai host", async () => {
    session.setCohost("host", "budi", true);
    await expect(broadcasts.startStream(CODE, "budi", TARGET)).rejects.toThrow(/Hanya host/);
  });

  it("menolak alamat yang bukan RTMP", () => {
    for (const url of ["https://youtube.com/live2", "rtmp://youtube.com", "rtmp:// /live"]) {
      expect(() => streamAddress({ ...TARGET, url })).toThrow(/URL streaming/);
    }
    expect(() => streamAddress({ ...TARGET, key: "a b" })).toThrow(/Stream key/);
  });
});
