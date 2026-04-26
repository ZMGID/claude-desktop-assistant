export type AppTab = 'servers' | 'skills' | 'settings' | 'mobileconfig' | 'stats';
export type TransportType = 'stdio' | 'sse';

export interface StdioTransport {
  type: 'stdio';
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface SseTransport {
  type: 'sse';
  url: string;
  headers: Record<string, string>;
}

export interface McpServerConfig {
  id: string;
  name: string;
  enabled: boolean;
  transport: StdioTransport | SseTransport;
  tool_policy: Record<string, 'allow' | 'ask' | 'blocked'>;
  assigned_port?: number;
}

export interface AppSettings {
  mode: 'individual' | 'gateway';
  gateway_port: number;
  base_port: number;
  inference_provider?: string;
  inference_gateway_base_url?: string;
  inference_gateway_api_key?: string;
  inference_gateway_auth_scheme?: string;
  inference_models?: string;
  claude_3p_config_path?: string;
  servers: McpServerConfig[];
}

export interface LocalMcpServerConfig {
  key: string;
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
}

export interface UnsupportedLocalMcpEntry {
  key: string;
  reason: string;
}

export interface LocalMcpServersState {
  path: string;
  pathSource: 'default' | 'override' | string;
  exists: boolean;
  error?: string;
  servers: LocalMcpServerConfig[];
  unsupportedEntries: UnsupportedLocalMcpEntry[];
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

export interface ToolStatsSummary {
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  blockedCalls: number;
  serverCount: number;
  toolCount: number;
  updatedAt: string | null;
}

export interface ToolStatsToolEntry {
  name: string;
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  blockedCalls: number;
  lastCalledAt: string | null;
}

export interface ToolStatsServerEntry {
  serverId: string;
  totalCalls: number;
  successCalls: number;
  errorCalls: number;
  blockedCalls: number;
  lastCalledAt: string | null;
  tools: ToolStatsToolEntry[];
}

export interface ToolStatsResponse {
  summary: ToolStatsSummary;
  servers: ToolStatsServerEntry[];
}

export type SkillSource = 'personal' | 'plugin' | 'claude3p_runtime';

export interface SkillSummary {
  id: string;
  slug: string;
  name: string;
  description?: string;
  source: SkillSource;
  readOnly: boolean;
  groupName?: string;
  rootPath: string;
  skillPath: string;
  fileCount: number;
  updatedAt?: string | null;
  warnings: string[];
}

export interface SkillFileEntry {
  path: string;
  content?: string | null;
  editable: boolean;
  binary: boolean;
}

export interface SkillDetail {
  id: string;
  slug: string;
  name: string;
  description?: string;
  source: SkillSource;
  readOnly: boolean;
  groupName?: string;
  rootPath: string;
  skillPath: string;
  warnings: string[];
  files: SkillFileEntry[];
}

export interface SkillGroup {
  id: string;
  name: string;
  description?: string;
  skills: SkillSummary[];
}

export interface SkillIssue {
  id: string;
  source: SkillSource;
  groupName?: string;
  title: string;
  message: string;
  path: string;
}

export interface SkillsOverview {
  personalRoot: string;
  pluginsRoot: string;
  claude3pRoot: string;
  personalSkills: SkillSummary[];
  pluginGroups: SkillGroup[];
  claude3pGroups: SkillGroup[];
  issues: SkillIssue[];
}

export interface EditablePersonalSkillFile {
  path: string;
  content: string;
}

export interface EditablePersonalSkill {
  slug: string;
  files: EditablePersonalSkillFile[];
}
