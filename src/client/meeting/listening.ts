import type { ParticipantView } from "@/contracts";

const ORIGINAL_UNDER_INTERPRETER = 0.2;

/** Seberapa keras suara seseorang terdengar, sesuai saluran bahasa yang dipilih pendengar. */
export function voiceVolume(
  speaker: Pick<ParticipantView, "channel">,
  participants: Pick<ParticipantView, "channel">[],
  listenTo: string | null,
  muteOriginal: boolean,
): number {
  if (speaker.channel) return speaker.channel === listenTo ? 1 : 0;
  const interpreted = listenTo !== null && participants.some((p) => p.channel === listenTo);
  // Tanpa penerjemah di saluran itu, suara asli tetap penuh supaya rapat tidak menjadi sunyi.
  if (!interpreted) return 1;
  return muteOriginal ? 0 : ORIGINAL_UNDER_INTERPRETER;
}
