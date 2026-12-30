import { generateKeyPairSync, verify } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BackgroundsUseCase } from "../../src/application/use-cases/backgrounds";
import { DiskBackgrounds, JsonBackgroundRepository } from "../../src/infrastructure/background-storage";
import { GoogleDrive } from "../../src/infrastructure/google-drive";
import { systemIds } from "../../src/infrastructure/system";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 13, 10, 45, 45, 200]);
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** Google tiruan: menerbitkan token hanya untuk tanda tangan yang benar, lalu menyimpan file di memori. */
class FakeGoogle {
  files = new Map<string, { name: string; parents: string[]; mimeType: string; bytes: Buffer; trashed?: boolean }>();
  tokens = 0;
  private sessions: { name: string; parents: string[]; mimeType: string }[] = [];
  down = false;
  refuseDelete: 403 | 404 | null = null;
  onUpload: () => void | Promise<void> = () => undefined;
  private server!: Server;
  url = "";

  async start() {
    this.server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const url = new URL(request.url!, this.url);
      const reply = (status: number, data?: unknown) =>
        response.writeHead(status).end(data instanceof Buffer ? data : JSON.stringify(data ?? {}));
      if (url.pathname === "/token") {
        const [head, claims, signature] = new URLSearchParams(body.toString()).get("assertion")!.split(".");
        const valid = verify("RSA-SHA256", Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, "base64url"));
        const { iss, aud } = JSON.parse(Buffer.from(claims, "base64url").toString());
        if (!valid || iss !== "asway@example.test" || aud !== `${this.url}/token`) return reply(400);
        this.tokens++;
        return reply(200, { access_token: "token-uji", expires_in: 3600 });
      }
      if (this.down) return reply(503);
      if (url.pathname.startsWith("/session/")) {
        await this.onUpload();
        const metadata = this.sessions[Number(url.pathname.split("/")[2])];
        return reply(200, { id: this.add({ ...metadata, bytes: body }) });
      }
      if (request.headers.authorization !== "Bearer token-uji") return reply(401);
      if (url.searchParams.get("supportsAllDrives") !== "true") return reply(400);
      const id = url.pathname.split("/").at(-1)!;
      const file = this.files.get(id);
      if (url.pathname === "/upload/drive/v3/files") {
        // Google menolak bila jenis dan ukurannya tidak disebut lebih dulu.
        if (!request.headers["x-upload-content-type"]) return reply(400);
        this.sessions.push(JSON.parse(body.toString()));
        response.setHeader("Location", `${this.url}/session/${this.sessions.length - 1}`);
        return reply(200);
      }
      if (url.pathname === "/drive/v3/files" && request.method === "POST") {
        return reply(200, { id: this.add({ ...JSON.parse(body.toString()), bytes: Buffer.alloc(0) }) });
      }
      if (url.pathname === "/drive/v3/files") {
        const [, name, parent] = /name='(.+?)' and '(.+?)' in parents/.exec(url.searchParams.get("q")!)!;
        const found = [...this.files].filter(([, f]) => f.name === name && f.parents.includes(parent) && !f.trashed);
        return reply(200, { files: found.map(([id]) => ({ id })) });
      }
      if (!file) return reply(404);
      if (request.method === "PATCH") Object.assign(file, JSON.parse(body.toString()));
      else if (request.method === "DELETE") {
        if (this.refuseDelete) return reply(this.refuseDelete);
        this.files.delete(id);
      } else return reply(200, file.bytes);
      reply(200);
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop() {
    this.server.close();
  }
  private add(file: { name: string; parents: string[]; mimeType: string; bytes: Buffer }) {
    const id = `drive-${this.files.size + 1}`;
    this.files.set(id, file);
    return id;
  }
  images() {
    return [...this.files.values()].filter((file) => file.mimeType === "image/jpeg");
  }
}

let google: FakeGoogle;
let directory: string;
let now: number;
let timers: { ms: number; task: () => void }[];
let errors: string[];

function create({ drive = true } = {}) {
  const key = {
    client_email: "asway@example.test",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    token_uri: `${google.url}/token`,
  };
  return new BackgroundsUseCase(
    new JsonBackgroundRepository(directory),
    new DiskBackgrounds(directory),
    drive ? new GoogleDrive({ key, rootFolder: "akar", folder: "latar", apiUrl: google.url }) : null,
    systemIds,
    { now: () => now },
    { after: (ms, task) => void timers.push({ ms, task }) },
    { error: (message) => void errors.push(message) },
  );
}
const onDisk = (id: string) => existsSync(path.join(directory, "backgrounds", id));

beforeEach(async () => {
  google = new FakeGoogle();
  await google.start();
  directory = await mkdtemp(path.join(tmpdir(), "asway-latar-"));
  now = 1_000_000;
  timers = [];
  errors = [];
});
afterEach(async () => {
  google.stop();
  await rm(directory, { recursive: true });
});

describe("gambar latar unggahan", () => {
  it("langsung bisa dibaca, lalu dipindah ke satu folder di Drive", async () => {
    const backgrounds = create();
    const [first, second] = await Promise.all([backgrounds.upload(JPEG), backgrounds.upload(JPEG)]);
    expect([...(await backgrounds.read(first.id)).bytes]).toEqual([...JPEG]);
    await backgrounds.sync();
    expect(google.images()).toHaveLength(2);
    expect([...google.images()[0].bytes]).toEqual([...JPEG]);
    expect([...google.files.values()].filter((file) => file.name === "latar")).toHaveLength(1);
    expect(onDisk(first.id) || onDisk(second.id)).toBe(false);
    expect([...(await backgrounds.read(first.id)).bytes]).toEqual([...JPEG]);
    expect(google.tokens).toBe(1);
  });

  it("tetap bisa dipakai saat Drive mati, dan dikirim setelah pulih", async () => {
    google.down = true;
    const backgrounds = create();
    const { id } = await backgrounds.upload(JPEG);
    await backgrounds.sync();
    expect(onDisk(id)).toBe(true);
    expect([...(await backgrounds.read(id)).bytes]).toEqual([...JPEG]);
    expect(timers.map((timer) => timer.ms)).toEqual([30_000]);
    google.down = false;
    await backgrounds.sync(); // belum waktunya
    expect(google.images()).toHaveLength(0);
    now += 30_000;
    await backgrounds.sync();
    expect(google.images()).toHaveLength(1);
    expect(onDisk(id)).toBe(false);
  });

  it("melanjutkan yang belum terkirim setelah server dinyalakan ulang", async () => {
    await create({ drive: false }).upload(JPEG);
    await create().sync();
    expect(google.images()).toHaveLength(1);
  });

  it("menghapus dari Drive, juga bila dihapus saat sedang dikirim", async () => {
    const backgrounds = create();
    const { id } = await backgrounds.upload(JPEG);
    await backgrounds.sync();
    await backgrounds.delete(id);
    await expect(backgrounds.read(id)).rejects.toThrow("Latar tidak ditemukan.");
    await backgrounds.sync();
    expect(google.images()).toHaveLength(0);

    let sent = "";
    google.onUpload = () => backgrounds.delete(sent);
    const pending = await backgrounds.upload(JPEG);
    sent = pending.id;
    await backgrounds.sync();
    await backgrounds.sync();
    expect(google.images()).toHaveLength(0);
    expect(errors).toEqual([]);
  });

  // Shared Drive sungguhan menjawab 404 walau filenya ada.
  it.each([403, 404] as const)("memindahkan ke sampah bila Drive menolak menghapus dengan %i", async (status) => {
    google.refuseDelete = status;
    const backgrounds = create();
    const { id } = await backgrounds.upload(JPEG);
    await backgrounds.sync();
    await backgrounds.delete(id);
    await backgrounds.sync();
    expect(google.images()[0].trashed).toBe(true);
  });

  it("tanpa Drive, gambar tinggal di disk sampai dihapus", async () => {
    const backgrounds = create({ drive: false });
    const { id } = await backgrounds.upload(JPEG);
    await backgrounds.sync();
    expect(onDisk(id)).toBe(true);
    await backgrounds.delete(id);
    await backgrounds.sync();
    expect(onDisk(id)).toBe(false);
  });

  it("menerima video sampai 30 MB dan menyimpannya dengan jenis yang benar", async () => {
    const backgrounds = create();
    const video = (brand: string, size = 6 * 1024 * 1024) => {
      const bytes = new Uint8Array(size);
      bytes.set(new TextEncoder().encode(`\0\0\0\x20ftyp${brand}`));
      return bytes;
    };
    const { id } = await backgrounds.upload(video("isom"));
    await backgrounds.upload(video("qt  ", 100));
    await backgrounds.sync();
    const stored = [...google.files.values()].filter((file) => file.mimeType.startsWith("video/"));
    expect(stored.map((file) => [file.mimeType, file.name.split(".").at(-1)])).toEqual([
      ["video/mp4", "mp4"],
      ["video/quicktime", "mov"],
    ]);
    const { type, bytes } = await backgrounds.read(id);
    expect(type).toBe("video/mp4");
    expect(Buffer.compare(bytes, video("isom"))).toBe(0);
    await expect(backgrounds.upload(video("isom", 30 * 1024 * 1024 + 1))).rejects.toThrow("maksimal 30 MB");
  });

  it("menolak yang bukan gambar atau video, terlalu besar, atau terlalu sering", async () => {
    const backgrounds = create({ drive: false });
    await expect(backgrounds.upload(new TextEncoder().encode("<svg/>"))).rejects.toThrow("JPEG");
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(JPEG);
    await expect(backgrounds.upload(big)).rejects.toThrow("maksimal 5 MB");
    await Promise.all(Array.from({ length: 300 }, () => backgrounds.upload(JPEG)));
    await expect(backgrounds.upload(JPEG)).rejects.toThrow("Terlalu banyak");
    now += 3_600_001;
    await expect(backgrounds.upload(JPEG)).resolves.toBeTruthy();
    await backgrounds.sync();
  });
});
