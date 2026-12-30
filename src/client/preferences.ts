import type { AvatarKind } from "./avatars";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { browserLanguages, detectLanguage, type Language } from "./i18n/detect";

export type VideoFilter = "mono" | "sepia" | "warm" | "cool" | "vivid" | "bright";

/** `image` juga dipakai untuk video; jenisnya dikenali saat dimuat. */
export type Background = { kind: "none" } | { kind: "blur" } | { kind: "image"; url: string };

export interface UploadedBackdrop {
  id: string;
  /** Cuplikan kecil untuk video; null = gambar. */
  poster: string | null;
}

/** Latar, filter, dan avatar dipilih terpisah dan bisa dipakai bersamaan. */
export interface VideoEffects {
  background: Background;
  filter: VideoFilter | null;
  avatar: AvatarKind | null;
  /** Warna layar polos di belakang orangnya, "auto" = dicari sendiri, null = tidak punya. */
  greenScreen: "auto" | string | null;
}

const NO_EFFECTS: VideoEffects = { background: { kind: "none" }, filter: null, avatar: null, greenScreen: null };

/** Versi 0 hanya mengenal satu `effect`; versi 1 menyimpan unggahan sebagai daftar id. */
export function migratePreferences(stored: unknown): Partial<Preferences> {
  const { effect, uploadedBackgrounds, ...others } = (stored ?? {}) as Omit<
    Partial<Preferences>,
    "uploadedBackgrounds"
  > & {
    uploadedBackgrounds?: (string | UploadedBackdrop)[];
    effect?: Background | { kind: "filter"; filter: VideoFilter } | { kind: "avatar"; avatar: AvatarKind };
  };
  const uploads = uploadedBackgrounds?.map((item) => (typeof item === "string" ? { id: item, poster: null } : item));
  const rest: Partial<Preferences> = uploads ? { ...others, uploadedBackgrounds: uploads } : others;
  if (effect?.kind === "filter") return { ...rest, filter: effect.filter };
  if (effect?.kind === "avatar") return { ...rest, avatar: effect.avatar };
  return effect ? { ...rest, background: effect } : rest;
}

export interface Preferences extends VideoEffects {
  /** "auto" mengikuti pengaturan bahasa browser. */
  language: Language | "auto";
  name: string;
  /** Foto profil: JPEG kecil dalam base64; kosong = inisial. */
  photo: string;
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
  /** Gambar dan video latar yang pernah diunggah dari browser ini. */
  uploadedBackgrounds: UploadedBackdrop[];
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
      language: "auto",
      name: "",
      photo: "",
      micOn: true,
      camOn: true,
      micId: "",
      camId: "",
      speakerId: "",
      noiseSuppression: true,
      originalSound: false,
      mirror: true,
      hd: true,
      ...NO_EFFECTS,
      uploadedBackgrounds: [],
      hideSelf: false,
      hideNonVideo: false,
      gallerySize: 25,
      pushToTalk: true,
      chime: true,
      showCaptions: true,
      transcribeMe: true,
      captionLanguage: detectLanguage(browserLanguages()) === "id" ? "id-ID" : "en-US",
      captionTranslation: "",
      set,
    }),
    {
      name: "asway.preferences",
      version: 2,
      migrate: (stored) => migratePreferences(stored) as PreferencesStore,
    },
  ),
);
