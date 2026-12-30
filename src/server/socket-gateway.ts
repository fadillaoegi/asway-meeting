import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { ParticipantChannel } from "../application/ports";
import { clientMessageSchema, type ServerMessage } from "../contracts";
import { isDomainError } from "../domain/shared/domain-error";
import type { Container } from "./container";
import { sessionToken } from "./session-cookie";

const HEARTBEAT_MS = 10_000;
const MAX_MESSAGE_BYTES = 256 * 1024;

/** Menghubungkan soket peserta ke use case, dan sebaliknya. */
export class SocketGateway implements ParticipantChannel {
  private readonly server = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MESSAGE_BYTES,
  });
  private readonly sockets = new Map<string, WebSocket>();

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer, container: Container) {
    this.server.handleUpgrade(request, socket, head, (ws) =>
      this.accept(ws, container, sessionToken(request.headers.cookie)),
    );
  }

  send(participantId: string, message: ServerMessage) {
    const ws = this.sockets.get(participantId);
    if (ws) this.write(ws, message);
  }

  close(participantId: string) {
    const ws = this.sockets.get(participantId);
    this.sockets.delete(participantId);
    ws?.close(1000);
  }

  private write(ws: WebSocket, message: ServerMessage) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }

  private accept(ws: WebSocket, container: Container, login: string | undefined) {
    let identity: { code: string; participantId: string } | null = null;
    let joining = false;
    let alive = true;

    ws.on("pong", () => {
      alive = true;
    });
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, HEARTBEAT_MS);

    const accept = (code: string, participantId: string) => {
      identity = { code, participantId };
      const previous = this.sockets.get(participantId);
      this.sockets.set(participantId, ws);
      if (previous) {
        this.write(previous, { type: "closed", reason: "superseded" });
        previous.close(1000);
      }
    };

    const handle = async (raw: string) => {
      const parsed = clientMessageSchema.safeParse(parseJson(raw));
      if (!parsed.success) {
        const id = (parseJson(raw) as { id?: unknown } | null)?.id;
        if (typeof id === "number") {
          this.write(ws, { type: "ack", id, ok: false, code: "invalid", message: "Data tidak valid." });
        }
        return;
      }
      const message = parsed.data;
      try {
        if (message.type === "join") {
          if (identity || joining) return;
          joining = true;
          const { payload } = message;
          await container.accounts
            .current(login)
            .then((account) =>
              container.attendance.join(payload, account?.id ?? null, (id) => accept(payload.code, id)),
            )
            .finally(() => {
              joining = false;
            });
        } else if (message.type === "observe") {
          if (identity || joining) return;
          container.broadcasts.observe(message.token, (code) => accept(code, message.token));
        } else if (identity) {
          await container.commands.execute(identity.code, identity.participantId, message.command);
        }
        this.write(ws, { type: "ack", id: message.id, ok: true });
      } catch (error) {
        const known = isDomainError(error);
        if (!known) console.error("[asway] Perintah gagal:", error);
        this.write(ws, {
          type: "ack",
          id: message.id,
          ok: false,
          code: known ? error.code : "internal",
          message: known ? error.message : "Terjadi kesalahan di server.",
        });
      }
    };

    ws.on("message", (data) => void handle(data.toString()));
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearInterval(heartbeat);
      if (!identity || this.sockets.get(identity.participantId) !== ws) return;
      this.sockets.delete(identity.participantId);
      container.attendance
        .disconnected(identity.code, identity.participantId)
        .catch((error) => console.error("[asway] Gagal memproses koneksi putus:", error));
    });
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
