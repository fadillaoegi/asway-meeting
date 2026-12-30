import { usePreferences } from "@/client/preferences";

const NOTES = {
  join: [660, 880],
  leave: [660, 440],
  knock: [520, 520],
  hand: [740],
  message: [900],
} as const;

let context: AudioContext | null = null;

export function chime(kind: keyof typeof NOTES) {
  if (!usePreferences.getState().chime) return;
  context ??= new AudioContext();
  const start = context.currentTime;
  NOTES[kind].forEach((frequency, index) => {
    const oscillator = context!.createOscillator();
    const gain = context!.createGain();
    const at = start + index * 0.13;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.08, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
    oscillator.connect(gain).connect(context!.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.2);
  });
}
