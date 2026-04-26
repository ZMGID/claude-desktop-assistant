# MCP Proxy Manager 前端重构设计文档

## 日期
2026-04-26

## 背景
当前前端为快速原型实现，存在以下问题：
- 所有代码集中在单个 `App.tsx` 文件（约 400+ 行）
- 全部使用内联样式，无设计系统
- 界面为英文，且视觉风格简陋
- 无组件拆分，维护困难

## 目标
将前端重构为 macOS 原生风格，全部中文化，组件化，零额外依赖。

## 设计方向
**macOS 系统设置风格**
- 左侧导航边栏 + 右侧内容区
- 系统字体、系统颜色变量
- 卡片阴影、圆角、留白符合 macOS 审美

## 布局结构

```
┌─────────────────────────────────────────┐
│  MCP Proxy Manager                      │
├──────────┬──────────────────────────────┤
│  ● 服务器 │                              │
│  ○ 设置   │    主内容区                   │
│  ○ 配置   │                              │
│          │                              │
└──────────┴──────────────────────────────┘
```

- 侧边栏：宽 200px，背景 #f5f5f7，选中项蓝色高亮
- 内容区：白色背景，padding 24px

## 组件拆分

| 组件 | 职责 |
|------|------|
| `App.tsx` | 主框架，管理当前页面状态 |
| `Sidebar.tsx` | 侧边栏导航，三项：服务器/设置/配置 |
| `ServerCard.tsx` | 服务器卡片，展示信息+操作按钮 |
| `ServerEditor.tsx` | 模态框，添加/编辑服务器表单 |
| `ToolPermissions.tsx` | 工具权限表格，允许/阻止下拉选择 |
| `SettingsPanel.tsx` | 设置页面，模式切换+证书管理 |
| `MobileConfigPanel.tsx` | 配置生成页面，下载+安装说明 |

## 样式系统（纯 CSS）

`src/styles/macos.css` 定义：
- 颜色变量：sidebar 背景、content 背景、主色蓝 #007aff、成功绿、危险红
- 字体栈：`-apple-system, BlinkMacSystemFont, sans-serif`
- 圆角：6px（小）、8px（中）、10px（大）
- 阴影：卡片微阴影 `0 1px 3px rgba(0,0,0,0.08)`
- 通用类：`.mac-btn-primary`, `.mac-btn-secondary`, `.mac-card`, `.mac-input`, `.mac-modal`

## 页面设计

### 服务器页面
- 顶部：标题「服务器列表」+ 右侧「添加服务器」蓝色按钮
- 列表：每个服务器一张卡片
  - 卡片头部：名称 + STDIO/SSE 标签 + 端口 + 运行状态圆点
  - 操作：启动/停止、编辑、删除
  - 可展开：工具权限表格

### 设置页面
- 代理模式：单选「独立端口模式」/「统一网关模式」
- 证书状态：显示「已信任」或「未信任」，未信任时显示「信任证书」按钮

### 配置页面
- 展示当前将包含在配置文件中的服务器列表
- 「下载配置文件」按钮（未启用服务器时禁用）
- 安装步骤说明（5步）

## 交互设计

- **添加服务器**：点击按钮 → 模态框弹出 → 填写表单 → 保存后刷新列表
- **编辑服务器**：与添加共用同一模态框组件，传入现有数据
- **启动/停止**：异步操作，操作期间按钮禁用
- **工具权限**：下拉选择后立即保存（无需额外确认）

## 中文文案

全部界面文本使用中文：
- Servers → 服务器
- Settings → 设置
- MobileConfig → 配置
- Add Server → 添加服务器
- Start / Stop → 启动 / 停止
- Edit / Delete → 编辑 / 删除
- Tool Permissions → 工具权限
- Allow / Blocked → 允许 / 阻止
- Trust Certificate → 信任证书
- Generate / Download → 生成 / 下载配置文件

## 技术约束

- 不引入任何新 npm 依赖
- 继续使用 React + TypeScript + Vite
- 继续使用 `invoke()` 与 Rust 后端通信
- 类型定义 `src/types/app.ts` 保持不变

## 文件变更

新增：
- `src/components/Sidebar.tsx`
- `src/components/ServerCard.tsx`
- `src/components/ServerEditor.tsx`
- `src/components/ToolPermissions.tsx`
- `src/components/SettingsPanel.tsx`
- `src/components/MobileConfigPanel.tsx`
- `src/styles/macos.css`

修改：
- `src/App.tsx` — 精简为主框架

删除：
- 无（保留原 `types/app.ts`）
