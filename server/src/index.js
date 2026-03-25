import http from "node:http";
import { createHttpApp } from "./http.js";
import { config } from "./config.js";
import { createRealtimeServer } from "./realtime.js";
import { createStorage } from "./storage.js";

const storage = await createStorage(config);
const app = await createHttpApp(config, storage);
const server = http.createServer(app);
createRealtimeServer(server, config, storage);

server.listen(config.port, () => {
  console.log(
    `Co Tuong backend listening on port ${config.port} | pg=${storage.mode.postgres} redis=${storage.mode.redis}`
  );
});
