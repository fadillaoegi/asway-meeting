import { VISION_VERSION } from "@/contracts";

/** Disajikan server sendiri, jadi efek dan avatar tidak bergantung pada CDN luar. */
const VISION_WASM = `/vision/${VISION_VERSION}`;
const SEGMENTER_MODEL = "/models/selfie_segmenter.tflite";
const FACE_MODEL = "/models/face_landmarker.task";

async function load() {
  const vision = await import("@mediapipe/tasks-vision");
  return { vision, files: await vision.FilesetResolver.forVisionTasks(VISION_WASM) };
}

/** Menemukan orang di dalam gambar. Berjalan di perangkat sendiri; gambar tidak dikirim ke mana pun. */
export async function createPersonSegmenter() {
  const { vision, files } = await load();
  return vision.ImageSegmenter.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: SEGMENTER_MODEL,
      delegate: "GPU",
    },
    runningMode: "IMAGE",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
}

/** Sama, untuk video sendiri. Topengnya digambar di kanvas WebGL yang juga menyusun hasilnya. */
export async function createVideoSegmenter(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const { vision, files } = await load();
  return vision.ImageSegmenter.createFromOptions(files, {
    baseOptions: { modelAssetPath: SEGMENTER_MODEL, delegate: "GPU" },
    canvas,
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
}

/** Membaca letak dan ekspresi satu wajah, juga sepenuhnya di perangkat sendiri. */
export async function createFaceReader() {
  const { vision, files } = await load();
  return vision.FaceLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetPath: FACE_MODEL,
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
  });
}
