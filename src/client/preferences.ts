import type { AvatarKind } from "./avatars";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type VideoFilter = "mono" | "sepia" | "warm" | "cool" | "vivid" | "bright";

export type VideoEffect =
  | { kind: "none" }
  | { kind: "blur" }
  | { kind: "image"; url: string }
  | { kind: "filter"; filter: VideoFilter }
  | { kind: "avatar"; avatar: AvatarKind };

export interface Preferences {
  name: string;
  micOn: boolean;
  camOn: boolean;
  micId: string;
  camId: string;
  speakerId: string;
  noiseSuppression: boolean;
  /** Mematikan semua pemrosesan suara, untuk musik. */
  originalSound: boolean;
  mirror: boolean;
  hd: boolean;
  effect: VideoEffect;
  hideSelf: boolean;
  hideNonVideo: boolean;
  gallerySize: 25 | 49;
  pushToTalk: boolean;
  chime: boolean;
  showCaptions: boolean;
  /** Izinkan ucapan sendiri diubah menjadi teks saat live caption aktif. */
  transcribeMe: boolean;
  captionLanguage: string;
  /** Bahasa terjemahan caption; kosong = tampilkan apa adanya. */
  captionTranslation: string;
}

interface PreferencesStore extends Preferences {
  set(changes: Partial<Preferences>): void;
}

export const usePreferences = create<PreferencesStore>()(
  persist(
    (set) => ({
      name: "",
      micOn: true,
      camOn: true,
      micId: "",
      camId: "",
      speakerId: "",
      noiseSuppression: true,
      originalSound: false,
      mirror: true,
      hd: true,
      effect: { kind: "none" },
      hideSelf: false,
      hideNonVideo: false,
      gallerySize: 25,
      pushToTalk: true,
      chime: true,
      showCaptions: true,
      transcribeMe: true,
      captionLanguage: "id-ID",
      captionTranslation: "",
      set,
    }),
    {
      name: "asway.preferences",
      partialize: (state) => ({
        ...state,
        // Gambar unggahan (blob:) hanya hidup selama halaman terbuka.
        effect:
          state.effect.kind === "image" && state.effect.url.startsWith("blob:")
            ? { kind: "none" as const }
            : state.effect,
      }),
    },
  ),
);
