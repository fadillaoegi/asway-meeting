import type { FaceLandmarkerResult } from "@mediapipe/tasks-vision";
import { describe, expect, it } from "vitest";
import { IDLE_POSE } from "../../src/client/avatars";
import { poseFrom } from "../../src/client/gateways/face-pose";

/** Wajah buatan di tengah gambar 16:9; hanya titik yang dipakai yang diisi. */
function face(change: Record<number, [number, number]> = {}, shapes: Record<string, number> = {}) {
  const points: Record<number, [number, number]> = {
    10: [0.5, 0.25],
    152: [0.5, 0.75],
    33: [0.42, 0.42],
    263: [0.58, 0.42],
    1: [0.5, 0.555],
    ...change,
  };
  const landmarks = Array.from({ length: 478 }, (_, i) => {
    const [x, y] = points[i] ?? [0.5, 0.5];
    return { x, y, z: 0 };
  });
  const categories = Object.entries(shapes).map(([categoryName, score]) => ({ categoryName, score }));
  return { faceLandmarks: [landmarks], faceBlendshapes: [{ categories }] } as unknown as FaceLandmarkerResult;
}

describe("pose avatar dari wajah", () => {
  it("wajah lurus menghasilkan pose lurus", () => {
    const pose = poseFrom(face(), 16 / 9)!;
    expect(pose).toMatchObject({ x: 0.5, y: 0.5, roll: 0, yaw: 0, blinkLeft: 0, mouth: 0 });
    expect(pose.size).toBeCloseTo(0.5);
    expect(pose.pitch).toBeCloseTo(0);
  });

  it("kepala miring, menoleh, dan menunduk terbaca", () => {
    expect(poseFrom(face({ 33: [0.42, 0.37], 263: [0.58, 0.47] }), 16 / 9)!.roll).toBeGreaterThan(0.2);
    expect(poseFrom(face({ 1: [0.55, 0.555] }), 16 / 9)!.yaw).toBeGreaterThan(0.3);
    expect(poseFrom(face({ 1: [0.5, 0.62] }), 16 / 9)!.pitch).toBeGreaterThan(0.3);
  });

  it("mata kiri orangnya ada di sisi kanan gambar, dan mulut mengikuti rahang", () => {
    const pose = poseFrom(face({}, { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.1, jawOpen: 0.5 }), 16 / 9)!;
    expect(pose.blinkRight).toBe(1);
    expect(pose.blinkLeft).toBe(0);
    expect(pose.mouth).toBeCloseTo(0.8);
  });

  it("tanpa wajah tidak ada pose, dan pose diam tidak berkedip", () => {
    expect(poseFrom({ faceLandmarks: [], faceBlendshapes: [] } as unknown as FaceLandmarkerResult, 1)).toBeNull();
    expect(IDLE_POSE.blinkLeft).toBe(0);
  });
});
