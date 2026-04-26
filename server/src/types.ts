export interface ProxyConfig {
  id: string;
  name: string;
  transport: StdioTransportConfig | SseTransportConfig;
  port: number;
  certPath: string;
  keyPath: string;
  toolPolicy: Record<string, 'allow' | 'ask' | 'blocked'>;
}

export interface StdioTransportConfig {
  type: 'stdio';
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface SseTransportConfig {
  type: 'sse';
  url: string;
  headers: Record<string, string>;
}

export interface ServerStatus {
  id: string;
  name: string;
  running: boolean;
  connectionState: 'connected' | 'reconnecting' | 'failed' | 'stopped';
  port: number;
  url: string;
  tools: ToolInfo[];
  error?: string;
  reconnectAttempt?: number;
  maxReconnectAttempts?: number;
  lastHealthCheckAt?: string | null;
  nextRetryAt?: string | null;
}

export interface ToolInfo {
  name: string;
  description?: string;
  inputSchema: object;
}

export interface ToolStatsCounts {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  blockedCalls: number;
}

export interface ToolStatsToolEntry extends ToolStatsCounts {
  name: string;
  lastCalledAt: string | null;
}

export interface ToolStatsServerEntry extends ToolStatsCounts {
  serverId: string;
  lastCalledAt: string | null;
  tools: ToolStatsToolEntry[];
}

export interface ToolStatsSummary extends ToolStatsCounts {
  serverCount: number;
  toolCount: number;
  updatedAt: string | null;
}

export interface ToolStatsResponse {
  summary: ToolStatsSummary;
  servers: ToolStatsServerEntry[];
}
