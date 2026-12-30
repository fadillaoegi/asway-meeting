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

app.prepare().then(() => {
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
  server.listen(config.port, () => {
    console.log(`> Asway Meeting siap di http://localhost:${config.port}`);
  });
});
