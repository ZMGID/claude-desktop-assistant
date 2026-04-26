import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { assertPortAvailable, createHttpsServer } from "./https-server.js";
import {
  recordToolCallOutcome,
  recordToolCallStart,
} from "./tool-stats.js";
import type { ProxyConfig, ServerStatus, ToolInfo } from "./types.js";
import https from "https";

type DesiredState = "running" | "stopped";
type ConnectionState = "connected" | "reconnecting" | "failed" | "stopped";
type UpstreamTransport = SSEClientTransport | StdioClientTransport;

const HEALTH_CHECK_INTERVAL_MS = 15_000;
const HEALTH_CHECK_TIMEOUT_MS = 5_000;
const HEALTH_CHECK_FAILURE_THRESHOLD = 2;
const RECONNECT_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 15_000] as const;
const MAX_RECONNECT_ATTEMPTS = RECONNECT_DELAYS_MS.length;

interface ActiveProxy {
  config: ProxyConfig;
  upstreamClient: Client | null;
  downstreamServer: Server | null;
  httpsServer: https.Server | null;
  tools: ToolInfo[];
  url: string;
  desiredState: DesiredState;
  connectionState: ConnectionState;
  running: boolean;
  lastError?: string;
  reconnectAttempt: number;
  maxReconnectAttempts: number;
  lastHealthCheckAt: string | null;
  nextRetryAt: string | null;
  healthCheckFailures: number;
  healthCheckTimer: NodeJS.Timeout | null;
  reconnectTimer: NodeJS.Timeout | null;
  reconnectPromise: Promise<void> | null;
  healthCheckPromise: Promise<void> | null;
  connectionTokenCounter: number;
  activeConnectionToken: number;
}

const activeProxies = new Map<string, ActiveProxy>();

export async function startProxy(config: ProxyConfig): Promise<ServerStatus> {
  await stopProxy(config.id);
  await assertPortAvailable(config.port);

  const proxy: ActiveProxy = {
    config,
    upstreamClient: null,
    downstreamServer: null,
    httpsServer: null,
    tools: [],
    url: `https://127.0.0.1:${config.port}/sse`,
    desiredState: "running",
    connectionState: "reconnecting",
    running: false,
    lastError: undefined,
    reconnectAttempt: 0,
    maxReconnectAttempts: MAX_RECONNECT_ATTEMPTS,
    lastHealthCheckAt: null,
    nextRetryAt: null,
    healthCheckFailures: 0,
    healthCheckTimer: null,
    reconnectTimer: null,
    reconnectPromise: null,
    healthCheckPromise: null,
    connectionTokenCounter: 0,
    activeConnectionToken: 0,
  };

  try {
    proxy.downstreamServer = createDownstreamServer(proxy);
    const { server: httpsServer, url } = await createHttpsServer(
      config.certPath,
      config.keyPath,
      config.port,
      proxy.downstreamServer
    );
    proxy.httpsServer = httpsServer;
    proxy.url = url;

    activeProxies.set(config.id, proxy);

    try {
      const connection = await createUpstreamConnection(proxy);
      applyUpstreamConnection(proxy, connection);
      markConnected(proxy);
      scheduleHealthCheck(proxy);
    } catch (error) {
      const message = toErrorMessage(error);
      proxy.lastError = message;
      await scheduleReconnect(proxy, message);
    }

    return toServerStatus(proxy);
  } catch (error) {
    const message = toErrorMessage(error);
    proxy.lastError = message;
    proxy.connectionState = "failed";
    proxy.running = false;
    activeProxies.delete(config.id);
    await closeHttpsServer(proxy.httpsServer);
    await proxy.downstreamServer?.close().catch(() => {});
    await closeCurrentUpstream(proxy);
    throw error;
  }
}

export async function stopProxy(id: string): Promise<void> {
  const proxy = activeProxies.get(id);
  if (!proxy) return;

  proxy.desiredState = "stopped";
  proxy.connectionState = "stopped";
  proxy.running = false;
  proxy.nextRetryAt = null;

  clearHealthCheckTimer(proxy);
  clearReconnectTimer(proxy);
  invalidateConnectionToken(proxy);

  const reconnectPromise = proxy.reconnectPromise;

  await closeCurrentUpstream(proxy);
  await reconnectPromise?.catch(() => {});

  await closeHttpsServer(proxy.httpsServer);
  await proxy.downstreamServer?.close().catch(() => {});

  activeProxies.delete(id);
}

export function getProxyStatus(id: string): ServerStatus | null {
  const proxy = activeProxies.get(id);
  if (!proxy) return null;

  return toServerStatus(proxy);
}

export function getAllStatuses(): ServerStatus[] {
  return Array.from(activeProxies.values()).map(toServerStatus);
}

export async function stopAllProxies(): Promise<void> {
  const ids = Array.from(activeProxies.keys());
  for (const id of ids) {
    await stopProxy(id);
  }
}

async function createUpstreamConnection(proxy: ActiveProxy): Promise<{
  client: Client;
  tools: ToolInfo[];
}> {
  const token = invalidateConnectionToken(proxy);
  const client = new Client(
    { name: `proxy-${proxy.config.id}`, version: "1.0.0" },
    { capabilities: {} }
  );
  const transport = createUpstreamTransport(proxy, token);

  try {
    await client.connect(transport);
    const toolsResult = await client.listTools();
    return {
      client,
      tools: toolsResult.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    };
  } catch (error) {
    invalidateConnectionToken(proxy);
    await client.close().catch(() => {});
    throw error;
  }
}

function createUpstreamTransport(
  proxy: ActiveProxy,
  token: number
): UpstreamTransport {
  const transport: UpstreamTransport =
    proxy.config.transport.type === "stdio"
      ? new StdioClientTransport({
          command: proxy.config.transport.command,
          args: proxy.config.transport.args,
          env: proxy.config.transport.env,
        })
      : new SSEClientTransport(new URL(proxy.config.transport.url), {
          requestInit: {
            headers: proxy.config.transport.headers,
          },
        });

  transport.onclose = () => {
    void handleTransportClose(proxy, token);
  };
  transport.onerror = (error) => {
    void handleTransportError(proxy, token, error);
  };

  return transport;
}

function createDownstreamServer(proxy: ActiveProxy): Server {
  const server = new Server(
    { name: proxy.config.name, version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: getAllowedTools(proxy.config, proxy.tools).map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    recordToolCallStart(proxy.config.id, name);

    if (!isToolAllowed(proxy.config, proxy.tools, name)) {
      recordToolCallOutcome(proxy.config.id, name, "blocked");
      return {
        content: [
          {
            type: "text",
            text: `Tool '${name}' is blocked by policy.`,
          },
        ],
        isError: true,
      };
    }

    if (proxy.connectionState !== "connected" || !proxy.upstreamClient) {
      recordToolCallOutcome(proxy.config.id, name, "error");
      return unavailableToolResponse(proxy, name);
    }

    try {
      const result = await proxy.upstreamClient.callTool({
        name,
        arguments: args,
      });

      recordToolCallOutcome(
        proxy.config.id,
        name,
        result.isError === true ? "error" : "success"
      );

      return result;
    } catch (error) {
      recordToolCallOutcome(proxy.config.id, name, "error");
      const message = toErrorMessage(error);
      proxy.lastError = message;
      void scheduleReconnect(proxy, `Tool call failed: ${message}`);
      return unavailableToolResponse(proxy, name, message);
    }
  });

  return server;
}

async function handleTransportClose(
  proxy: ActiveProxy,
  token: number
): Promise<void> {
  if (!shouldHandleTransportEvent(proxy, token)) {
    return;
  }

  proxy.lastError = "Upstream connection closed";
  await scheduleReconnect(proxy, proxy.lastError);
}

async function handleTransportError(
  proxy: ActiveProxy,
  token: number,
  error: unknown
): Promise<void> {
  if (!shouldHandleTransportEvent(proxy, token)) {
    return;
  }

  proxy.lastError = toErrorMessage(error);
  if (proxy.connectionState !== "connected") {
    return;
  }

  await runHealthCheck(proxy, true);
}

function shouldHandleTransportEvent(proxy: ActiveProxy, token: number): boolean {
  return (
    proxy.desiredState === "running" &&
    token === proxy.activeConnectionToken &&
    proxy.connectionState !== "stopped"
  );
}

async function runHealthCheck(
  proxy: ActiveProxy,
  immediate: boolean = false
): Promise<void> {
  if (
    proxy.desiredState !== "running" ||
    proxy.connectionState !== "connected" ||
    !proxy.upstreamClient
  ) {
    return;
  }

  if (proxy.healthCheckPromise) {
    return proxy.healthCheckPromise;
  }

  proxy.healthCheckPromise = (async () => {
    const checkedAt = new Date().toISOString();
    proxy.lastHealthCheckAt = checkedAt;
    const client = proxy.upstreamClient;
    if (!client) {
      return;
    }

    try {
      await client.ping({
        timeout: HEALTH_CHECK_TIMEOUT_MS,
        maxTotalTimeout: HEALTH_CHECK_TIMEOUT_MS,
      });

      proxy.healthCheckFailures = 0;
      if (proxy.connectionState === "connected") {
        scheduleHealthCheck(proxy);
      }
    } catch (error) {
      proxy.lastError = toErrorMessage(error);
      proxy.healthCheckFailures += 1;

      if (proxy.healthCheckFailures >= HEALTH_CHECK_FAILURE_THRESHOLD) {
        await scheduleReconnect(proxy, `Health check failed: ${proxy.lastError}`);
        return;
      }

      if (proxy.connectionState === "connected") {
        scheduleHealthCheck(proxy, immediate ? 1_000 : HEALTH_CHECK_INTERVAL_MS);
      }
    }
  })().finally(() => {
    proxy.healthCheckPromise = null;
  });

  return proxy.healthCheckPromise;
}

function scheduleHealthCheck(
  proxy: ActiveProxy,
  delayMs: number = HEALTH_CHECK_INTERVAL_MS
): void {
  if (proxy.desiredState !== "running" || proxy.connectionState !== "connected") {
    return;
  }

  clearHealthCheckTimer(proxy);
  proxy.healthCheckTimer = setTimeout(() => {
    proxy.healthCheckTimer = null;
    void runHealthCheck(proxy);
  }, delayMs);
  proxy.healthCheckTimer.unref?.();
}

async function scheduleReconnect(
  proxy: ActiveProxy,
  reason: string
): Promise<void> {
  if (proxy.desiredState !== "running") {
    return;
  }

  if (proxy.connectionState === "failed") {
    return;
  }

  proxy.lastError = reason;
  proxy.connectionState = "reconnecting";
  proxy.running = true;
  clearHealthCheckTimer(proxy);

  if (proxy.reconnectPromise || proxy.reconnectTimer) {
    return;
  }

  if (proxy.reconnectAttempt >= proxy.maxReconnectAttempts) {
    await markConnectionFailed(proxy, reason);
    return;
  }

  proxy.reconnectAttempt += 1;
  const delay =
    RECONNECT_DELAYS_MS[
      Math.min(proxy.reconnectAttempt - 1, RECONNECT_DELAYS_MS.length - 1)
    ];
  proxy.nextRetryAt = new Date(Date.now() + delay).toISOString();

  proxy.reconnectTimer = setTimeout(() => {
    proxy.reconnectTimer = null;
    void attemptReconnect(proxy);
  }, delay);
  proxy.reconnectTimer.unref?.();
}

async function attemptReconnect(proxy: ActiveProxy): Promise<void> {
  if (proxy.desiredState !== "running") {
    return;
  }

  if (proxy.reconnectPromise) {
    return proxy.reconnectPromise;
  }

  proxy.reconnectPromise = (async () => {
    proxy.nextRetryAt = null;

    await closeCurrentUpstream(proxy);

    try {
      const connection = await createUpstreamConnection(proxy);
      if (proxy.desiredState !== "running") {
        invalidateConnectionToken(proxy);
        await connection.client.close().catch(() => {});
        return;
      }

      applyUpstreamConnection(proxy, connection);
      markConnected(proxy);
      scheduleHealthCheck(proxy);
    } catch (error) {
      const message = toErrorMessage(error);
      proxy.lastError = message;

      if (proxy.reconnectAttempt >= proxy.maxReconnectAttempts) {
        await markConnectionFailed(proxy, message);
        return;
      }

      proxy.reconnectPromise = null;
      await scheduleReconnect(proxy, message);
    }
  })().finally(() => {
    proxy.reconnectPromise = null;
  });

  return proxy.reconnectPromise;
}

async function markConnectionFailed(
  proxy: ActiveProxy,
  reason: string
): Promise<void> {
  proxy.lastError = reason;
  proxy.connectionState = "failed";
  proxy.running = false;
  proxy.nextRetryAt = null;
  clearHealthCheckTimer(proxy);
  clearReconnectTimer(proxy);
  await closeCurrentUpstream(proxy);
}

async function closeCurrentUpstream(proxy: ActiveProxy): Promise<void> {
  const client = proxy.upstreamClient;
  if (!client) {
    return;
  }

  proxy.upstreamClient = null;
  invalidateConnectionToken(proxy);
  await client.close().catch(() => {});
}

async function closeHttpsServer(server: https.Server | null): Promise<void> {
  if (!server) {
    return;
  }

  await new Promise<void>((resolve) => {
    server.close((error) => {
      if (
        error &&
        (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING"
      ) {
        console.warn("[proxy] Failed to close HTTPS server:", error);
      }
      resolve();
    });
    server.closeAllConnections?.();
  });
}

function applyUpstreamConnection(
  proxy: ActiveProxy,
  connection: { client: Client; tools: ToolInfo[] }
): void {
  proxy.upstreamClient = connection.client;
  proxy.tools = connection.tools;
}

function markConnected(proxy: ActiveProxy): void {
  proxy.connectionState = "connected";
  proxy.running = true;
  proxy.lastError = undefined;
  proxy.reconnectAttempt = 0;
  proxy.nextRetryAt = null;
  proxy.healthCheckFailures = 0;
}

function invalidateConnectionToken(proxy: ActiveProxy): number {
  proxy.connectionTokenCounter += 1;
  proxy.activeConnectionToken = proxy.connectionTokenCounter;
  return proxy.activeConnectionToken;
}

function clearHealthCheckTimer(proxy: ActiveProxy): void {
  if (!proxy.healthCheckTimer) {
    return;
  }

  clearTimeout(proxy.healthCheckTimer);
  proxy.healthCheckTimer = null;
}

function clearReconnectTimer(proxy: ActiveProxy): void {
  if (!proxy.reconnectTimer) {
    return;
  }

  clearTimeout(proxy.reconnectTimer);
  proxy.reconnectTimer = null;
}

function toServerStatus(proxy: ActiveProxy): ServerStatus {
  return {
    id: proxy.config.id,
    name: proxy.config.name,
    running: proxy.running,
    connectionState: proxy.connectionState,
    port: proxy.config.port,
    url: proxy.url,
    tools: getAllowedTools(proxy.config, proxy.tools),
    error: proxy.connectionState === "failed" ? proxy.lastError : undefined,
    reconnectAttempt:
      proxy.connectionState === "reconnecting" || proxy.connectionState === "failed"
        ? proxy.reconnectAttempt
        : undefined,
    maxReconnectAttempts: proxy.maxReconnectAttempts,
    lastHealthCheckAt: proxy.lastHealthCheckAt,
    nextRetryAt: proxy.nextRetryAt,
  };
}

function getAllowedTools(config: ProxyConfig, allTools: ToolInfo[]): ToolInfo[] {
  if (Object.keys(config.toolPolicy).length === 0) {
    return allTools;
  }

  return allTools.filter((tool) => {
    const policy = config.toolPolicy[tool.name];
    return policy !== "blocked";
  });
}

function isToolAllowed(
  config: ProxyConfig,
  allTools: ToolInfo[],
  toolName: string
): boolean {
  return getAllowedTools(config, allTools).some((tool) => tool.name === toolName);
}

function unavailableToolResponse(
  proxy: ActiveProxy,
  toolName: string,
  reason?: string
) {
  const message =
    proxy.connectionState === "failed"
      ? `Tool '${toolName}' is unavailable because the upstream connection failed.${reason || proxy.lastError ? ` Last error: ${reason || proxy.lastError}` : ""}`
      : `Tool '${toolName}' is temporarily unavailable while the upstream connection is reconnecting.`;

  return {
    content: [
      {
        type: "text" as const,
        text: message,
      },
    ],
    isError: true,
  };
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
