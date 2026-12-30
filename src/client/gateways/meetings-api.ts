import type {
  CreateMeetingPayload,
  MeetingReport,
  MeetingPreparation,
  OwnedMeetingView,
  PublicMeetingView,
  RecordingView,
  SharedRecordingView,
  UpdateMeetingPayload,
  UploadedFile,
} from "@/contracts";
import { call, json } from "./http";
import { forgetLegacyMeetings, legacyMeetings, tabId } from "./identity";

export const meetingsApi = {
  create: (input: CreateMeetingPayload) =>
    call<OwnedMeetingView>("/api/meetings", json("POST", input)),

  lookup: (code: string) => call<PublicMeetingView>(`/api/meetings/${code}`),

  listOwned: () => call<OwnedMeetingView[]>("/api/meetings"),

  /** Rapat yang dibuat di browser ini sebelum ada login dipindahkan ke akun yang sedang masuk. */
  async claimLegacy() {
    const meetings = legacyMeetings();
    if (meetings.length) await call<null>("/api/meetings/claim", json("POST", { meetings }));
    forgetLegacyMeetings();
  },

  update: (code: string, changes: UpdateMeetingPayload) =>
    call<OwnedMeetingView>(`/api/meetings/${code}`, json("PATCH", changes)),

  delete: (code: string) =>
    call<null>(`/api/meetings/${code}`, { method: "DELETE" }),

  reports: (code: string) =>
    call<MeetingReport[]>(`/api/meetings/${code}/reports`),

  preparation: (code: string) =>
    call<MeetingPreparation>(`/api/meetings/${code}/preparation`),

  prepare: (code: string, changes: Partial<MeetingPreparation>) =>
    call<MeetingPreparation>(`/api/meetings/${code}/preparation`, json("PUT", changes)),

  recordings: (code: string) =>
    call<RecordingView[]>(`/api/meetings/${code}/recordings`),

  shareRecording: (code: string, id: string, shared: boolean) =>
    call<null>(`/api/meetings/${code}/recordings/${id}`, json("PATCH", { shared })),

  deleteRecording: (code: string, id: string) =>
    call<null>(`/api/meetings/${code}/recordings/${id}`, { method: "DELETE" }),

  sharedRecording: (key: string) => call<SharedRecordingView>(`/api/recordings/${encodeURIComponent(key)}`),

  upload: (code: string, file: File) => {
    const form = new FormData();
    form.set("file", file);
    return call<UploadedFile>(`/api/meetings/${code}/files`, {
      method: "POST",
      headers: { "x-tab-id": tabId() },
      body: form,
    });
  },
};
