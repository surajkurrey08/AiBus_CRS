import { runOperationalJobs } from "./jobs/operational.jobs.js";
import { publishOutbox } from "./jobs/booking.jobs.js";
import { runLeasedJob } from "./services/job-runner.service.js";
import { createAdapter } from "@socket.io/redis-adapter";
import mongoose from "mongoose";
import dns from "node:dns";
import http from "node:http";
import { createClient } from "redis";
import { createApp } from "./app.js";
import { isProductionLike, readConfig } from "./config/env.js";
import { attachRealtime } from "./realtime/socket.js";
import { logger } from "./utils/core.js";
const config = readConfig();
if (
  config.NODE_ENV === "development" &&
  config.MONGODB_URI.startsWith("mongodb+srv://") &&
  dns.getServers().every((ip) => ip === "127.0.0.1" || ip === "::1")
) {
  // Windows local Node c-ares often defaults to loopback and rejects SRV queries.
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}
mongoose.set("sanitizeFilter", false);
await mongoose.connect(config.MONGODB_URI, {
  autoIndex: !isProductionLike(config.NODE_ENV),
  serverSelectionTimeoutMS: 10000,
});
const redis = createClient({ url: config.REDIS_URL });
redis.on("error", () => logger.error("Redis unavailable"));
await redis.connect();
const subscriber = redis.duplicate();
subscriber.on("error", () => logger.error("Redis subscriber unavailable"));
await subscriber.connect();
const limiter = {
  async check(key: string, limit: number, seconds: number) {
    const value = await redis.eval(
      "local n=redis.call('INCR',KEYS[1]);if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end;return n",
      {
        keys: [`${config.REDIS_PREFIX}:limit:${key}`],
        arguments: [String(seconds)],
      },
    );
    return Number(value) <= limit;
  },
};
const app = createApp(config, limiter, async () => {
  try {
    return (
      mongoose.connection.readyState === 1 && (await redis.ping()) === "PONG"
    );
  } catch {
    return false;
  }
});
const server = http.createServer(app);
const io = attachRealtime(
  server,
  config,
  createAdapter(redis, subscriber, {
    key:
      config.NODE_ENV === "staging"
        ? `${config.REDIS_PREFIX}:socket.io`
        : "socket.io",
  }),
);
server.listen(config.PORT, "0.0.0.0", () =>
  logger.info({ port: config.PORT }, "Aibus operator API listening"),
);
let busy = false;
const timer = setInterval(async () => {
  if (busy) return;
  busy = true;
  try {
    await runOperationalJobs(config);
  } catch {
    logger.error("Background reconciliation failed");
  } finally {
    busy = false;
  }
}, 10000);
timer.unref();
const realtimeTimer = setInterval(() => {
  void runLeasedJob("inventory-outbox", async (signal) => {
    signal.throwIfAborted();
    return publishOutbox(io);
  }, { intervalMs: 1000 }).catch(() => logger.error("Inventory event dispatch failed"));
}, 1000);
realtimeTimer.unref();
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(timer);
  clearInterval(realtimeTimer);
  const deadline = setTimeout(() => process.exit(1), 15000);
  deadline.unref();
  io.close();
  server.close();
  await Promise.allSettled([
    redis.quit(),
    subscriber.quit(),
    mongoose.disconnect(),
  ]);
  clearTimeout(deadline);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
