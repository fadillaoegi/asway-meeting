import { DomainError } from "../shared/domain-error";

export type BreakoutMode = "auto" | "manual" | "choose" | "prepared";
/** draft: sudah disusun tapi belum dibuka. closing: hitung mundur sebelum semua kembali. */
export type BreakoutStatus = "none" | "draft" | "open" | "closing";

export interface BreakoutRoom {
  id: string;
  name: string;
}

export interface BreakoutOptions {
  /** Peserta boleh memilih dan berpindah room sendiri. */
  allowChoose: boolean;
  allowReturn: boolean;
  /** Pindahkan peserta langsung saat dibuka, tanpa undangan. */
  autoMove: boolean;
  /** Tutup otomatis setelah sekian menit; null = tanpa timer. */
  durationMinutes: number | null;
  countdownSeconds: number;
}

export const MAX_BREAKOUT_ROOMS = 50;

/** Room yang disiapkan sebelum rapat. Tanpa login, anggotanya dikenali dari nama saat masuk. */
export interface PreparedRoom {
  name: string;
  members: string[];
}

const sameName = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("id");

export function assertBreakoutPlan(rooms: PreparedRoom[]) {
  if (rooms.length > MAX_BREAKOUT_ROOMS) {
    throw new DomainError("invalid", `Maksimal ${MAX_BREAKOUT_ROOMS} breakout rooms.`);
  }
  const seen = new Set<string>();
  for (const member of rooms.flatMap((room) => room.members)) {
    if (seen.has(sameName(member))) {
      throw new DomainError("invalid", `${member} tercantum lebih dari sekali.`);
    }
    seen.add(sameName(member));
  }
}

/** Susunan breakout rooms. Siapa yang sedang berada di mana dicatat pada Participant.room. */
export class BreakoutRooms {
  status: BreakoutStatus = "none";
  rooms: BreakoutRoom[] = [];
  options: BreakoutOptions = {
    allowChoose: false,
    allowReturn: true,
    autoMove: false,
    durationMinutes: null,
    countdownSeconds: 60,
  };
  endsAt: number | null = null;
  closesAt: number | null = null;
  readonly assignments = new Map<string, string>();
  private created = 0;
  /** Nama yang ditunggu di tiap room, untuk peserta yang baru masuk belakangan. */
  private readonly expected = new Map<string, string>();

  constructor(readonly prepared: PreparedRoom[] = []) {}

  get active(): boolean {
    return this.status === "open" || this.status === "closing";
  }

  create(
    count: number,
    mode: BreakoutMode,
    people: { id: string; name: string }[],
    random: () => number,
  ) {
    if (this.active) throw new DomainError("invalid", "Tutup dulu breakout rooms yang sedang berjalan.");
    this.status = "draft";
    this.rooms = [];
    this.assignments.clear();
    this.expected.clear();
    this.options = { ...this.options, allowChoose: mode === "choose" };
    if (mode === "prepared") {
      for (const { name, members } of this.prepared) {
        this.addRoom();
        const room = this.rooms[this.rooms.length - 1];
        room.name = name;
        for (const member of members) this.expected.set(sameName(member), room.id);
      }
      for (const { id, name } of people) this.welcome(id, name);
      return;
    }
    for (let i = 0; i < count; i++) this.addRoom();
    if (mode !== "auto") return;
    const shuffled = people.map((p) => p.id);
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    shuffled.forEach((id, index) => this.assignments.set(id, this.rooms[index % count].id));
  }

  /** Tempatkan orang yang namanya tercantum di susunan yang disiapkan. */
  welcome(participantId: string, name: string) {
    const roomId = this.expected.get(sameName(name));
    if (roomId && this.rooms.some((room) => room.id === roomId)) {
      this.assignments.set(participantId, roomId);
    }
  }

  addRoom() {
    if (this.status === "none" || this.status === "closing") {
      throw new DomainError("invalid", "Buat breakout rooms dulu.");
    }
    if (this.rooms.length >= MAX_BREAKOUT_ROOMS) {
      throw new DomainError("invalid", `Maksimal ${MAX_BREAKOUT_ROOMS} breakout rooms.`);
    }
    if (this.rooms.length === 0) this.created = 0;
    const number = ++this.created;
    this.rooms.push({ id: `r${number}`, name: `Room ${number}` });
  }

  rename(roomId: string, name: string) {
    this.require(roomId).name = name.trim().slice(0, 32) || this.require(roomId).name;
  }

  remove(roomId: string) {
    this.require(roomId);
    if (this.active) throw new DomainError("invalid", "Room hanya bisa dihapus sebelum dibuka.");
    this.rooms = this.rooms.filter((room) => room.id !== roomId);
    for (const [id, assigned] of this.assignments) if (assigned === roomId) this.assignments.delete(id);
  }

  assign(participantId: string, roomId: string | null) {
    if (roomId === null) this.assignments.delete(participantId);
    else this.assignments.set(participantId, this.require(roomId).id);
  }

  open(now: number) {
    if (this.status !== "draft" || this.rooms.length === 0) {
      throw new DomainError("invalid", "Belum ada breakout room untuk dibuka.");
    }
    this.status = "open";
    const { durationMinutes } = this.options;
    this.endsAt = durationMinutes ? now + durationMinutes * 60_000 : null;
  }

  beginClosing(now: number) {
    if (this.status !== "open") return;
    this.status = "closing";
    this.endsAt = null;
    this.closesAt = now + this.options.countdownSeconds * 1000;
  }

  /** Susunan dipertahankan sehingga bisa dibuka lagi. */
  closed() {
    if (this.status !== "none") this.status = "draft";
    this.endsAt = null;
    this.closesAt = null;
  }

  require(roomId: string): BreakoutRoom {
    const room = this.rooms.find((r) => r.id === roomId);
    if (!room) throw new DomainError("not_found", "Breakout room tidak ditemukan.");
    return room;
  }
}
