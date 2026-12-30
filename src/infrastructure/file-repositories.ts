import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type {
  FileStorage,
  MaterialsRepository,
  MeetingReportRepository,
  MeetingRepository,
  Report,
  ReportRepository,
} from "../application/ports";
import type { MeetingReport, UploadedFile } from "../contracts";
import { DEFAULT_MEETING_OPTIONS, Meeting, type MeetingProps } from "../domain/meeting/meeting";
import type { MeetingMaterials } from "../domain/session/types";
import { JsonStore } from "./json-store";

export class JsonMeetingRepository implements MeetingRepository {
  private readonly store: JsonStore<Record<string, MeetingProps>>;

  constructor(directory: string) {
    this.store = new JsonStore(path.join(directory, "meetings.json"), {});
  }

  async find(code: string) {
    const props = (await this.store.read())[code];
    if (!props) return null;
    // Rapat yang dibuat sebelum sebuah opsi ada memakai nilai bawaannya.
    return new Meeting({ ...props, options: { ...DEFAULT_MEETING_OPTIONS, ...props.options } });
  }
  save(meeting: Meeting) {
    return this.store.update((all) => {
      all[meeting.code] = meeting.props;
    });
  }
  delete(code: string) {
    return this.store.update((all) => {
      delete all[code];
    });
  }
}

export class JsonReportRepository implements ReportRepository {
  private readonly store: JsonStore<Report[]>;

  constructor(directory: string) {
    this.store = new JsonStore(path.join(directory, "reports.json"), []);
  }

  add(report: Report) {
    return this.store.update((all) => {
      all.push(report);
    });
  }
}

export class JsonMeetingReportRepository implements MeetingReportRepository {
  private readonly store: JsonStore<MeetingReport[]>;

  constructor(directory: string) {
    this.store = new JsonStore(path.join(directory, "meeting-reports.json"), []);
  }

  add(report: MeetingReport) {
    return this.store.update((all) => {
      all.push(report);
    });
  }
  async listByMeeting(code: string) {
    const all = await this.store.read();
    return all.filter((report) => report.meetingCode === code).reverse();
  }
}

const NO_MATERIALS: MeetingMaterials = { polls: [], breakout: [], whiteboard: [] };

export class JsonMaterialsRepository implements MaterialsRepository {
  private readonly store: JsonStore<Record<string, MeetingMaterials>>;

  constructor(directory: string) {
    this.store = new JsonStore(path.join(directory, "materials.json"), {});
  }

  async find(code: string): Promise<MeetingMaterials> {
    return { ...NO_MATERIALS, ...(await this.store.read())[code] };
  }
  save(code: string, changes: Partial<MeetingMaterials>) {
    return this.store.update((all) => {
      all[code] = { ...NO_MATERIALS, ...all[code], ...changes };
    });
  }
  delete(code: string) {
    return this.store.update((all) => {
      delete all[code];
    });
  }
}

export class DiskFileStorage implements FileStorage {
  private readonly directory: string;
  private readonly index: JsonStore<Record<string, UploadedFile>>;

  constructor(directory: string) {
    this.directory = path.join(directory, "uploads");
    this.index = new JsonStore(path.join(this.directory, "index.json"), {});
  }

  async save({ name, type, bytes }: { name: string; type: string; bytes: Uint8Array }) {
    const file: UploadedFile = {
      id: randomUUID(),
      name: name.slice(0, 200) || "file",
      size: bytes.byteLength,
      type: type || "application/octet-stream",
    };
    await mkdir(this.directory, { recursive: true });
    // Nama di disk memakai id buatan server, bukan nama dari pengirim.
    await writeFile(path.join(this.directory, file.id), bytes);
    await this.index.update((all) => {
      all[file.id] = file;
    });
    return file;
  }

  async describe(id: string) {
    const all = await this.index.read();
    return Object.hasOwn(all, id) ? all[id] : null;
  }

  async read(id: string) {
    const file = await this.describe(id);
    if (!file) return null;
    return { file, bytes: await readFile(path.join(this.directory, file.id)) };
  }
}
