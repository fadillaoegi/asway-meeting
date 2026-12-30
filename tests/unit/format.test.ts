import { afterEach, describe, expect, it } from "vitest";
import { formatDateTime, formatTime } from "../../src/client/format";
import { usePreferences } from "../../src/client/preferences";

const at = (hour: number, minute: number) => new Date(2026, 11, 30, hour, minute).getTime();

describe("jam", () => {
  afterEach(() => usePreferences.setState({ language: "auto" }));

  it.each(["id", "en"] as const)("selalu memakai format 24 jam (%s)", (language) => {
    usePreferences.setState({ language });
    expect(formatTime(at(15, 41))).toMatch(/^15[.:]41$/);
    expect(formatTime(at(0, 5))).toMatch(/^00[.:]05$/);
    expect(formatDateTime(at(23, 30))).toMatch(/23[.:]30/);
    expect(formatDateTime(at(23, 30))).not.toMatch(/AM|PM/);
  });
});
