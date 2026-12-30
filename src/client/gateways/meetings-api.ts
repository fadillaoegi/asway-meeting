import type {
  CreatedMeeting,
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
import { t, translate } from "@/client/i18n";
import { ownedMeetings, ownerTokenFor, tabId } from "./identity";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError("network", t("Tidak bisa menghubungi server. Periksa koneksi Anda."));
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.code ?? "internal", translate(data?.message ?? "Terjadi kesalahan di server."));
  }
  return data as T;
}

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

const ownerHeaders = (code: string) => ({ "x-owner-token": ownerTokenFor(code) ?? "" });

export const meetingsApi = {
  create: (input: CreateMeetingPayload) =>
    call<CreatedMeeting>("/api/meetings", json("POST", input)),

  lookup: (code: string) => call<PublicMeetingView>(`/api/meetings/${code}`),

  listOwned: () =>
    call<OwnedMeetingView[]>("/api/meetings/owned", json("POST", { meetings: ownedMeetings() })),

  update: (code: string, changes: UpdateMeetingPayload) =>
    call<OwnedMeetingView>(`/api/meetings/${code}`, json("PATCH", changes, ownerHeaders(code))),

  delete: (code: string) =>
    call<null>(`/api/meetings/${code}`, { method: "DELETE", headers: ownerHeaders(code) }),

  reports: (code: string) =>
    call<MeetingReport[]>(`/api/meetings/${code}/reports`, { headers: ownerHeaders(code) }),

  preparation: (code: string) =>
    call<MeetingPreparation>(`/api/meetings/${code}/preparation`, { headers: ownerHeaders(code) }),

  prepare: (code: string, changes: Partial<MeetingPreparation>) =>
    call<MeetingPreparation>(`/api/meetings/${code}/preparation`, json("PUT", changes, ownerHeaders(code))),

  recordings: (code: string) =>
    call<RecordingView[]>(`/api/meetings/${code}/recordings`, { headers: ownerHeaders(code) }),

  shareRecording: (code: string, id: string, shared: boolean) =>
    call<null>(`/api/meetings/${code}/recordings/${id}`, json("PATCH", { shared }, ownerHeaders(code))),

  deleteRecording: (code: string, id: string) =>
    call<null>(`/api/meetings/${code}/recordings/${id}`, { method: "DELETE", headers: ownerHeaders(code) }),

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
