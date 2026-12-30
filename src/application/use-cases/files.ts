import { MAX_FILE_BYTES, type UploadedFile } from "../../contracts";
import { DomainError } from "../../domain/shared/domain-error";
import type { FileStorage, SessionStore } from "../ports";

/** Lampiran chat. */
export class FilesUseCase {
  constructor(
    private readonly files: FileStorage,
    private readonly sessions: SessionStore,
  ) {}

  async upload(
    code: string,
    tabId: string | null,
    file: { name: string; type: string; bytes: Uint8Array },
  ): Promise<UploadedFile> {
    const inMeeting = this.sessions.get(code)?.session.joined().some((p) => p.tabId === tabId);
    if (!inMeeting) throw new DomainError("forbidden", "Hanya peserta rapat yang bisa mengirim file.");
    if (file.bytes.byteLength > MAX_FILE_BYTES) {
      throw new DomainError("invalid", `Ukuran file maksimal ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
    }
    return this.files.save(file);
  }

  async download(id: string) {
    const found = await this.files.read(id);
    if (!found) throw new DomainError("not_found", "File tidak ditemukan.");
    return found;
  }
}
