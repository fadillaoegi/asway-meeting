import { DomainError } from "../shared/domain-error";

export interface Account {
  id: string;
  /** Sudah dirapikan `normalizeEmail`, jadi satu alamat hanya punya satu bentuk. */
  email: string;
  name: string;
  createdAt: number;
}

const MAX_NAME = 64;
const MAX_EMAIL = 254;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function openAccount(input: { id: string; email: string; name: string; password: string; now: number }): Account {
  const email = normalizeEmail(input.email);
  if (email.length > MAX_EMAIL || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError("invalid", "Alamat email tidak valid.");
  }
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
  if (!name) throw new DomainError("invalid", "Nama tidak boleh kosong.");
  if (input.password.length < MIN_PASSWORD || input.password.length > MAX_PASSWORD) {
    throw new DomainError("invalid", `Password harus ${MIN_PASSWORD} sampai ${MAX_PASSWORD} karakter.`);
  }
  return { id: input.id, email, name, createdAt: input.now };
}
