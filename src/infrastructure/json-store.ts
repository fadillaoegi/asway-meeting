import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/** Satu file JSON; penulisan berurutan dan atomik (tulis ke file sementara, lalu ganti). */
export class JsonStore<T> {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly empty: T,
  ) {}

  async read(): Promise<T> {
    try {
      return JSON.parse(await readFile(this.file, "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return structuredClone(this.empty);
      throw error;
    }
  }

  update(change: (data: T) => void): Promise<void> {
    const task = this.queue.then(async () => {
      const data = await this.read();
      change(data);
      await mkdir(path.dirname(this.file), { recursive: true });
      const temporary = `${this.file}.tmp`;
      await writeFile(temporary, JSON.stringify(data, null, 2));
      await rename(temporary, this.file);
    });
    this.queue = task.catch(() => undefined);
    return task;
  }
}
