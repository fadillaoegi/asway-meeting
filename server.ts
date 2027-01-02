import { createServer } from "node:http";
import next from "next";
import { SOCKET_PATH } from "./src/contracts";
import { loadConfig } from "./src/server/config";
import { createContainer, registerContainer } from "./src/server/container";
import { SocketGateway } from "./src/server/socket-gateway";

const config = loadConfig();
const gateway = new SocketGateway();
const container = createContainer(config, gateway);
registerContainer(container);

const server = createServer();
const app = next({ dev: config.dev, port: config.port, httpServer: server });
const handle = app.getRequestHandler();

async function start() {
  try {
    await container.prepare();
  } catch (error) {
    console.error("[asway] Database Postgres belum siap. Jalankan `pnpm run dev:db` atau periksa DATABASE_URL.", error);
    process.exit(1);
  }
  await app.prepare();
  const handleNextUpgrade = app.getUpgradeHandler();
  server.on("request", (request, response) => void handle(request, response));
  server.on("upgrade", (request, socket, head) => {
    if (request.url === SOCKET_PATH) gateway.handleUpgrade(request, socket, head, container);
    else void handleNextUpgrade(request, socket, head);
  });
  void container.broadcasts
    .recover()
    .catch((error) => console.error("[asway] Rekaman lama gagal diperiksa:", error));
  void container.backgrounds.sync();
  server.listen(config.port, config.bindAddress, () => {
    console.log(`> Asway Meeting siap di http://localhost:${config.port}`);
  });
}

void start();
