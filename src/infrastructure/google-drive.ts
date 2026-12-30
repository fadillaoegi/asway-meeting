import { sign } from "node:crypto";
import type { RemoteDrive } from "../application/ports";

const SCOPE = "https://www.googleapis.com/auth/drive";
const FOLDER_TYPE = "application/vnd.google-apps.folder";
const TIMEOUT_MS = 30_000;
/** Untuk memindahkan isi file; videonya bisa puluhan MB. */
const TRANSFER_TIMEOUT_MS = 5 * 60_000;

/** Isi file kunci service account yang diunduh dari Google Cloud. */
export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri: string;
}

export interface GoogleDriveOptions {
  key: ServiceAccountKey;
  /** Folder yang sudah dibagikan ke service account, sebaiknya di Shared Drive. */
  rootFolder: string;
  /** Folder di dalamnya, dibuat sendiri bila belum ada. */
  folder: string;
  apiUrl?: string;
}

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const quote = (value: string) => value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

/** Sama dengan `app/core/google_drive.go` di ERP MMI. File tetap privat dan hanya dibuka lewat server ini. */
export class GoogleDrive implements RemoteDrive {
  private token: { value: string; expiresAt: number } | null = null;
  private folderId: Promise<string> | null = null;
  private readonly apiUrl: string;

  constructor(private readonly options: GoogleDriveOptions) {
    this.apiUrl = options.apiUrl ?? "https://www.googleapis.com";
  }

  async upload({ name, type, bytes }: { name: string; type: string; bytes: Uint8Array }) {
    const parent = await this.folder();
    try {
      // Dua langkah: Drive memberi alamat unggahan dulu. Cara satu langkah dibatasi 5 MB.
      const session = await this.request("/upload/drive/v3/files", { uploadType: "resumable", fields: "id" }, {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Type": type,
          "X-Upload-Content-Length": String(bytes.byteLength),
        },
        body: JSON.stringify({ name, mimeType: type, parents: [parent] }),
      });
      const response = await fetch(session.headers.get("location")!, {
        method: "PUT",
        headers: { "Content-Type": type },
        body: new Uint8Array(bytes),
        signal: AbortSignal.timeout(TRANSFER_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`Google Drive menolak isi file (${response.status}).`);
      return ((await response.json()) as { id: string }).id;
    } catch (error) {
      // Foldernya mungkin sudah dihapus; percobaan berikutnya mencarinya lagi.
      this.folderId = null;
      throw error;
    }
  }

  async download(fileId: string) {
    const response = await this.request(this.file(fileId), { alt: "media" }, { signal: AbortSignal.timeout(TRANSFER_TIMEOUT_MS) }, [404]);
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  }

  /**
   * Di Shared Drive, service account sering tidak boleh menghapus permanen, dan Drive menjawabnya
   * dengan 404 seolah filenya tidak ada. Karena itu hanya jawaban atas pemindahan ke sampah yang dipercaya.
   */
  async remove(fileId: string) {
    const path = this.file(fileId);
    const response = await this.request(path, {}, { method: "DELETE" }, [403, 404]);
    if (response.ok) return;
    await this.request(path, {}, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    }, [404]);
  }

  private file(id: string) {
    return `/drive/v3/files/${encodeURIComponent(id)}`;
  }

  private folder(): Promise<string> {
    // Satu pencarian untuk semua, karena Drive mengizinkan dua folder bernama sama.
    this.folderId ??= this.findOrCreateFolder().catch((error) => {
      this.folderId = null;
      throw error;
    });
    return this.folderId;
  }

  private async findOrCreateFolder() {
    const { rootFolder, folder } = this.options;
    const found = await this.request("/drive/v3/files", {
      q: `name='${quote(folder)}' and '${quote(rootFolder)}' in parents and mimeType='${FOLDER_TYPE}' and trashed=false`,
      orderBy: "createdTime",
      fields: "files(id)",
      includeItemsFromAllDrives: "true",
    });
    const { files } = (await found.json()) as { files: { id: string }[] };
    if (files.length) return files[0].id;
    const created = await this.request("/drive/v3/files", { fields: "id" }, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: folder, mimeType: FOLDER_TYPE, parents: [rootFolder] }),
    });
    return ((await created.json()) as { id: string }).id;
  }

  private async request(
    path: string,
    query: Record<string, string>,
    init: RequestInit = {},
    allowed: number[] = [],
  ): Promise<Response> {
    const url = `${this.apiUrl}${path}?${new URLSearchParams({ supportsAllDrives: "true", ...query })}`;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${await this.accessToken()}` },
    });
    if (response.status === 401) this.token = null;
    if (!response.ok && !allowed.includes(response.status)) {
      throw new Error(`Google Drive menjawab ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    return response;
  }

  private async accessToken() {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    const { client_email, private_key, token_uri } = this.options.key;
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: client_email, scope: SCOPE, aud: token_uri, iat: now, exp: now + 3600 };
    const unsigned = `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url(claims)}`;
    const signature = sign("RSA-SHA256", Buffer.from(unsigned), private_key).toString("base64url");
    const response = await fetch(token_uri, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Google menolak kunci service account (${response.status}).`);
    const { access_token, expires_in } = (await response.json()) as { access_token: string; expires_in: number };
    this.token = { value: access_token, expiresAt: Date.now() + (expires_in - 60) * 1000 };
    return access_token;
  }
}
