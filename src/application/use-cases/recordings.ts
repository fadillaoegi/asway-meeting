import type { RecordingView, SharedRecordingView } from "../../contracts";
import { isUnfinished, type Recording } from "../../domain/recording/recording";
import { DomainError } from "../../domain/shared/domain-error";
import type { ByteRange, IdGenerator, MeetingRepository, RecordingFiles, RecordingRepository } from "../ports";

const partViews = ({ parts }: Recording) =>
  parts.map(({ id, status, startedAt, durationMs, bytes }) => ({ id, status, startedAt, durationMs, bytes }));

/** Rekaman cloud yang sudah tersimpan: melihat, membagikan, dan menghapus. */
export class RecordingsUseCase {
  constructor(
    private readonly meetings: MeetingRepository,
    private readonly recordings: RecordingRepository,
    private readonly files: RecordingFiles,
    private readonly ids: IdGenerator,
  ) {}

  async list(code: string, ownerToken: string | undefined): Promise<RecordingView[]> {
    await this.assertOwner(code, ownerToken);
    return (await this.recordings.listByMeeting(code)).map((recording) => ({
      id: recording.id,
      topic: recording.topic,
      startedAt: recording.startedAt,
      key: recording.ownerKey,
      shareKey: recording.shareKey,
      parts: partViews(recording),
    }));
  }

  /** Link lama tidak berlaku lagi setelah berhenti dibagikan, walau nanti dibagikan ulang. */
  async share(code: string, ownerToken: string | undefined, id: string, shared: boolean): Promise<void> {
    const recording = await this.owned(code, ownerToken, id);
    await this.recordings.update(recording.id, (current) => {
      current.shareKey = shared ? (current.shareKey ?? this.ids.uuid()) : null;
    });
  }

  async delete(code: string, ownerToken: string | undefined, id: string): Promise<void> {
    await this.erase(await this.owned(code, ownerToken, id));
  }

  /** Dipakai saat rapatnya dihapus; tanpa rapat, tidak ada lagi yang bisa membuka rekamannya. */
  async deleteAll(code: string): Promise<void> {
    const recordings = await this.recordings.listByMeeting(code);
    recordings.forEach(assertFinished);
    for (const recording of recordings) await this.erase(recording);
  }

  async shared(shareKey: string): Promise<SharedRecordingView> {
    const recording = await this.recordings.findByKey(shareKey);
    if (recording?.shareKey !== shareKey) {
      throw new DomainError("not_found", "Rekaman ini tidak ada atau tidak lagi dibagikan.");
    }
    const parts = partViews(recording).filter((part) => part.status === "ready");
    return { topic: recording.topic, startedAt: recording.startedAt, parts };
  }

  async open(key: string, partId: string, range: ByteRange | null) {
    const recording = await this.recordings.findByKey(key);
    const index = recording?.parts.findIndex(({ id, status }) => id === partId && status === "ready") ?? -1;
    const content = index < 0 ? null : await this.files.open(recording!.parts[index].file, range);
    if (!recording || !content) throw new DomainError("not_found", "Rekaman tidak ditemukan.");
    const suffix = recording.parts.length > 1 ? ` bagian ${index + 1}` : "";
    return { ...content, name: `${recording.topic}${suffix}.mp4` };
  }

  private async erase(recording: Recording) {
    assertFinished(recording);
    // Catatannya dihapus dulu, supaya tidak ada catatan yang menunjuk file yang sudah hilang.
    await this.recordings.delete(recording.id);
    for (const { file } of recording.parts) await this.files.delete(file);
  }

  private async owned(code: string, ownerToken: string | undefined, id: string): Promise<Recording> {
    await this.assertOwner(code, ownerToken);
    const recording = await this.recordings.find(id);
    if (recording?.meetingCode !== code) throw new DomainError("not_found", "Rekaman tidak ditemukan.");
    return recording;
  }

  private async assertOwner(code: string, ownerToken: string | undefined) {
    const meeting = await this.meetings.find(code);
    if (!meeting?.isOwnedBy(ownerToken)) throw new DomainError("not_found", "Rapat tidak ditemukan.");
  }
}

function assertFinished({ parts }: Recording) {
  if (parts.some(isUnfinished)) {
    throw new DomainError("invalid", "Rekaman masih berjalan atau diproses. Coba lagi sebentar.");
  }
}
