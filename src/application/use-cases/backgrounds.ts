import {
  MAX_BACKGROUND_IMAGE_BYTES,
  MAX_BACKGROUND_VIDEO_BYTES,
  type UploadedBackground,
} from "../../contracts";
import { DomainError } from "../../domain/shared/domain-error";
import type {
  BackgroundRepository,
  BackgroundType,
  Clock,
  IdGenerator,
  LocalFiles,
  Logger,
  RemoteDrive,
  Scheduler,
  StoredBackground,
} from "../ports";

const MINUTE = 60_000;
const BACKOFF_MS = [MINUTE / 2, MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE, 30 * MINUTE];
/** Tanpa login siapa pun bisa mengunggah; ini mencegah penyimpanan dibanjiri. */
const MAX_UPLOADS_PER_HOUR = 300;
const MAX_BYTES_PER_HOUR = 2 * 1024 * 1024 * 1024;

const EXTENSIONS: Record<BackgroundType, string> = {
  "image/jpeg": "jpg",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

/** Dikenali dari isinya, bukan dari keterangan pengirim. */
function typeOf(bytes: Uint8Array): BackgroundType | null {
  const startsWith = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  if (startsWith(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (startsWith(0x1a, 0x45, 0xdf, 0xa3)) return "video/webm";
  const text = String.fromCharCode(...bytes.subarray(4, 12));
  if (!text.startsWith("ftyp")) return null;
  return text.endsWith("qt  ") ? "video/quicktime" : "video/mp4";
}

/**
 * Gambar dan video latar unggahan. Seperti di ERP MMI, unggahan tidak menunggu Drive: file ditaruh di disk
 * dan langsung bisa dipakai, lalu antrean mengirimnya ke Drive dan menghapus yang di disk. Tanpa
 * Drive, file tetap di disk. Id-nya acak dan hanya diketahui browser pengunggah, jadi id itulah izinnya.
 */
export class BackgroundsUseCase {
  private recentUploads: { at: number; size: number }[] = [];
  private readonly failures = new Map<string, { attempts: number; retryAt: number }>();
  private working: Promise<void> | null = null;
  private workAgain = false;

  constructor(
    private readonly backgrounds: BackgroundRepository,
    private readonly local: LocalFiles,
    private readonly drive: RemoteDrive | null,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly scheduler: Scheduler,
    private readonly logger: Logger,
  ) {}

  async upload(bytes: Uint8Array): Promise<UploadedBackground> {
    const type = typeOf(bytes);
    if (!type) throw new DomainError("invalid", "Latar harus berupa gambar JPEG atau video MP4, MOV, atau WebM.");
    const size = bytes.byteLength;
    const limit = type === "image/jpeg" ? MAX_BACKGROUND_IMAGE_BYTES : MAX_BACKGROUND_VIDEO_BYTES;
    if (size > limit) throw new DomainError("invalid", `Ukuran file maksimal ${limit / 1024 / 1024} MB.`);
    const now = this.clock.now();
    this.recentUploads = this.recentUploads.filter(({ at }) => at > now - 60 * MINUTE);
    const volume = this.recentUploads.reduce((sum, upload) => sum + upload.size, size);
    if (this.recentUploads.length >= MAX_UPLOADS_PER_HOUR || volume > MAX_BYTES_PER_HOUR) {
      throw new DomainError("full", "Terlalu banyak unggahan. Coba lagi nanti.");
    }
    this.recentUploads.push({ at: now, size });

    const id = this.ids.uuid();
    await this.local.write(id, bytes);
    await this.backgrounds.add({ id, type, createdAt: now, driveId: null, deleted: false });
    void this.sync();
    return { id };
  }

  async read(id: string): Promise<{ type: BackgroundType; bytes: Uint8Array }> {
    const found = await this.backgrounds.find(id);
    const bytes = found && !found.deleted ? await this.bytesOf(found) : null;
    if (!found || !bytes) throw new DomainError("not_found", "Latar tidak ditemukan.");
    return { type: found.type, bytes };
  }

  async delete(id: string): Promise<void> {
    if (!(await this.backgrounds.find(id))) return;
    await this.backgrounds.update(id, { deleted: true });
    void this.sync();
  }

  /** Mengerjakan antrean. Dipanggil juga saat server menyala, untuk yang tertinggal. */
  sync(): Promise<void> {
    this.workAgain = true;
    return (this.working ??= this.work().finally(() => {
      this.working = null;
    }));
  }

  private async bytesOf({ id, driveId }: StoredBackground) {
    const bytes = await this.local.read(id);
    if (bytes) return bytes;
    // Antrean bisa baru saja memindahkannya ke Drive, jadi catatannya dibaca ulang.
    const fileId = driveId ?? (await this.backgrounds.find(id))?.driveId;
    return fileId && this.drive ? this.drive.download(fileId) : null;
  }

  private async work() {
    while (this.workAgain) {
      this.workAgain = false;
      try {
        for (const { id } of await this.backgrounds.list()) await this.process(id);
      } catch (error) {
        this.logger.error("Antrean latar gagal dibaca", error);
      }
    }
  }

  private async process(id: string) {
    const failure = this.failures.get(id);
    if (failure && failure.retryAt > this.clock.now()) return;
    // Dibaca ulang: gambarnya bisa dihapus saat yang lain sedang dikirim.
    const background = await this.backgrounds.find(id);
    if (!background) return;
    try {
      if (background.deleted) await this.discard(background);
      else if (!background.driveId && this.drive) await this.send(background, this.drive);
      this.failures.delete(id);
    } catch (error) {
      const attempts = (failure?.attempts ?? 0) + 1;
      const delay = BACKOFF_MS[Math.min(attempts, BACKOFF_MS.length) - 1];
      this.failures.set(id, { attempts, retryAt: this.clock.now() + delay });
      this.scheduler.after(delay, () => void this.sync());
      this.logger.error(`Latar ${id} belum tersimpan di Drive, dicoba lagi`, error);
    }
  }

  private async send({ id, type }: StoredBackground, drive: RemoteDrive) {
    const bytes = await this.local.read(id);
    if (!bytes) return;
    const driveId = await drive.upload({ name: `${id}.${EXTENSIONS[type]}`, type, bytes });
    await this.backgrounds.update(id, { driveId });
    await this.local.remove(id);
    // Bila dihapus selama dikirim, putaran berikutnya membuangnya dari Drive.
    this.workAgain = true;
  }

  private async discard({ id, driveId }: StoredBackground) {
    await this.local.remove(id);
    if (driveId) {
      // Drive sedang tidak dipasang: catatannya disimpan supaya bisa dibereskan nanti.
      if (!this.drive) return;
      await this.drive.remove(driveId);
    }
    await this.backgrounds.remove(id);
  }
}
