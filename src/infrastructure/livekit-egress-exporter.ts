import {
  EgressClient,
  type EgressInfo,
  EgressStatus,
  EncodedFileOutput,
  EncodingOptionsPreset,
  StreamOutput,
  StreamProtocol,
} from "livekit-server-sdk";
import type { ExportStatus, MediaExporter } from "../application/ports";
import type { LiveKitConfig } from "./livekit-media-gateway";

export interface EgressConfig {
  /** Halaman perekam, dilihat dari dalam container egress. */
  pageUrl: string;
  /** Folder rekaman di dalam container egress; folder yang sama dibaca aplikasi. */
  outputDirectory: string;
}

/** Menjalankan Chrome butuh waktu, terutama saat mesin sedang sibuk. */
const START_TIMEOUT_SECONDS = 30;

const STATES: Record<EgressStatus, ExportStatus["state"]> = {
  [EgressStatus.EGRESS_STARTING]: "starting",
  [EgressStatus.EGRESS_ACTIVE]: "running",
  [EgressStatus.EGRESS_ENDING]: "stopping",
  [EgressStatus.EGRESS_COMPLETE]: "complete",
  // Batas durasi tercapai; yang sudah terekam tetap utuh.
  [EgressStatus.EGRESS_LIMIT_REACHED]: "complete",
  [EgressStatus.EGRESS_FAILED]: "failed",
  [EgressStatus.EGRESS_ABORTED]: "failed",
};

function toStatus({ status, fileResults, streamResults }: EgressInfo): ExportStatus {
  const state = STATES[status];
  const result = fileResults[0];
  const saved = (state === "complete" || state === "failed") && result && result.size > BigInt(0);
  return {
    state,
    file: saved
      ? { durationMs: Math.round(Number(result.duration) / 1_000_000), bytes: Number(result.size) }
      : null,
    retries: streamResults[0]?.retries ?? 0,
  };
}

export class LiveKitEgressExporter implements MediaExporter {
  private readonly client: EgressClient;

  constructor(
    livekit: LiveKitConfig,
    private readonly config: EgressConfig,
  ) {
    this.client = new EgressClient(livekit.internalUrl.replace(/^ws/, "http"), livekit.apiKey, livekit.apiSecret, {
      requestTimeout: START_TIMEOUT_SECONDS,
    });
  }

  record({ room, observer, file }: { room: string; observer: string; file: string }) {
    const filepath = `${this.config.outputDirectory}/${file}`;
    return this.start(room, observer, { file: new EncodedFileOutput({ filepath, disableManifest: true }) });
  }

  stream({ room, observer, address }: { room: string; observer: string; address: string }) {
    return this.start(room, observer, {
      stream: new StreamOutput({ protocol: StreamProtocol.RTMP, urls: [address] }),
    });
  }

  private async start(
    room: string,
    observer: string,
    output: Parameters<EgressClient["startRoomCompositeEgress"]>[1],
  ) {
    const page = new URL(this.config.pageUrl);
    page.searchParams.set("observer", observer);
    const { egressId } = await this.client.startRoomCompositeEgress(room, output, {
      customBaseUrl: page.toString(),
      encodingOptions: EncodingOptionsPreset.H264_720P_30,
    });
    return egressId;
  }

  async stop(jobId: string) {
    try {
      await this.client.stopEgress(jobId);
    } catch (error) {
      // Sudah berhenti lebih dulu, misalnya karena rapatnya berakhir.
      const { status } = error as { status?: number };
      if (status !== 404 && status !== 412) throw error;
    }
  }

  async status(jobIds: string[]) {
    const wanted = new Set(jobIds);
    const statuses = new Map<string, ExportStatus>();
    for (const info of await this.client.listEgress()) {
      if (wanted.has(info.egressId)) statuses.set(info.egressId, toStatus(info));
    }
    return statuses;
  }
}
