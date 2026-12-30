export type DomainErrorCode =
  | "not_found"
  | "unauthenticated"
  | "forbidden"
  | "invalid"
  | "wrong_passcode"
  | "locked"
  | "removed"
  | "full"
  | "share_busy"
  | "too_many";

/** Pelanggaran aturan bisnis. `message` aman ditampilkan ke pengguna. */
export class DomainError extends Error {
  readonly isDomainError = true;

  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

// Structural, bukan instanceof: server.ts dan bundle Next memuat salinan modul yang berbeda.
export function isDomainError(error: unknown): error is DomainError {
  return typeof error === "object" && error !== null && "isDomainError" in error;
}
