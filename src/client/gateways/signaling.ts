import { SOCKET_PATH } from "@/contracts";
import type { ClientMessage, JoinPayload, ServerMessage, SessionCommand } from "@/contracts";
import { t, translate } from "@/client/i18n";
import { ApiError } from "./meetings-api";

type Pending = { resolve: () => void; reject: (error: Error) => void };
type Outgoing = ClientMessage extends infer M ? (M extends { id: number } ? Omit<M, "id"> : never) : never;

const RETRY_DELAYS_MS = [500, 1000, 2000, 3000, 5000];
const MAX_RETRIES = 20;

export interface SignalingHandlers {
  onMessage(message: Exclude<ServerMessage, { type: "ack" }>): void;
  onReconnecting(active: boolean): void;
  /** Tidak bisa disambung ulang. */
  onLost(message: string): void;
}

/** Koneksi WebSocket ke server rapat, dengan sambung ulang otomatis. */
export class Signaling {
  private socket: WebSocket | null = null;
  /** Pesan pertama di setiap koneksi, termasuk saat menyambung ulang. */
  private greeting: Outgoing | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private closed = false;

  constructor(private readonly handlers: SignalingHandlers) {}

  async join(payload: JoinPayload): Promise<void> {
    this.greeting = { type: "join", payload };
    await this.open();
  }

  /** Menerima keadaan rapat tanpa menjadi peserta; hanya untuk halaman perekam. */
  async observe(token: string): Promise<void> {
    this.greeting = { type: "observe", token };
    await this.open();
  }

  command(command: SessionCommand): Promise<void> {
    return this.request({ type: "command", command });
  }

  /** Meminta kredensial media baru dengan menyambung ulang. */
  restart() {
    this.socket?.close();
  }

  close() {
    this.closed = true;
    this.socket?.close();
  }

  private open(): Promise<void> {
    const { protocol, host } = window.location;
    const socket = new WebSocket(`${protocol === "https:" ? "wss" : "ws"}://${host}${SOCKET_PATH}`);
    this.socket = socket;
    let accepted = false;

    return new Promise((resolve, reject) => {
      socket.onopen = () => {
        this.request(this.greeting!).then(() => {
          accepted = true;
          resolve();
        }, (error: Error) => {
          reject(error);
          socket.close();
        });
      };
      socket.onmessage = (event) => this.receive(JSON.parse(event.data as string) as ServerMessage);
      socket.onclose = () => {
        const error = new ApiError("network", t("Koneksi ke server terputus."));
        for (const { reject: fail } of this.pending.values()) fail(error);
        this.pending.clear();
        reject(error);
        if (accepted && !this.closed) void this.reconnect();
      };
    });
  }

  private async reconnect() {
    this.handlers.onReconnecting(true);
    for (let attempt = 0; attempt < MAX_RETRIES && !this.closed; attempt++) {
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (this.closed) return;
      try {
        await this.open();
        this.handlers.onReconnecting(false);
        return;
      } catch (error) {
        if (error instanceof ApiError && error.code !== "network") {
          this.handlers.onLost(error.message);
          return;
        }
      }
    }
    if (!this.closed) this.handlers.onLost(t("Koneksi terputus dan tidak bisa disambung kembali."));
  }

  private request(message: Outgoing): Promise<void> {
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN) {
      return Promise.reject(new ApiError("network", t("Sedang menyambung ulang. Coba sebentar lagi.")));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ ...message, id }));
    });
  }

  private receive(message: ServerMessage) {
    if (message.type !== "ack") {
      // Setelah ditutup server, jangan mencoba menyambung lagi.
      if (message.type === "closed") this.closed = true;
      this.handlers.onMessage(message);
      return;
    }
    const pending = this.pending.get(message.id);
    this.pending.delete(message.id);
    if (message.ok) pending?.resolve();
    else pending?.reject(new ApiError(message.code, translate(message.message)));
  }
}
