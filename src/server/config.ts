import { readFileSync } from "node:fs";

const production = process.env.NODE_ENV === "production";

function required(name: string, developmentDefault: string): string {
  const value = process.env[name];
  if (value) return value;
  if (production) throw new Error(`Environment variable ${name} wajib diisi untuk production.`);
  return developmentDefault;
}

/** Nama variabelnya sama dengan ERP MMI. Keduanya kosong = gambar disimpan di disk server. */
function googleDrive() {
  const rootFolder = process.env.GOOGLE_DRIVE_ROOT_FOLDER?.trim();
  const keyFile = process.env.GOOGLE_DRIVE_KEY_FILE?.trim();
  if (!rootFolder && !keyFile) return null;
  if (!rootFolder || !keyFile) {
    throw new Error("GOOGLE_DRIVE_ROOT_FOLDER dan GOOGLE_DRIVE_KEY_FILE harus diisi berdua.");
  }
  const { client_email, private_key, token_uri } = JSON.parse(readFileSync(keyFile, "utf8"));
  if (!client_email || !private_key || !token_uri) {
    throw new Error("GOOGLE_DRIVE_KEY_FILE bukan file kunci service account.");
  }
  return {
    key: { client_email, private_key, token_uri },
    rootFolder,
    folder: process.env.GOOGLE_DRIVE_FOLDER?.trim() || "asway-meeting-backgrounds",
  };
}

const port = Number(process.env.PORT ?? 3000);
const livekitUrl = required("LIVEKIT_URL", "ws://localhost:7880");

// Nilai bawaan sama dengan livekit.dev.yaml, jadi `pnpm run dev` jalan tanpa file .env.
export function loadConfig() {
  return {
    port,
    /** Kosong = semua alamat. Di VPS 127.0.0.1, supaya hanya bisa dibuka lewat Nginx. */
    bindAddress: process.env.BIND_ADDRESS || undefined,
    dev: !production,
    dataDirectory: process.env.DATA_DIR ?? ".data",
    // Bawaannya Postgres di docker-compose.yaml.
    databaseUrl: required("DATABASE_URL", "postgres://asway:asway-local-development-only@127.0.0.1:5433/asway"),
    livekit: {
      url: livekitUrl,
      internalUrl: process.env.LIVEKIT_INTERNAL_URL || livekitUrl,
      apiKey: required("LIVEKIT_API_KEY", "devkey"),
      apiSecret: required("LIVEKIT_API_SECRET", "asway-local-development-secret-only"),
    },
    /** Rekaman cloud dan live streaming; butuh LiveKit Egress (lihat docker-compose.yaml). */
    egress:
      process.env.CLOUD_RECORDING === "1"
        ? {
            pageUrl: process.env.RECORDER_PAGE_URL ?? `http://host.docker.internal:${port}/recorder`,
            outputDirectory: process.env.EGRESS_OUTPUT_DIR ?? "/out",
          }
        : null,
    googleDrive: googleDrive(),
    limits: {
      maxParticipants: Number(process.env.MEETING_MAX_PARTICIPANTS ?? 100),
      maxMinutes: Number(process.env.MEETING_MAX_MINUTES ?? 0),
    },
  };
}

export type Config = ReturnType<typeof loadConfig>;
