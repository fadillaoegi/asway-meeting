import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BackgroundRepository, LocalFiles, StoredBackground } from "../application/ports";
import { JsonStore } from "./json-store";

export class JsonBackgroundRepository implements BackgroundRepository {
  private readonly store: JsonStore<Record<string, StoredBackground>>;

  constructor(directory: string) {
    this.store = new JsonStore(path.join(directory, "backgrounds.json"), {});
  }

  async find(id: string) {
    const all = await this.store.read();
    return Object.hasOwn(all, id) ? all[id] : null;
  }
  async list() {
    return Object.values(await this.store.read());
  }
  add(background: StoredBackground) {
    return this.store.update((all) => {
      all[background.id] = background;
    });
  }
  update(id: string, changes: Partial<Omit<StoredBackground, "id">>) {
    return this.store.update((all) => {
      if (Object.hasOwn(all, id)) Object.assign(all[id], changes);
    });
  }
  remove(id: string) {
    return this.store.update((all) => {
      delete all[id];
    });
  }
}

/** Id selalu buatan server, jadi aman dipakai sebagai nama file. */
export class DiskBackgrounds implements LocalFiles {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = path.join(directory, "backgrounds");
  }

  private file(id: string) {
    return path.join(this.directory, id);
  }

  async write(id: string, bytes: Uint8Array) {
    await mkdir(this.directory, { recursive: true });
    const partial = `${this.file(id)}.part`;
    await writeFile(partial, bytes);
    await rename(partial, this.file(id));
  }
  async read(id: string) {
    try {
      return await readFile(this.file(id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  remove(id: string) {
    return rm(this.file(id), { force: true });
  }
}
