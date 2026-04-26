# 前端重构 Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement task-by-task.

**Goal:** 将 MCP Proxy Manager 前端重构为 macOS 原生风格，组件化，全部中文。

**Architecture：** 拆分 `App.tsx` 为 6 个独立组件 + 1 个 CSS 样式文件，使用纯 CSS 变量实现 macOS 视觉风格，零新依赖。

**Tech Stack：** React 18 + TypeScript + Vite（已有）

---

### Task 1: 创建 macOS 样式系统

**Files:**
- Create: `src/styles/macos.css`

- [ ] **Step 1: 编写 macOS 全局样式**

```css
:root {
  --mac-bg-sidebar: #f5f5f7;
  --mac-bg-content: #ffffff;
  --mac-bg-hover: rgba(0, 0, 0, 0.04);
  --mac-border: rgba(0, 0, 0, 0.08);
  --mac-shadow-card: 0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04);
  --mac-primary: #007aff;
  --mac-primary-hover: #0066d4;
  --mac-success: #34c759;
  --mac-danger: #ff3b30;
  --mac-warning: #ff9500;
  --mac-text-primary: #1d1d1f;
  --mac-text-secondary: #86868b;
  --mac-radius-sm: 6px;
  --mac-radius-md: 8px;
  --mac-radius-lg: 10px;
}

* { box-sizing: border-box; }

body {
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
  color: var(--mac-text-primary);
  background: var(--mac-bg-content);
  margin: 0;
  -webkit-font-smoothing: antialiased;
}

.mac-sidebar {
  width: 200px;
  background: var(--mac-bg-sidebar);
  padding: 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mac-sidebar-item {
  padding: 8px 12px;
  border-radius: var(--mac-radius-sm);
  cursor: pointer;
  font-size: 13px;
  color: var(--mac-text-primary);
  transition: background 0.15s;
  border: none;
  background: transparent;
  text-align: left;
}

.mac-sidebar-item:hover { background: var(--mac-bg-hover); }
.mac-sidebar-item.active {
  background: var(--mac-primary);
  color: #fff;
  font-weight: 500;
}

.mac-content {
  flex: 1;
  padding: 24px 32px;
  overflow: auto;
  background: var(--mac-bg-content);
}

.mac-card {
  background: var(--mac-bg-content);
  border-radius: var(--mac-radius-lg);
  box-shadow: var(--mac-shadow-card);
  border: 1px solid var(--mac-border);
  padding: 16px;
}

.mac-btn {
  padding: 6px 14px;
  border-radius: var(--mac-radius-md);
  border: none;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s;
  font-family: inherit;
}

.mac-btn-primary {
  background: var(--mac-primary);
  color: #fff;
}
.mac-btn-primary:hover { background: var(--mac-primary-hover); }

.mac-btn-secondary {
  background: var(--mac-bg-sidebar);
  color: var(--mac-text-primary);
}
.mac-btn-secondary:hover { background: #e8e8ed; }

.mac-btn-danger {
  background: transparent;
  color: var(--mac-danger);
}
.mac-btn-danger:hover { background: rgba(255, 59, 48, 0.08); }

.mac-input, .mac-select, .mac-textarea {
  padding: 6px 10px;
  border-radius: var(--mac-radius-md);
  border: 1px solid var(--mac-border);
  font-size: 13px;
  font-family: inherit;
  outline: none;
  width: 100%;
}

.mac-input:focus, .mac-textarea:focus, .mac-select:focus {
  border-color: var(--mac-primary);
  box-shadow: 0 0 0 3px rgba(0, 122, 255, 0.15);
}

.mac-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.3);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
}

.mac-modal {
  background: var(--mac-bg-content);
  border-radius: var(--mac-radius-lg);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.2);
  width: 480px;
  max-height: 80vh;
  overflow: auto;
  padding: 24px;
}

.mac-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  margin-left: 8px;
}

.mac-badge-gray { background: #e8e8ed; color: var(--mac-text-secondary); }
.mac-badge-green { background: #e6f5e9; color: #1d7c31; }
.mac-badge-blue { background: #e6f0ff; color: var(--mac-primary); }

.mac-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  margin-right: 6px;
}
.mac-status-dot.running { background: var(--mac-success); }
.mac-status-dot.stopped { background: var(--mac-text-secondary); }

.mac-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.mac-table th {
  text-align: left;
  padding: 8px;
  color: var(--mac-text-secondary);
  font-weight: 500;
  border-bottom: 1px solid var(--mac-border);
}
.mac-table td { padding: 8px; border-bottom: 1px solid var(--mac-border); }

.mac-form-row { margin-bottom: 14px; }
.mac-form-row label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--mac-text-secondary);
  margin-bottom: 4px;
}

.mac-radio-label {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  cursor: pointer;
  font-size: 13px;
}
```

---

### Task 2: 创建类型文件

**Files:**
- Create: `src/types/app.ts`

- [ ] **Step 1: 编写类型定义**

```typescript
export interface McpServerConfig {
  id: string;
  name: string;
  enabled: boolean;
  transport: StdioTransport | SseTransport;
  tool_policy: Record<string, string>;
  assigned_port?: number;
}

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

export interface AppSettings {
  mode: 'individual' | 'gateway';
  gateway_port: number;
  base_port: number;
  servers: McpServerConfig[];
}

export interface ServerStatus {
  id: string;
  name: string;
  running: boolean;
  port: number;
  url: string;
  tools: ToolInfo[];
}

export interface ToolInfo {
  name: string;
  description?: string;
  inputSchema?: unknown;
}
```

---

### Task 3: 创建 Sidebar 组件

**Files:**
- Create: `src/components/Sidebar.tsx`

- [ ] **Step 1: 编写 Sidebar 组件**

```tsx
import type { ReactNode } from 'react';

type Tab = 'servers' | 'settings' | 'mobileconfig';

interface SidebarProps {
  activeTab: Tab;
  onTabChange: (tab: Tab) => void;
}

const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'servers', label: '服务器', icon: '🖥️' },
  { id: 'settings', label: '设置', icon: '⚙️' },
  { id: 'mobileconfig', label: '配置', icon: '📱' },
];

export default function Sidebar({ activeTab, onTabChange }: SidebarProps) {
  return (
    <aside className="mac-sidebar">
      <div style={{ padding: '8px 12px 20px', fontSize: 15, fontWeight: 700 }}>
        MCP Proxy Manager
      </div>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className={`mac-sidebar-item ${activeTab === tab.id ? 'active' : ''}`}
          onClick={() => onTabChange(tab.id)}
        >
          <span style={{ marginRight: 8 }}>{tab.icon}</span>
          {tab.label}
        </button>
      ))}
    </aside>
  );
}
```

---

### Task 4: 创建 ServerEditor 组件

**Files:**
- Create: `src/components/ServerEditor.tsx`

- [ ] **Step 1: 编写模态框表单组件**

用途：添加/编辑服务器共用。支持 stdio/SSE 切换，收集表单数据后通过 onSave 回调传出。

---

### Task 5: 创建 ServerCard 组件

**Files:**
- Create: `src/components/ServerCard.tsx`

- [ ] **Step 1: 编写服务器卡片**

展示：名称、类型标签、端口、运行状态、操作按钮。点击可展开工具权限。

---

### Task 6: 创建 ToolPermissions 组件

**Files:**
- Create: `src/components/ToolPermissions.tsx`

- [ ] **Step 1: 编写工具权限表格**

展示工具列表，每行一个下拉选择「允许/阻止」。

---

### Task 7: 创建 SettingsPanel 组件

**Files:**
- Create: `src/components/SettingsPanel.tsx`

- [ ] **Step 1: 编写设置页面**

代理模式单选、证书信任状态与操作按钮。

---

### Task 8: 创建 MobileConfigPanel 组件

**Files:**
- Create: `src/components/MobileConfigPanel.tsx`

- [ ] **Step 1: 编写配置生成页面**

展示将包含的服务器列表，下载按钮，安装步骤。

---

### Task 9: 重写 App.tsx

**Files:**
- Modify: `src/App.tsx`

- [ ] **Step 1: 精简为主框架**

只保留：状态管理、Sidebar 切换、三个页面的路由、全局刷新逻辑。
所有内联样式删除，改用 macos.css。

---

### Task 10: 验证与启动

- [ ] **Step 1: 运行 `cargo check` 确认 Rust 无新增错误**
- [ ] **Step 2: 运行 `npm run tauri:dev` 启动验证界面**
- [ ] **Step 3: 测试添加服务器、启动代理、生成配置流程**
