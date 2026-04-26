import express from "express";
import { startProxy, stopProxy, getAllStatuses, stopAllProxies } from "./proxy.js";
import type { ProxyConfig } from "./types.js";
import {
  flushToolStats,
  getToolStats,
  initializeToolStats,
  resetToolStats,
} from "./tool-stats.js";

const PORT = parseInt(process.argv[2] || "3456", 10);

async function main(): Promise<void> {
  await initializeToolStats(process.env.MCP_PROXY_MANAGER_TOOL_STATS_PATH);

  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/api/status", (_req, res) => {
    const statuses = getAllStatuses();
    res.json({
      running: statuses.some((status) => status.running),
      servers: statuses,
    });
  });

  app.get("/api/tool-stats", (_req, res) => {
    res.json(getToolStats());
  });

  app.post("/api/tool-stats/reset", async (_req, res) => {
    try {
      await resetToolStats();
      res.json({ success: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/start", async (req, res) => {
    try {
      const config: ProxyConfig = req.body;
      const status = await startProxy(config);
      res.json(status);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/stop", async (req, res) => {
    try {
      const { id } = req.body;
      await stopProxy(id);
      res.json({ success: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: message });
    }
  });

  const server = app.listen(PORT, "127.0.0.1", () => {
    console.log(`Sidecar ready on port ${PORT}`);
  });

  app.post("/shutdown", async (_req, res) => {
    res.json({ success: true });
    console.log("[sidecar] Shutdown requested, stopping all proxies...");
    await flushToolStats();
    await stopAllProxies();
    server.close(() => {
      console.log("[sidecar] Server closed, exiting");
      process.exit(0);
    });
  });
}

void main().catch((error) => {
  console.error("[sidecar] Failed to start:", error);
  process.exit(1);
});
