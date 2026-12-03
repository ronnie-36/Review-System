#!/usr/bin/env node
import http from "http";
import app from "../app.js";
import config from "../config/env.js";
import { closePool } from "../config/db.js";

const server = http.createServer(app);

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${config.PORT} is already in use`);
    process.exit(1);
  }
  throw error;
});

server.listen(config.PORT, () => {
  console.log(`API listening on port ${config.PORT} (${config.NODE_ENV})`);
});

// Cloud Run sends SIGTERM before stopping an instance: finish in-flight requests, then exit.
function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(async () => {
    await closePool().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
