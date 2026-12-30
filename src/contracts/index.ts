export * from "./auth";
export * from "./meetings";
export * from "./session";

/** Batas unggahan latar. Gambar dikecilkan dulu di browser; video dikirim apa adanya. */
export const MAX_BACKGROUND_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_BACKGROUND_VIDEO_BYTES = 30 * 1024 * 1024;

export interface UploadedBackground {
  id: string;
}

/** Harus sama dengan versi @mediapipe/tasks-vision di package.json. */
export const VISION_VERSION = "0.10.14";
