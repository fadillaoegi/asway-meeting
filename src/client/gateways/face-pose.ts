import type { FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import type { Pose } from "@/client/avatars";

// Nomor titik pada model wajah MediaPipe. "Kiri" berarti sisi kiri gambar.
const FOREHEAD = 10;
const CHIN = 152;
const NOSE = 1;
const EYE_LEFT = 33;
const EYE_RIGHT = 263;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Menerjemahkan hasil baca wajah menjadi pose avatar; null bila tidak ada wajah. */
export function poseFrom(result: FaceLandmarkerResult, aspect: number): Pose | null {
  const points = result.faceLandmarks[0];
  if (!points) return null;
  // Lebar disamakan satuannya dengan tinggi, supaya sudut dan jarak tidak terdistorsi.
  const at = (index: number) => ({ x: points[index].x * aspect, y: points[index].y });
  const [top, chin, nose, left, right] = [FOREHEAD, CHIN, NOSE, EYE_LEFT, EYE_RIGHT].map(at);
  const eyes = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const span = Math.hypot(right.x - left.x, right.y - left.y);
  const size = Math.hypot(chin.x - top.x, chin.y - top.y);
  const roll = Math.atan2(right.y - left.y, right.x - left.x);
  // Letak hidung terhadap mata, dilihat seolah kepala tegak.
  const dx = nose.x - eyes.x;
  const dy = nose.y - eyes.y;
  const across = (dx * Math.cos(roll) + dy * Math.sin(roll)) / span;
  const down = (dy * Math.cos(roll) - dx * Math.sin(roll)) / size;

  const shapes = new Map(
    result.faceBlendshapes[0]?.categories.map(({ categoryName, score }) => [categoryName, score]),
  );
  const score = (name: string) => shapes.get(name) ?? 0;
  // Mata yang terbuka pun sering bernilai sekitar 0,1 sampai 0,2.
  const blink = (name: string) => clamp((score(name) - 0.25) / 0.35, 0, 1);
  return {
    x: clamp((top.x + chin.x) / 2 / aspect, 0.15, 0.85),
    y: clamp((top.y + chin.y) / 2, 0.3, 0.7),
    size: clamp(size, 0.25, 0.6),
    roll: clamp(roll, -0.7, 0.7),
    yaw: clamp(across * 2, -1, 1),
    pitch: clamp((down - 0.27) * 4, -1, 1),
    // Di model, "Left" adalah mata kiri orangnya, yang tampak di sisi kanan gambar.
    blinkLeft: blink("eyeBlinkRight"),
    blinkRight: blink("eyeBlinkLeft"),
    mouth: clamp(score("jawOpen") * 1.6, 0, 1),
    smile: clamp((score("mouthSmileLeft") + score("mouthSmileRight")) / 2 + 0.15, 0, 1),
    brow: clamp(score("browInnerUp"), 0, 1),
  };
}
