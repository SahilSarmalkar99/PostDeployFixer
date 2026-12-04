import IORedis from "ioredis";
import { Queue } from "bullmq";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";

export const connection = new IORedis(redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy(times) {
    const delay = Math.min(times * 500, 10000);
    console.warn(`[redis] reconnect attempt ${times} in ${delay}ms`);
    return delay;
  },
});

connection.on("connect", () => console.log("[redis] TCP connection established"));
connection.on("ready", () => console.log("[redis] connection ready"));
connection.on("error", (error) => console.error("[redis] connection error:", error.message));
connection.on("close", () => console.warn("[redis] connection closed"));

export const runQueue = new Queue("flow-runs", {
  connection,
  defaultJobOptions: {
    attempts: 1,
    
    removeOnComplete: { age: 86400, count: 1000 },
    removeOnFail: { age: 604800, count: 5000 },
  },
});

runQueue.on("error", (error) => console.error("[queue] error:", error.message));
