/** processing: perekaman selesai dan filenya sedang dirapikan. */
export type RecordingPartStatus = "recording" | "processing" | "ready" | "failed";

/** Satu file. Setiap kali rekaman dijeda lalu dilanjutkan, bagian baru dimulai. */
export interface RecordingPart {
  id: string;
  /** Id pekerjaan di mesin perekam. */
  jobId: string;
  file: string;
  status: RecordingPartStatus;
  startedAt: number;
  durationMs: number;
  bytes: number;
}

export interface Recording {
  id: string;
  meetingCode: string;
  topic: string;
  startedAt: number;
  parts: RecordingPart[];
  /** Kunci rahasia pemilik untuk membuka file, karena elemen <video> tidak bisa mengirim header. */
  ownerKey: string;
  /** Kunci pada link yang dibagikan; null = tidak dibagikan. */
  shareKey: string | null;
}

export const isUnfinished = (part: RecordingPart) =>
  part.status === "recording" || part.status === "processing";
