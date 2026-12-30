import { beforeEach, describe, expect, it } from "vitest";
import { assertBreakoutPlan } from "../../src/domain/session/breakout";
import { MeetingSession } from "../../src/domain/session/meeting-session";
import type { PollDraft } from "../../src/domain/session/polls";

let session: MeetingSession;
const T0 = 1_000_000;

beforeEach(() => {
  session = new MeetingSession({
    code: "12345678901",
    hostKey: "123456",
    maxParticipants: 100,
    waitingRoom: false,
    muteOnEntry: false,
  });
  for (const id of ["host", "budi", "cici", "dedi"]) join(id);
  session.pullEvents();
});

function join(id: string) {
  session.join({
    id,
    tabId: `tab-${id}`,
    deviceId: `device-${id}`,
    name: id,
    isOwner: id === "host",
    canJoinBeforeHost: false,
    now: T0,
  });
}
const room = (id: string) => session.require(id).room;
const say = (from: string, to: Parameters<MeetingSession["sendChat"]>[1]["to"]) =>
  session.sendChat(from, { id: crypto.randomUUID(), to, text: "halo", file: null }, T0);

describe("breakout rooms", () => {
  it("membagi otomatis secara merata tanpa host", () => {
    session.createBreakout("host", 2, "auto", () => 0.5);
    const assigned = [...session.breakout.assignments.values()];
    expect(session.breakout.assignments.has("host")).toBe(false);
    expect(assigned.filter((id) => id === "r1")).toHaveLength(2);
    expect(assigned.filter((id) => id === "r2")).toHaveLength(1);
  });

  it("mengundang dulu, atau memindahkan langsung bila diatur begitu", () => {
    session.createBreakout("host", 1, "auto", () => 0);
    session.openBreakout("host", T0);
    expect(room("budi")).toBeNull();
    session.joinBreakout("budi", "r1");
    expect(room("budi")).toBe("r1");
    session.updateBreakoutOptions("host", { countdownSeconds: 0, autoMove: true });
    session.closeBreakout("host", T0);
    session.openBreakout("host", T0);
    expect(room("cici")).toBe("r1");
  });

  it("peserta hanya bisa masuk room miliknya kecuali boleh memilih", () => {
    session.createBreakout("host", 2, "manual", () => 0);
    session.assignBreakout("host", "budi", "r1");
    session.openBreakout("host", T0);
    expect(() => session.joinBreakout("budi", "r2")).toThrow(/tidak ditempatkan/);
    session.joinBreakout("host", "r2");
    session.updateBreakoutOptions("host", { allowChoose: true });
    session.joinBreakout("budi", "r2");
    expect(room("budi")).toBe("r2");
  });

  it("memisahkan chat, share, dan mute all per room", () => {
    session.createBreakout("host", 1, "manual", () => 0);
    session.updateBreakoutOptions("host", { autoMove: true });
    session.assignBreakout("host", "budi", "r1");
    session.assignBreakout("host", "cici", "r1");
    session.openBreakout("host", T0);
    say("budi", "everyone");
    expect(session.chatFor("cici")).toHaveLength(1);
    expect(session.chatFor("host")).toHaveLength(0);
    expect(() => say("budi", { participantId: "dedi" })).toThrow(/room lain/);

    session.startShare("budi", "screen", T0);
    session.startShare("dedi", "screen", T0);
    expect(session.require("budi").share).not.toBeNull();

    session.reportMedia("budi", true, false);
    session.reportMedia("dedi", true, false);
    session.muteAll("host", true);
    expect(session.require("budi").mic).toBe(true);
    expect(session.require("dedi").mic).toBe(false);
  });

  it("melarang kembali lebih awal, tetapi membolehkan saat hitung mundur", () => {
    session.createBreakout("host", 1, "auto", () => 0);
    session.updateBreakoutOptions("host", { autoMove: true, allowReturn: false });
    session.openBreakout("host", T0);
    expect(() => session.returnToMain("budi")).toThrow();
    session.closeBreakout("host", T0);
    session.returnToMain("budi");
    expect(room("cici")).toBe("r1");
    session.tick(T0 + 59_999);
    expect(room("cici")).toBe("r1");
    session.tick(T0 + 60_000);
    expect(room("cici")).toBeNull();
    expect(session.breakout.status).toBe("draft");
  });

  it("timer menutup room lalu menjalankan hitung mundur", () => {
    session.createBreakout("host", 1, "auto", () => 0);
    session.updateBreakoutOptions("host", { autoMove: true, durationMinutes: 1, countdownSeconds: 10 });
    session.openBreakout("host", T0);
    expect(session.nextDeadline()).toBe(T0 + 60_000);
    session.tick(T0 + 60_000);
    expect(session.nextDeadline()).toBe(T0 + 70_000);
    session.tick(T0 + 70_000);
    expect(room("budi")).toBeNull();
    expect(session.nextDeadline()).toBeNull();
  });

  it("peserta tidak bisa mengatur breakout rooms", () => {
    expect(() => session.createBreakout("budi", 2, "auto", () => 0)).toThrow();
    session.createBreakout("host", 1, "auto", () => 0);
    expect(() => session.openBreakout("budi", T0)).toThrow();
    expect(() => session.askBreakoutHelp("budi")).toThrow();
  });
});

describe("polling", () => {
  const draft = (changes: Partial<PollDraft> = {}): PollDraft => ({
    id: "p1",
    title: "Makan siang",
    anonymous: false,
    quiz: false,
    questions: [{ id: "q1", type: "single", text: "Di mana?", options: ["A", "B"], correct: [] }],
    ...changes,
  });

  it("menghitung suara dan menolak jawaban ganda atau tidak lengkap", () => {
    session.savePoll("host", draft());
    session.managePoll("host", "p1", "launch");
    expect(() => session.submitPoll("budi", "p1", {})).toThrow(/Jawab dulu/);
    expect(() => session.submitPoll("budi", "p1", { q1: [0, 1] })).toThrow(/Jawab dulu/);
    expect(() => session.submitPoll("budi", "p1", { q1: [7] })).toThrow(/Jawab dulu/);
    session.submitPoll("budi", "p1", { q1: [1] });
    expect(() => session.submitPoll("budi", "p1", { q1: [0] })).toThrow(/sudah menjawab/);
    session.managePoll("host", "p1", "end");
    expect(() => session.submitPoll("cici", "p1", { q1: [0] })).toThrow(/ditutup/);
  });

  it("polling anonim tidak menyimpan nama", () => {
    session.savePoll("host", draft({ anonymous: true }));
    session.managePoll("host", "p1", "launch");
    session.submitPoll("budi", "p1", { q1: [1] });
    expect([...session.polls.all()[0].responses.values()][0].name).toBe("Anonim");
  });

  it("kuis wajib punya jawaban benar, dan hanya satu polling berjalan", () => {
    expect(() => session.savePoll("host", draft({ quiz: true }))).toThrow(/Tandai jawaban/);
    session.savePoll("host", draft());
    session.savePoll("host", draft({ id: "p2" }));
    session.managePoll("host", "p1", "launch");
    expect(() => session.managePoll("host", "p2", "launch")).toThrow(/polling lain/);
    expect(() => session.managePoll("budi", "p1", "end")).toThrow();
  });
});

describe("interpretasi bahasa", () => {
  const team = [{ participantId: "budi", languages: ["id-ID", "en-US"] as [string, string] }];

  it("penerjemah berbicara di saluran bahasanya dan bisa berganti arah", () => {
    session.setInterpretation("host", true, team);
    expect(session.interpretation.channelOf("budi")).toBe("en-US");
    expect(session.interpretation.channelOf("cici")).toBeNull();
    session.switchInterpretationChannel("budi", "id-ID");
    expect(session.interpretation.channelOf("budi")).toBe("id-ID");
    expect(() => session.switchInterpretationChannel("budi", "ja-JP")).toThrow();
    expect(() => session.switchInterpretationChannel("cici", "en-US")).toThrow();
    session.setInterpretation("host", false, team);
    expect(session.interpretation.channelOf("budi")).toBeNull();
  });

  it("hanya host yang mengatur, dan berhenti saat penerjemah terakhir pergi", () => {
    expect(() => session.setInterpretation("budi", true, team)).toThrow();
    expect(() => session.setInterpretation("host", true, [])).toThrow(/Tunjuk penerjemah/);
    expect(() =>
      session.setInterpretation("host", true, [{ participantId: "budi", languages: ["en-US", "en-US"] }]),
    ).toThrow(/berbeda/);
    session.setInterpretation("host", true, team);
    session.leave("budi", T0);
    expect(session.interpretation.active).toBe(false);
  });
});

describe("bahan rapat", () => {
  const shape = { id: "s", tool: "pen" as const, color: "#000000", width: 2, points: [[0, 0]] as [number, number][] };
  const reopen = (materials: ReturnType<MeetingSession["materials"]>, e2ee = false) => {
    session = new MeetingSession({
      code: "12345678901", hostKey: "123456", maxParticipants: 100, waitingRoom: false, muteOnEntry: false, e2ee, materials,
    });
    for (const id of ["host", "budi"]) join(id);
  };

  it("whiteboard host kembali di rapat berikutnya, tetapi tidak untuk peserta", () => {
    session.startShare("host", "whiteboard", T0);
    session.annotate("host", "host", shape);
    session.leave("host", T0, "budi");
    reopen(session.materials());
    session.startShare("budi", "whiteboard", T0);
    expect(session.annotationsFor({ room: null }).budi).toBeUndefined();
    session.stopShare("budi", "budi");
    session.startShare("host", "whiteboard", T0);
    expect(session.annotationsFor({ room: null }).host).toHaveLength(1);
  });

  it("polling tersimpan sebagai draf tanpa jawaban", () => {
    const question = { id: "q", type: "single" as const, text: "?", options: ["A", "B"], correct: [] };
    session.savePoll("host", { id: "p", title: "Uji", anonymous: false, quiz: false, questions: [question] });
    session.managePoll("host", "p", "launch");
    session.submitPoll("budi", "p", { q: [0] });
    reopen(session.materials());
    expect(session.polls.all()[0]).toMatchObject({ title: "Uji", status: "draft" });
    expect(session.polls.all()[0].responses.size).toBe(0);
  });

  it("breakout yang disiapkan mengenali nama, termasuk yang masuk belakangan", () => {
    const breakout = [
      { name: "Tim A", members: [" BUDI "] },
      { name: "Tim B", members: ["dodi"] },
    ];
    expect(() => assertBreakoutPlan([...breakout, { name: "C", members: ["Budi"] }])).toThrow(/lebih dari sekali/);
    reopen({ polls: [], breakout, whiteboard: [] });
    session.createBreakout("host", 2, "prepared", () => 0);
    const [a, b] = session.breakout.rooms;
    expect([a.name, b.name]).toEqual(["Tim A", "Tim B"]);
    expect(session.breakout.assignments.get("budi")).toBe(a.id);
    session.updateBreakoutOptions("host", { autoMove: true });
    session.openBreakout("host", T0);
    join("dodi");
    expect(session.require("dodi").room).toBe(b.id);
  });

  it("share ke semua room hanya untuk host, dan berhenti berlaku saat semua kembali", () => {
    expect(() => session.startShare("host", "screen", T0, true)).toThrow();
    session.createBreakout("host", 1, "manual", () => 0);
    session.updateBreakoutOptions("host", { countdownSeconds: 0 });
    session.assignBreakout("host", "budi", "r1");
    session.openBreakout("host", T0);
    session.joinBreakout("budi", "r1");
    expect(() => session.startShare("budi", "screen", T0, true)).toThrow();
    session.startShare("host", "screen", T0, true);
    expect(session.roomShareFor(session.require("budi"))?.id).toBe("host");
    expect(session.roomShareFor(session.require("cici"))).toBeUndefined();
    session.closeBreakout("host", T0);
    expect(session.require("host").share?.toRooms).toBe(false);
  });

  it("rapat terenkripsi menolak caption dan tidak menyimpan whiteboard", () => {
    reopen({ polls: [], breakout: [], whiteboard: [] }, true);
    expect(() => session.updateSettings("host", { captions: true })).toThrow(/ujung ke ujung/);
    session.startShare("host", "whiteboard", T0);
    session.annotate("host", "host", shape);
    session.stopShare("host", "host");
    expect(session.materials().whiteboard).toHaveLength(0);
  });
});

describe("rekaman, whiteboard, caption, kehadiran", () => {
  it("peserta perlu izin merekam dan izinnya bisa dicabut", () => {
    expect(() => session.setRecording("budi", "on")).toThrow(/izin host/);
    session.allowRecording("host", "budi", true);
    session.setRecording("budi", "on");
    session.pullEvents();
    session.allowRecording("host", "budi", false);
    expect(session.require("budi").recording).toBeNull();
    expect(session.pullEvents()).toEqual([{ type: "record_denied", participantId: "budi" }]);
  });

  it("whiteboard tidak butuh izin media dan isinya tidak hilang saat anotasi dilarang", () => {
    session.startShare("budi", "whiteboard", T0);
    expect(session.mediaPermissions(session.require("budi")).share).toBe(false);
    const shape = { id: "s", tool: "pen" as const, color: "#000000", width: 2, points: [[0, 0]] as [number, number][] };
    session.annotate("cici", "budi", shape);
    session.updateShare("budi", { annotation: false });
    expect(session.annotationsFor({ room: null }).budi).toHaveLength(1);
    expect(() => session.annotate("cici", "budi", { ...shape, id: "s2" })).toThrow();
    session.annotate("budi", "budi", { ...shape, id: "s3" });
  });

  it("caption hanya diterima saat aktif dan mic menyala", () => {
    const caption = { id: "c", text: "halo", language: "id-ID", final: true };
    expect(() => session.caption("budi", caption)).toThrow(/tidak aktif/);
    session.updateSettings("host", { captions: true });
    session.caption("budi", caption);
    expect(session.pullEvents()).toHaveLength(0);
    session.reportMedia("budi", true, false);
    session.caption("budi", caption);
    expect(session.pullEvents()).toHaveLength(1);
  });

  it("mencatat waktu masuk dan keluar tiap orang", () => {
    session.leave("budi", T0 + 5000);
    session.end("host", T0 + 9000);
    const left = Object.fromEntries(session.attendance.map((e) => [e.name, e.leftAt]));
    expect(left).toMatchObject({ budi: T0 + 5000, cici: T0 + 9000, host: T0 + 9000 });
  });
});
