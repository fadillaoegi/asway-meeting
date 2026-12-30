import { z } from "zod";
import type { MeetingKind, MeetingOptions } from "../domain/meeting/meeting";
import type { Schedule } from "../domain/meeting/schedule";
import type { PollQuestion, PollResponse, QuestionResult } from "../domain/session/polls";
import type { RecordingPartStatus } from "../domain/recording/recording";
import type { AttendanceEntry } from "../domain/session/types";

export type { MeetingKind, MeetingOptions } from "../domain/meeting/meeting";
export type { Recurrence, Schedule } from "../domain/meeting/schedule";

const optionsSchema = z.object({
  waitingRoom: z.boolean(),
  joinBeforeHost: z.boolean(),
  joinBeforeHostMinutes: z.number().int().min(0).max(60).nullable(),
  muteOnEntry: z.boolean(),
  hostVideo: z.boolean(),
  participantVideo: z.boolean(),
  e2ee: z.boolean(),
});

export const pollSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(200),
  anonymous: z.boolean(),
  quiz: z.boolean(),
  questions: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        type: z.enum(["single", "multiple", "short"]),
        text: z.string().trim().min(1).max(500),
        options: z.array(z.string().trim().min(1).max(200)).max(10),
        correct: z.array(z.number().int().min(0).max(9)).max(10),
      }),
    )
    .min(1)
    .max(50),
});
/** Yang bisa disusun pemilik sebelum rapat dimulai. */
export const preparationSchema = z.object({
  polls: z.array(pollSchema).max(50),
  breakout: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(32),
        members: z.array(z.string().trim().min(1).max(64)).max(200),
      }),
    )
    .max(50),
});
export type MeetingPreparation = z.infer<typeof preparationSchema>;

const scheduleSchema = z.object({
  startsAt: z.number().int().positive(),
  durationMinutes: z.number().int().min(5).max(24 * 60),
  timeZone: z.string().min(1).max(64),
  recurrence: z.enum(["none", "daily", "weekly", "monthly"]),
});

export const createMeetingSchema = z.object({
  topic: z.string().min(1).max(200),
  kind: z.enum(["instant", "scheduled", "personal"]),
  passcode: z.string().max(10).optional(),
  schedule: scheduleSchema.nullable().default(null),
  options: optionsSchema.partial().default({}),
});
export type CreateMeetingPayload = z.input<typeof createMeetingSchema>;

export const updateMeetingSchema = z
  .object({
    topic: z.string().min(1).max(200),
    passcode: z.string().max(10),
    schedule: scheduleSchema.nullable(),
    options: optionsSchema,
  })
  .partial();
export type UpdateMeetingPayload = z.infer<typeof updateMeetingSchema>;

/** Rapat yang dibuat di browser ini sebelum ada login. */
export const claimMeetingsSchema = z.object({
  meetings: z.array(z.object({ code: z.string(), ownerToken: z.string() })).max(200),
});

/** Yang boleh diketahui siapa pun yang memegang Meeting ID. */
export interface PublicMeetingView {
  code: string;
  topic: string;
  requiresPasscode: boolean;
  e2ee: boolean;
  live: boolean;
  /** Hubungan yang bertanya dengan rapat ini. */
  viewer: "owner" | "account" | "guest";
}

export interface OwnedMeetingView {
  code: string;
  topic: string;
  kind: MeetingKind;
  passcode: string;
  hostKey: string;
  schedule: Schedule | null;
  nextStartsAt: number | null;
  options: MeetingOptions;
  live: boolean;
  createdAt: number;
}

/** Catatan satu rapat yang sudah selesai, hanya untuk pemiliknya. */
export interface MeetingReport {
  id: string;
  meetingCode: string;
  topic: string;
  startedAt: number;
  endedAt: number;
  attendance: AttendanceEntry[];
  polls: {
    title: string;
    questions: PollQuestion[];
    responses: PollResponse[];
    results: QuestionResult[];
  }[];
}

export type { RecordingPartStatus } from "../domain/recording/recording";

export interface RecordingPartView {
  id: string;
  status: RecordingPartStatus;
  startedAt: number;
  durationMs: number;
  bytes: number;
}

/** Rekaman cloud, hanya untuk pemilik rapat. */
export interface RecordingView {
  id: string;
  topic: string;
  startedAt: number;
  /** Untuk membuka file; jangan dibagikan. */
  key: string;
  shareKey: string | null;
  parts: RecordingPartView[];
}

/** Yang dilihat orang dengan link rekaman. */
export type SharedRecordingView = Pick<RecordingView, "topic" | "startedAt" | "parts">;

export const shareRecordingSchema = z.object({ shared: z.boolean() });

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  type: string;
}

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
