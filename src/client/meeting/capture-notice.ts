import type { SessionView } from "@/contracts";

/** Yang perlu diberitahukan: rapat direkam atau disiarkan oleh orang selain Anda. */
export function captureByOthers({ selfId, participants, recording, stream }: SessionView) {
  return {
    recorded:
      participants.some((p) => p.recording && p.id !== selfId) ||
      (recording !== null && recording.startedBy !== selfId),
    streamed: stream !== null && stream.startedBy !== selfId,
  };
}
