import { describe, expect, it } from "vitest";
import { initials } from "../../src/client/photo";
import { commandSchema } from "../../src/contracts/session";

describe("foto profil", () => {
  it("mengambil inisial dari dua kata pertama", () => {
    expect(initials("Budi")).toBe("B");
    expect(initials("  budi   santoso wijaya ")).toBe("BS");
    expect(initials("😀 Amy")).toBe("😀A");
    expect(initials("")).toBe("");
  });

  it("server hanya menerima JPEG kecil", () => {
    const accepts = (jpeg: string | null) => commandSchema.safeParse({ name: "set_photo", jpeg }).success;
    expect(accepts(null)).toBe(true);
    expect(accepts("/9j/4AAQSkZJRg==")).toBe(true);
    expect(accepts("PHN2Zz48L3N2Zz4=")).toBe(false);
    expect(accepts('/9j/"><script>')).toBe(false);
    expect(accepts(`/9j/${"A".repeat(100_000)}`)).toBe(false);
  });
});
