import { describe, expect, it } from "vitest";
import { voiceVolume } from "../../src/client/meeting/listening";

describe("volume saat interpretasi", () => {
  const host = { channel: null };
  const interpreter = { channel: "en-US" };
  const all = [host, interpreter];

  it("suara asli mengecil di belakang penerjemah, atau dimatikan", () => {
    expect(voiceVolume(host, all, "en-US", false)).toBe(0.2);
    expect(voiceVolume(host, all, "en-US", true)).toBe(0);
    expect(voiceVolume(interpreter, all, "en-US", false)).toBe(1);
  });

  it("penerjemah tidak terdengar di suara asli maupun bahasa lain", () => {
    expect(voiceVolume(interpreter, all, null, false)).toBe(0);
    expect(voiceVolume(interpreter, all, "id-ID", false)).toBe(0);
  });

  it("suara asli tetap penuh bila tidak ada penerjemah di bahasa itu", () => {
    expect(voiceVolume(host, all, "id-ID", true)).toBe(1);
  });
});
