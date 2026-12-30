import { beforeEach, describe, expect, it } from "vitest";
import { MeetingSession } from "../../src/domain/session/meeting-session";

let session: MeetingSession;
let clock: number;

function create(options: { waitingRoom?: boolean; maxParticipants?: number } = {}) {
  clock = 1000;
  session = new MeetingSession({
    code: "12345678901",
    hostKey: "123456",
    maxParticipants: options.maxParticipants ?? 100,
    waitingRoom: options.waitingRoom ?? false,
    muteOnEntry: false,
  });
}

function join(id: string, extra: { owner?: boolean; tab?: string; device?: string; jbh?: boolean } = {}) {
  return session.join({
    id,
    tabId: extra.tab ?? `tab-${id}`,
    deviceId: extra.device ?? `device-${id}`,
    name: id,
    isOwner: extra.owner ?? false,
    canJoinBeforeHost: extra.jbh ?? false,
    now: clock++,
  });
}

const eventTypes = () => session.pullEvents().map((event) => event.type);
const role = (id: string) => session.require(id).role;

beforeEach(() => create());

describe("masuk rapat", () => {
  it("menahan peserta sampai host memulai", () => {
    expect(join("budi").status).toBe("waiting_host");
    join("host", { owner: true });
    expect(session.require("budi").status).toBe("joined");
    expect(role("host")).toBe("host");
  });

  it("memindahkan yang menunggu host ke waiting room bila aktif", () => {
    create({ waitingRoom: true });
    join("budi");
    join("host", { owner: true });
    expect(session.require("budi").status).toBe("waiting");
    session.admit("host", ["budi"], clock);
    expect(session.require("budi").status).toBe("joined");
  });

  it("mengizinkan join before host, dan host tetap mendapat perannya", () => {
    expect(join("budi", { jbh: true }).status).toBe("joined");
    expect(role("budi")).toBe("participant");
    join("host", { owner: true });
    expect(role("host")).toBe("host");
  });

  it("menolak saat terkunci atau penuh", () => {
    create({ maxParticipants: 2 });
    join("host", { owner: true });
    session.updateSettings("host", { locked: true });
    expect(() => join("budi")).toThrow(/dikunci/);
    session.updateSettings("host", { locked: false });
    join("budi");
    expect(() => join("cici")).toThrow(/penuh/);
  });

  it("menganggap tab kedua milik host sebagai peserta biasa", () => {
    join("host", { owner: true, device: "laptop" });
    expect(join("tab2", { owner: true, device: "laptop" }).role).toBe("participant");
  });
});

describe("mengeluarkan peserta", () => {
  beforeEach(() => {
    join("host", { owner: true, device: "laptop" });
  });

  it("melarang masuk lagi, juga dari tab baru di perangkat yang sama", () => {
    join("budi", { device: "hp" });
    session.remove("host", "budi", clock);
    expect(() => join("budi2", { tab: "tab-budi", device: "x" })).toThrow(/mengeluarkan/);
    expect(() => join("budi3", { device: "hp" })).toThrow(/mengeluarkan/);
  });

  it("tidak ikut memblokir host yang memakai perangkat yang sama", () => {
    join("tab2", { device: "laptop" });
    session.remove("host", "tab2", clock);
    expect(join("tab3", { device: "laptop" }).status).toBe("joined");
  });

  it("masih mengizinkan yang ditolak di waiting room untuk mencoba lagi", () => {
    session.updateSettings("host", { waitingRoom: true });
    join("budi");
    session.remove("host", "budi", clock);
    expect(join("budi").status).toBe("waiting");
  });
});

describe("audio dan video", () => {
  beforeEach(() => {
    join("host", { owner: true });
    join("budi");
    session.reportMedia("budi", true, true);
  });
  const allowed = () => session.mediaPermissions(session.require("budi"));

  it("host hanya bisa meminta unmute", () => {
    session.mute("host", "budi");
    expect(session.require("budi").mic).toBe(false);
    session.pullEvents();
    session.askUnmute("host", "budi");
    expect(session.require("budi").mic).toBe(false);
    expect(eventTypes()).toEqual(["ask_unmute"]);
  });

  it("mute all tanpa izin unmute mengunci mic sampai host meminta", () => {
    session.muteAll("host", false);
    expect(allowed().mic).toBe(false);
    session.reportMedia("budi", true, true);
    expect(session.require("budi").mic).toBe(false);
    session.askUnmute("host", "budi");
    expect(allowed().mic).toBe(true);
    session.reportMedia("budi", true, true);
    session.reportMedia("budi", false, true);
    expect(allowed().mic).toBe(false);
  });

  it("larangan unmute tidak memutus yang sedang bicara", () => {
    session.updateSettings("host", { allowUnmute: false });
    expect(allowed().mic).toBe(true);
    session.reportMedia("budi", false, true);
    expect(allowed().mic).toBe(false);
  });

  it("video yang dimatikan host terkunci sampai diminta menyala", () => {
    session.stopVideo("host", "budi");
    expect(allowed().cam).toBe(false);
    session.askStartVideo("host", "budi");
    expect(allowed().cam).toBe(true);
  });

  it("suspend mematikan semuanya dan bisa dipulihkan", () => {
    session.startShare("budi", "screen", clock);
    session.suspendActivities("host");
    expect(allowed()).toEqual({ mic: false, cam: false, share: false });
    expect(session.settings).toMatchObject({ locked: true, chat: "none", shareWho: "hosts" });
    session.updateSettings("host", { allowVideo: true, allowUnmute: true });
    expect(allowed()).toMatchObject({ mic: true, cam: true });
  });
});

describe("peran", () => {
  beforeEach(() => {
    join("host", { owner: true });
    join("budi");
    join("cici");
  });

  it("co-host tidak bisa mengakhiri rapat, mengangkat co-host, atau mengeluarkan host", () => {
    session.setCohost("host", "budi", true);
    session.mute("budi", "cici");
    expect(() => session.end("budi", clock)).toThrow();
    expect(() => session.setCohost("budi", "cici", true)).toThrow();
    expect(() => session.remove("budi", "host", clock)).toThrow();
  });

  it("peserta biasa tidak punya kendali host", () => {
    expect(() => session.muteAll("budi", true)).toThrow();
    expect(() => session.updateSettings("budi", { locked: true })).toThrow();
    expect(() => session.remove("budi", "cici", clock)).toThrow();
  });

  it("host yang keluar menyerahkan peran, lalu bisa reclaim", () => {
    session.leave("host", clock, "cici");
    expect(role("cici")).toBe("host");
    join("host2", { owner: true });
    expect(role("host2")).toBe("participant");
    session.reclaimHost("host2");
    expect(role("host2")).toBe("host");
    expect(role("cici")).toBe("participant");
  });

  it("host yang putus digantikan co-host, lalu otomatis kembali", () => {
    session.setCohost("host", "cici", true);
    session.disconnected("host");
    session.dropIfOffline("host", clock);
    expect(role("cici")).toBe("host");
    join("host2", { owner: true });
    expect(role("host2")).toBe("host");
    expect(role("cici")).toBe("cohost");
  });

  it("tersambung kembali dalam masa tenggang tidak mengubah apa pun", () => {
    session.disconnected("host");
    expect(join("baru", { tab: "tab-host" }).id).toBe("host");
    session.dropIfOffline("host", clock);
    expect(role("host")).toBe("host");
  });

  it("claim host hanya saat tidak ada host, dan dibatasi percobaannya", () => {
    expect(() => session.claimHost("budi", "123456", clock)).toThrow(/sudah memiliki host/);
    create();
    join("budi", { jbh: true });
    for (let i = 0; i < 5; i++) {
      expect(() => session.claimHost("budi", "000000", clock)).toThrow(/salah/);
    }
    expect(() => session.claimHost("budi", "123456", clock)).toThrow(/Terlalu banyak/);
  });

  it("berakhir saat orang terakhir keluar", () => {
    session.leave("budi", clock);
    session.leave("cici", clock);
    expect(session.ended).toBe(false);
    session.leave("host", clock);
    expect(session.ended).toBe(true);
  });
});

describe("share screen", () => {
  beforeEach(() => {
    join("host", { owner: true });
    join("budi");
    join("cici");
  });

  it("share baru menggantikan yang lama pada mode single", () => {
    session.startShare("budi", "screen", clock);
    session.startShare("cici", "screen", clock);
    expect(session.require("budi").share).toBeNull();
    expect(session.require("cici").share).not.toBeNull();
  });

  it("menghormati larangan mengambil alih, kecuali untuk host", () => {
    session.updateSettings("host", { shareTakeover: "hosts" });
    session.startShare("budi", "screen", clock);
    expect(() => session.startShare("cici", "screen", clock)).toThrow(/sedang share/);
    session.startShare("host", "screen", clock);
    expect(session.require("budi").share).toBeNull();
  });

  it("mode multiple mengizinkan bersamaan", () => {
    session.updateSettings("host", { shareMode: "multiple" });
    session.startShare("budi", "screen", clock);
    session.startShare("cici", "screen", clock);
    expect(session.joined().filter((p) => p.share)).toHaveLength(2);
  });

  it("anotasi hanya bisa dihapus pemilik gambar, sharer, atau host", () => {
    session.startShare("budi", "screen", clock);
    const shape = { id: "s1", tool: "pen" as const, color: "#ff0000", width: 3, points: [[0, 0]] as [number, number][] };
    session.annotate("budi", "budi", shape);
    session.clearAnnotations("cici", "budi", { id: "s1" });
    expect(session.annotationsFor({ room: null }).budi).toHaveLength(1);
    expect(() => session.clearAnnotations("cici", "budi", "all")).toThrow();
    session.clearAnnotations("host", "budi", "all");
    expect(session.annotationsFor({ room: null }).budi).toHaveLength(0);
  });
});

describe("chat", () => {
  beforeEach(() => {
    join("host", { owner: true });
    join("budi");
    join("cici");
  });
  const send = (from: string, to: Parameters<MeetingSession["sendChat"]>[1]["to"], id = "m1") =>
    session.sendChat(from, { id, to, text: "halo", file: null }, clock);

  it("DM tidak terlihat orang lain, termasuk host", () => {
    send("budi", { participantId: "cici" });
    expect(session.chatFor("cici")).toHaveLength(1);
    expect(session.chatFor("host")).toHaveLength(0);
    expect(() => session.deleteChat("host", "m1")).toThrow(/tidak ditemukan/);
  });

  it("peserta baru tidak melihat chat sebelumnya", () => {
    send("budi", "everyone");
    join("dedi");
    expect(session.chatFor("dedi")).toHaveLength(0);
  });

  it("mengikuti batas pengiriman dari host", () => {
    session.updateSettings("host", { chat: "everyone" });
    send("budi", "everyone");
    send("budi", { participantId: "host" }, "m2");
    expect(() => send("budi", { participantId: "cici" }, "m3")).toThrow(/membatasi/);
    session.updateSettings("host", { chat: "hosts" });
    expect(() => send("budi", "everyone", "m4")).toThrow(/membatasi/);
    session.updateSettings("host", { chat: "none" });
    expect(() => send("budi", "hosts", "m5")).toThrow(/membatasi/);
    send("host", "everyone", "m6");
  });

  it("hanya penulis yang bisa mengubah; host bisa menghapus chat umum", () => {
    send("budi", "everyone");
    expect(() => session.editChat("cici", "m1", "x", clock)).toThrow();
    session.editChat("budi", "m1", "halo semua", clock);
    session.deleteChat("host", "m1");
    expect(session.chatFor("budi")[0]).toMatchObject({ deleted: true, text: "" });
  });
});

describe("raise hand", () => {
  it("menyimpan urutan pertama kali mengangkat", () => {
    join("host", { owner: true });
    join("budi");
    session.raiseHand("budi", true, 50);
    session.raiseHand("budi", true, 99);
    expect(session.require("budi").handRaisedAt).toBe(50);
    session.lowerHand("host", "all");
    expect(session.require("budi").handRaisedAt).toBeNull();
  });
});

describe("foto profil", () => {
  it("bisa dipasang sejak waiting room, diganti, dan dihapus", () => {
    create({ waitingRoom: true });
    join("host", { owner: true });
    join("budi");
    session.setPhoto("budi", { id: "foto-1", jpeg: "/9j/a" });
    expect(session.photoOf(session.require("budi"))?.id).toBe("foto-1");
    session.admit("host", "all", clock++);
    expect(session.photoOf(session.require("budi"))?.id).toBe("foto-1");
    session.setPhoto("budi", null);
    expect(session.photoOf(session.require("budi"))).toBeNull();
  });

  it("disembunyikan saat host melarangnya atau menghentikan aktivitas peserta", () => {
    join("host", { owner: true });
    join("budi");
    session.setPhoto("budi", { id: "foto-1", jpeg: "/9j/a" });
    session.updateSettings("host", { allowPhotos: false });
    expect(session.photoOf(session.require("budi"))).toBeNull();
    session.updateSettings("host", { allowPhotos: true });
    expect(session.photoOf(session.require("budi"))?.id).toBe("foto-1");
    session.suspendActivities("host");
    expect(session.photoOf(session.require("budi"))).toBeNull();
  });
});
