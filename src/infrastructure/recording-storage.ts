import { createReadStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { ByteRange, RecordingFiles, RecordingRepository } from "../application/ports";
import { isUnfinished, type Recording } from "../domain/recording/recording";
import { JsonStore } from "./json-store";

export class JsonRecordingRepository implements RecordingRepository {
  private readonly store: JsonStore<Record<string, Recording>>;

  constructor(directory: string) {
    this.store = new JsonStore(path.join(directory, "recordings.json"), {});
  }

  private async all() {
    return Object.values(await this.store.read());
  }

  async find(id: string) {
    return (await this.all()).find((recording) => recording.id === id) ?? null;
  }
  async findByKey(key: string) {
    return (await this.all()).find(({ ownerKey, shareKey }) => key === ownerKey || key === shareKey) ?? null;
  }
  async listByMeeting(code: string) {
    return (await this.all())
      .filter(({ meetingCode }) => meetingCode === code)
      .sort((a, b) => b.startedAt - a.startedAt);
  }
  async listUnfinished() {
    return (await this.all()).filter(({ parts }) => parts.some(isUnfinished));
  }
  save(recording: Recording) {
    return this.store.update((all) => {
      all[recording.id] = recording;
    });
  }
  update(id: string, change: (recording: Recording) => void) {
    return this.store.update((all) => {
      if (Object.hasOwn(all, id)) change(all[id]);
    });
  }
  delete(id: string) {
    return this.store.update((all) => {
      delete all[id];
    });
  }
}

export class DiskRecordingFiles implements RecordingFiles {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = path.join(directory, "recordings");
  }

  async open(file: string, range: ByteRange | null) {
    const location = path.join(this.directory, file);
    const size = await stat(location).then(
      (info) => info.size,
      () => null,
    );
    if (size === null) return null;
    const [start, end] = bounds(range, size);
    if (start > end) return { size, start: null, end: 0, body: null };
    const body = Readable.toWeb(createReadStream(location, { start, end })) as ReadableStream<Uint8Array>;
    return { size, start, end, body };
  }

  async delete(file: string) {
    await rm(path.join(this.directory, file), { force: true });
  }
}

function bounds(range: ByteRange | null, size: number): [number, number] {
  if (!range) return [0, size - 1];
  if (range.start === null) return [Math.max(0, size - (range.end ?? 0)), size - 1];
  return [range.start, Math.min(range.end ?? size - 1, size - 1)];
}
