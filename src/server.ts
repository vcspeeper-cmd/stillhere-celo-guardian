import "dotenv/config";
import type { AddressInfo } from "node:net";
import express from "express";
import { createApp } from "./app.js";
import { configFrom } from "./config.js";
import { Store } from "./db.js";
import { PlanEvents } from "./events.js";
import { Orchestrator } from "./orchestrator.js";
import { startScheduler } from "./scheduler.js";

export function startServer(env: NodeJS.ProcessEnv = process.env) {
  const config = configFrom(env);
  const store = new Store(config.e.DATABASE_PATH, config.mode);
  const events = new PlanEvents();
  let boundPort = config.e.PORT;
  const baseUrl = () => {
    const publicBase = config.e.PUBLIC_BASE_URL;
    if (publicBase) return publicBase.replace(/\/$/, "");
    const host =
      config.e.HOST === "0.0.0.0" || config.e.HOST === "::"
        ? "127.0.0.1"
        : config.e.HOST;
    return `http://${host}:${boundPort}`;
  };
  const orchestrator = new Orchestrator(config, store, events, {
    endpointUrl: (path) => `${baseUrl()}${path}`,
  });
  const inner = createApp({ config, store, events, orchestrator, baseUrl });
  // Mount under the public path prefix so Self signatures (canonical pathname) verify behind a reverse proxy.
  const app = config.basePath ? express().use(config.basePath, inner) : inner;

  return new Promise<{
    close: () => Promise<void>;
    port: number;
    baseUrl: string;
    store: Store;
  }>((resolve, reject) => {
    const server = app.listen(config.e.PORT, config.e.HOST, () => {
      const addr = server.address() as AddressInfo;
      boundPort = addr.port;
      const stopScheduler = startScheduler(
        store,
        async ({ plan, run }) => {
          orchestrator.launch(plan, run);
        },
        (error) => {
          console.error("[stillhere] scheduler error:", error);
        },
        (id) => events.publish(id),
        1000
      );
      resolve({
        port: boundPort,
        baseUrl: baseUrl(),
        store,
        close: async () => {
          await stopScheduler();
          events.close();
          await orchestrator.drain();
          await new Promise<void>((done) => server.close(() => done()));
          store.close();
        },
      });
    });
    server.on("error", reject);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer()
    .then(({ baseUrl, port, close }) => {
      console.log(`[stillhere] listening on ${baseUrl} (port ${port})`);
      const shutdown = async () => {
        await close();
        process.exit(0);
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((error) => {
      console.error("[stillhere] failed to start:", error);
      process.exit(1);
    });
}
