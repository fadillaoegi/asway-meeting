import { describe, expect, it } from "vitest";
import { nextOccurrence, type Recurrence } from "../../src/domain/meeting/schedule";

const at = (iso: string) => Date.parse(iso);
const next = (recurrence: Recurrence, now: string, startsAt = "2026-01-31T02:00:00Z") => {
  const result = nextOccurrence(
    { startsAt: at(startsAt), durationMinutes: 60, timeZone: "Asia/Jakarta", recurrence },
    at(now),
  );
  return result === null ? null : new Date(result).toISOString();
};

describe("nextOccurrence", () => {
  it("tetap menunjuk rapat yang sedang berlangsung", () => {
    expect(next("none", "2026-01-31T02:30:00Z")).toBe("2026-01-31T02:00:00.000Z");
  });
  it("null setelah rapat sekali jalan selesai", () => {
    expect(next("none", "2026-01-31T03:00:00Z")).toBeNull();
  });
  it("maju per hari dan per minggu", () => {
    expect(next("daily", "2026-02-02T03:00:00Z")).toBe("2026-02-03T02:00:00.000Z");
    expect(next("weekly", "2026-02-01T00:00:00Z")).toBe("2026-02-07T02:00:00.000Z");
  });
  it("bulanan memakai tanggal terakhir bila bulannya lebih pendek", () => {
    expect(next("monthly", "2026-02-01T00:00:00Z")).toBe("2026-02-28T02:00:00.000Z");
    expect(next("monthly", "2026-03-01T00:00:00Z")).toBe("2026-03-31T02:00:00.000Z");
  });
});
