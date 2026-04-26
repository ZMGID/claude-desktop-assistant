import fs from "fs/promises";
import os from "os";
import path from "path";
import type {
  ToolStatsCounts,
  ToolStatsResponse,
  ToolStatsServerEntry,
  ToolStatsSummary,
  ToolStatsToolEntry,
} from "./types.js";

type ToolCallOutcome = "success" | "error" | "blocked";

interface StoredToolStatsEntry extends ToolStatsCounts {
  lastCalledAt: string | null;
}

interface StoredToolStatsFile {
  version: 1;
  servers: Record<string, Record<string, StoredToolStatsEntry>>;
}

const PERSIST_DELAY_MS = 250;

let statsPath = resolveDefaultStatsPath();
let store: StoredToolStatsFile = createEmptyStore();
let persistTimer: NodeJS.Timeout | null = null;
let persistRequested = false;
let persistInFlight: Promise<void> | null = null;

export async function initializeToolStats(customPath?: string): Promise<void> {
  statsPath = customPath?.trim() || resolveDefaultStatsPath();

  try {
    const raw = await fs.readFile(statsPath, "utf8");
    store = normalizeStore(JSON.parse(raw));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn("[tool-stats] Failed to load stats file:", error);
    }
    store = createEmptyStore();
  }
}

export function recordToolCallStart(serverId: string, toolName: string): void {
  const entry = getOrCreateEntry(serverId, toolName);
  entry.totalCalls += 1;
  entry.lastCalledAt = new Date().toISOString();
  schedulePersist();
}

export function recordToolCallOutcome(
  serverId: string,
  toolName: string,
  outcome: ToolCallOutcome
): void {
  const entry = getOrCreateEntry(serverId, toolName);
  if (outcome === "success") {
    entry.successCalls += 1;
  } else if (outcome === "error") {
    entry.errorCalls += 1;
  } else {
    entry.blockedCalls += 1;
  }
  schedulePersist();
}

export function getToolStats(): ToolStatsResponse {
  const servers: ToolStatsServerEntry[] = Object.entries(store.servers).map(
    ([serverId, toolsByName]) => {
      const tools: ToolStatsToolEntry[] = Object.entries(toolsByName).map(
        ([name, entry]) => ({
          name,
          totalCalls: entry.totalCalls,
          successCalls: entry.successCalls,
          errorCalls: entry.errorCalls,
          blockedCalls: entry.blockedCalls,
          lastCalledAt: entry.lastCalledAt,
        })
      );

      const counts = summarizeCounts(tools);

      return {
        serverId,
        totalCalls: counts.totalCalls,
        successCalls: counts.successCalls,
        errorCalls: counts.errorCalls,
        blockedCalls: counts.blockedCalls,
        lastCalledAt: getLatestTimestamp(tools.map((tool) => tool.lastCalledAt)),
        tools,
      };
    }
  );

  const summaryCounts = summarizeCounts(servers);
  const summary: ToolStatsSummary = {
    totalCalls: summaryCounts.totalCalls,
    successCalls: summaryCounts.successCalls,
    errorCalls: summaryCounts.errorCalls,
    blockedCalls: summaryCounts.blockedCalls,
    serverCount: servers.length,
    toolCount: servers.reduce((count, server) => count + server.tools.length, 0),
    updatedAt: getLatestTimestamp(servers.map((server) => server.lastCalledAt)),
  };

  return {
    summary,
    servers,
  };
}

export async function resetToolStats(): Promise<void> {
  store = createEmptyStore();
  await persistStore();
}

export async function flushToolStats(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }

  if (!persistRequested && !persistInFlight) {
    return;
  }

  await persistStore();
}

function createEmptyStore(): StoredToolStatsFile {
  return {
    version: 1,
    servers: {},
  };
}

function resolveDefaultStatsPath(): string {
  const home = os.homedir();
  const baseDir =
    process.platform === "darwin"
      ? path.join(home, "Library", "Application Support")
      : process.platform === "win32"
        ? path.join(home, "AppData", "Roaming")
        : path.join(home, ".config");

  return path.join(baseDir, "mcp-proxy-manager", "tool-stats.json");
}

function createEmptyEntry(): StoredToolStatsEntry {
  return {
    totalCalls: 0,
    successCalls: 0,
    errorCalls: 0,
    blockedCalls: 0,
    lastCalledAt: null,
  };
}

function getOrCreateEntry(serverId: string, toolName: string): StoredToolStatsEntry {
  if (!store.servers[serverId]) {
    store.servers[serverId] = {};
  }

  if (!store.servers[serverId][toolName]) {
    store.servers[serverId][toolName] = createEmptyEntry();
  }

  return store.servers[serverId][toolName];
}

function schedulePersist(): void {
  persistRequested = true;
  if (persistTimer) {
    return;
  }

  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistStore();
  }, PERSIST_DELAY_MS);
}

async function persistStore(): Promise<void> {
  if (persistInFlight) {
    persistRequested = true;
    await persistInFlight;
    return;
  }

  persistInFlight = (async () => {
    do {
      persistRequested = false;

      const parentDir = path.dirname(statsPath);
      const tempPath = `${statsPath}.tmp`;
      const snapshot = JSON.stringify(store, null, 2);

      await fs.mkdir(parentDir, { recursive: true });
      await fs.writeFile(tempPath, snapshot, "utf8");
      await fs.rename(tempPath, statsPath);
    } while (persistRequested);
  })().catch((error) => {
    console.warn("[tool-stats] Failed to persist stats:", error);
  }).finally(() => {
    persistInFlight = null;
  });

  await persistInFlight;
}

function normalizeStore(value: unknown): StoredToolStatsFile {
  const normalized = createEmptyStore();
  if (!value || typeof value !== "object") {
    return normalized;
  }

  const rawServers = (value as { servers?: unknown }).servers;
  if (!rawServers || typeof rawServers !== "object") {
    return normalized;
  }

  for (const [serverId, rawTools] of Object.entries(
    rawServers as Record<string, unknown>
  )) {
    if (!rawTools || typeof rawTools !== "object") {
      continue;
    }

    const tools: Record<string, StoredToolStatsEntry> = {};
    for (const [toolName, rawEntry] of Object.entries(
      rawTools as Record<string, unknown>
    )) {
      tools[toolName] = normalizeEntry(rawEntry);
    }

    normalized.servers[serverId] = tools;
  }

  return normalized;
}

function normalizeEntry(value: unknown): StoredToolStatsEntry {
  const raw = value && typeof value === "object"
    ? (value as Partial<StoredToolStatsEntry>)
    : {};

  return {
    totalCalls: toNonNegativeInteger(raw.totalCalls),
    successCalls: toNonNegativeInteger(raw.successCalls),
    errorCalls: toNonNegativeInteger(raw.errorCalls),
    blockedCalls: toNonNegativeInteger(raw.blockedCalls),
    lastCalledAt:
      typeof raw.lastCalledAt === "string" && raw.lastCalledAt.length > 0
        ? raw.lastCalledAt
        : null,
  };
}

function toNonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function summarizeCounts<T extends ToolStatsCounts>(entries: T[]): ToolStatsCounts {
  return entries.reduce(
    (summary, entry) => ({
      totalCalls: summary.totalCalls + entry.totalCalls,
      successCalls: summary.successCalls + entry.successCalls,
      errorCalls: summary.errorCalls + entry.errorCalls,
      blockedCalls: summary.blockedCalls + entry.blockedCalls,
    }),
    {
      totalCalls: 0,
      successCalls: 0,
      errorCalls: 0,
      blockedCalls: 0,
    }
  );
}

function getLatestTimestamp(values: Array<string | null>): string | null {
  return values.reduce<string | null>((latest, value) => {
    if (!value) {
      return latest;
    }
    if (!latest || value > latest) {
      return value;
    }
    return latest;
  }, null);
}
