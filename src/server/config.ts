const production = process.env.NODE_ENV === "production";

function required(name: string, developmentDefault: string): string {
  const value = process.env[name];
  if (value) return value;
  if (production) throw new Error(`Environment variable ${name} wajib diisi untuk production.`);
  return developmentDefault;
}

const port = Number(process.env.PORT ?? 3000);

// Nilai bawaan sama dengan livekit.dev.yaml, jadi `npm run dev` jalan tanpa file .env.
export function loadConfig() {
  return {
    port,
    dev: !production,
    dataDirectory: process.env.DATA_DIR ?? ".data",
    livekit: {
      url: required("LIVEKIT_URL", "ws://localhost:7880"),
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
    limits: {
      maxParticipants: Number(process.env.MEETING_MAX_PARTICIPANTS ?? 100),
      maxMinutes: Number(process.env.MEETING_MAX_MINUTES ?? 0),
    },
  };
}

export type Config = ReturnType<typeof loadConfig>;
