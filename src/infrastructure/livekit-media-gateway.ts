import { AccessToken, RoomConfiguration, RoomServiceClient, TrackSource } from "livekit-server-sdk";
import type { MediaGateway } from "../application/ports";
import type { MediaPermissions } from "../domain/session/types";

export interface LiveKitConfig {
  /** Alamat yang dipakai browser, ws:// atau wss://. */
  url: string;
  /** Alamat yang dipakai server ini untuk mengatur ruangan. */
  internalUrl: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * Ruang kosong biasanya ditutup LiveKit setelah 20 detik, dan itu mematikan rekaman cloud saat semua
 * orang sedang di breakout room. Aplikasi menutup ruangnya sendiri, jadi batas ini hanya cadangan.
 */
const EMPTY_ROOM_SECONDS = 6 * 60 * 60;

function sourcesFor(permissions: MediaPermissions): TrackSource[] {
  return [
    ...(permissions.mic ? [TrackSource.MICROPHONE] : []),
    ...(permissions.cam ? [TrackSource.CAMERA] : []),
    ...(permissions.share ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
  ];
}

/** Peserta/room yang belum atau tidak lagi tersambung bukan kesalahan. */
async function ignoreMissing(task: Promise<unknown>): Promise<void> {
  try {
    await task;
  } catch (error) {
    if ((error as { status?: number }).status !== 404) throw error;
  }
}

export class LiveKitMediaGateway implements MediaGateway {
  private readonly rooms: RoomServiceClient;

  constructor(private readonly config: LiveKitConfig) {
    this.rooms = new RoomServiceClient(
      config.internalUrl.replace(/^ws/, "http"),
      config.apiKey,
      config.apiSecret,
    );
  }

  async credentials(input: {
    room: string;
    participantId: string;
    name: string;
    permissions: MediaPermissions;
  }) {
    const sources = sourcesFor(input.permissions);
    const token = new AccessToken(this.config.apiKey, this.config.apiSecret, {
      identity: input.participantId,
      name: input.name,
      ttl: "5m",
    });
    token.addGrant({
      room: input.room,
      roomJoin: true,
      canSubscribe: true,
      canPublish: sources.length > 0,
      canPublishSources: sources,
      canPublishData: false,
    });
    token.roomConfig = new RoomConfiguration({
      emptyTimeout: EMPTY_ROOM_SECONDS,
      departureTimeout: EMPTY_ROOM_SECONDS,
    });
    return { room: input.room, url: this.config.url, token: await token.toJwt() };
  }

  setPermissions(room: string, participantId: string, permissions: MediaPermissions) {
    const sources = sourcesFor(permissions);
    return ignoreMissing(
      this.rooms.updateParticipant(room, participantId, {
        permission: {
          canSubscribe: true,
          canPublish: sources.length > 0,
          canPublishSources: sources,
          canPublishData: false,
        },
      }),
    );
  }

  mute(room: string, participantId: string, source: "mic" | "cam") {
    const wanted = source === "mic" ? TrackSource.MICROPHONE : TrackSource.CAMERA;
    return ignoreMissing(
      this.rooms.getParticipant(room, participantId).then((participant) =>
        Promise.all(
          participant.tracks
            .filter((track) => track.source === wanted && !track.muted)
            .map((track) => this.rooms.mutePublishedTrack(room, participantId, track.sid, true)),
        ),
      ),
    );
  }

  disconnect(room: string, participantId: string) {
    return ignoreMissing(this.rooms.removeParticipant(room, participantId));
  }

  closeRoom(room: string) {
    return ignoreMissing(this.rooms.deleteRoom(room));
  }
}
