import { useState, useEffect, useCallback } from 'react'
import { invoke } from '@tauri-apps/api/core'
import './styles/macos.css'
import Sidebar from './components/Sidebar'
import ServerCard from './components/ServerCard'
import ServerEditor from './components/ServerEditor'
import ConfirmDialog from './components/ConfirmDialog'
import LocalServerCard from './components/LocalServerCard'
import LocalServerEditor from './components/LocalServerEditor'
import SettingsPanel from './components/SettingsPanel'
import MobileConfigPanel from './components/MobileConfigPanel'
import StatsPanel from './components/StatsPanel'
import SkillsPanel from './components/SkillsPanel'
import type {
  AppTab,
  AppSettings,
  LocalMcpServerConfig,
  LocalMcpServersState,
  ServerStatus,
  ToolStatsResponse,
} from './types/app'

const EMPTY_TOOL_STATS: ToolStatsResponse = {
  summary: {
    totalCalls: 0,
    successCalls: 0,
    errorCalls: 0,
    blockedCalls: 0,
    serverCount: 0,
    toolCount: 0,
    updatedAt: null,
  },
  servers: [],
}

const EMPTY_LOCAL_MCP_STATE: LocalMcpServersState = {
  path: '',
  pathSource: 'default',
  exists: false,
  servers: [],
  unsupportedEntries: [],
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('servers')
  const [hasVisitedSkills, setHasVisitedSkills] = useState(false)
  const [lightMode, setLightMode] = useState(false)
  const [settings, setSettings] = useState<AppSettings>({
    mode: 'individual',
    gateway_port: 3000,
    base_port: 3001,
    servers: [],
  })
  const [proxyStatus, setProxyStatus] = useState<{ running: boolean; servers: ServerStatus[] }>({
    running: false,
    servers: [],
  })
  const [toolStats, setToolStats] = useState<ToolStatsResponse>(EMPTY_TOOL_STATS)
  const [localMcpState, setLocalMcpState] = useState<LocalMcpServersState>(EMPTY_LOCAL_MCP_STATE)
  const [loading, setLoading] = useState(true)
  const [showServerEditor, setShowServerEditor] = useState(false)
  const [showLocalEditor, setShowLocalEditor] = useState(false)
  const [editingServer, setEditingServer] = useState<AppSettings['servers'][0] | null>(null)
  const [editingLocalServer, setEditingLocalServer] = useState<LocalMcpServerConfig | null>(null)
  const [pendingLocalDelete, setPendingLocalDelete] = useState<LocalMcpServerConfig | null>(null)
  const [removingLocalKey, setRemovingLocalKey] = useState<string | null>(null)
  const [localMcpActionError, setLocalMcpActionError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [settingsResult, lightModeResult, statusResult, statsResult, localMcpResult] = await Promise.allSettled([
        invoke<AppSettings>('get_settings'),
        invoke<boolean>('get_light_mode'),
        invoke<{ running: boolean; servers: ServerStatus[] }>('get_proxy_status'),
        invoke<ToolStatsResponse>('get_tool_stats'),
        invoke<LocalMcpServersState>('get_local_mcp_servers'),
      ])

      if (settingsResult.status === 'fulfilled') {
        setSettings(settingsResult.value)
      }

      if (lightModeResult.status === 'fulfilled') {
        setLightMode(lightModeResult.value)
      }

      if (statusResult.status === 'fulfilled') {
        setProxyStatus(statusResult.value)
      }

      if (statsResult.status === 'fulfilled') {
        setToolStats(statsResult.value)
      }

      if (localMcpResult.status === 'fulfilled') {
        setLocalMcpState(localMcpResult.value)
      }
    } catch (e) {
      console.error('刷新失败:', e)
    }
  }, [])

  useEffect(() => {
    refresh().then(() => setLoading(false))
    const interval = setInterval(refresh, 3000)
    return () => clearInterval(interval)
  }, [refresh])

  useEffect(() => {
    if (activeTab === 'skills') {
      setHasVisitedSkills(true)
    }
  }, [activeTab])

  const handleAdd = () => {
    setEditingServer(null)
    setShowServerEditor(true)
  }

  const handleEdit = (server: AppSettings['servers'][0]) => {
    setEditingServer(server)
    setShowServerEditor(true)
  }

  const handleSave = async (config: AppSettings['servers'][0]) => {
    if (editingServer) {
      await invoke('update_server', { id: editingServer.id, config })
    } else {
      await invoke('add_server', { config })
    }
    setShowServerEditor(false)
    await refresh()
  }

  const handleAddLocal = () => {
    setLocalMcpActionError(null)
    setEditingLocalServer(null)
    setShowLocalEditor(true)
  }

  const handleEditLocal = (server: LocalMcpServerConfig) => {
    setLocalMcpActionError(null)
    setEditingLocalServer(server)
    setShowLocalEditor(true)
  }

  const handleSaveLocal = async (previousKey: string | null, config: LocalMcpServerConfig) => {
    const nextState = await invoke<LocalMcpServersState>('upsert_local_mcp_server', {
      previousKey,
      config,
    })
    setLocalMcpState(nextState)
    setLocalMcpActionError(null)
    setShowLocalEditor(false)
    setEditingLocalServer(null)
  }

  const requestRemoveLocal = (server: LocalMcpServerConfig) => {
    setLocalMcpActionError(null)
    setPendingLocalDelete(server)
  }

  const handleRemoveLocal = async () => {
    if (!pendingLocalDelete) return

    setRemovingLocalKey(pendingLocalDelete.key)
    try {
      const nextState = await invoke<LocalMcpServersState>('remove_local_mcp_server', {
        key: pendingLocalDelete.key,
      })
      setLocalMcpState(nextState)
      setLocalMcpActionError(null)
      setPendingLocalDelete(null)
    } catch (error) {
      setLocalMcpActionError('删除 Local MCP server 失败: ' + (error as Error).message)
    } finally {
      setRemovingLocalKey(null)
    }
  }

  const serverNames = Object.fromEntries(settings.servers.map((server) => [server.id, server.name]))

  return (
    <div className="mac-app-shell">
      <div className="mac-titlebar" data-tauri-drag-region aria-hidden="true" />

      <div className={`app-container${loading ? ' app-container-loading' : ''}`}>
        {loading ? (
          <div className="mac-loading-state">
            <div className="mac-spinner" />
            <div className="mac-loading-text">加载中...</div>
          </div>
        ) : (
          <>
            <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />

            <main className="mac-content">
              {activeTab === 'servers' && (
                <div>
                  <div className="mac-page-header">
                    <h2 className="mac-page-title">服务器列表</h2>
                  </div>

                  <div className="mac-section">
                    <div className="mac-split-header">
                      <div>
                        <div className="mac-section-title">代理服务器</div>
                        <div className="mac-hint">这些服务器由本应用启动和代理，可管理端口、权限与运行状态。</div>
                      </div>
                      <button className="mac-btn mac-btn-primary" onClick={handleAdd}>
                        + 添加代理服务器
                      </button>
                    </div>

                    {settings.servers.length === 0 ? (
                      <div className="mac-empty">
                        <div style={{ fontSize: 32, marginBottom: 12 }}>🖥️</div>
                        <div>暂无代理服务器</div>
                        <div style={{ fontSize: 12, marginTop: 4 }}>点击右侧按钮开始添加</div>
                      </div>
                    ) : (
                      settings.servers.map((server) => (
                        <ServerCard
                          key={server.id}
                          server={server}
                          status={proxyStatus.servers.find((s) => s.id === server.id)}
                          refresh={refresh}
                          onEdit={() => handleEdit(server)}
                        />
                      ))
                    )}
                  </div>

                  <div className="mac-section">
                    <div className="mac-split-header">
                      <div>
                        <div className="mac-section-title">Local MCP Servers</div>
                        <div className="mac-hint">
                          当前配置文件：<code>{localMcpState.path || '未解析'}</code>
                        </div>
                        <div className="mac-hint">修改后请完全退出并重启 Claude 3p 才会生效。</div>
                      </div>
                      <button className="mac-btn mac-btn-primary" onClick={handleAddLocal}>
                        + 添加 Local MCP
                      </button>
                    </div>

                    {localMcpState.error && (
                      <div className="mac-error-state" style={{ marginBottom: 12 }}>
                        <strong>Claude 3p 配置读取失败：</strong>
                        {localMcpState.error}
                      </div>
                    )}

                    {localMcpActionError && (
                      <div className="mac-error-state" style={{ marginBottom: 12 }}>
                        {localMcpActionError}
                      </div>
                    )}

                    {localMcpState.unsupportedEntries.length > 0 && (
                      <div className="mac-card">
                        <div className="mac-card-title" style={{ marginBottom: 8 }}>保留但无法编辑的现有条目</div>
                        <div className="mac-card-body">
                          {localMcpState.unsupportedEntries.map((entry) => (
                            <div key={entry.key} style={{ marginBottom: 6 }}>
                              <strong>{entry.key}</strong>
                              <span style={{ marginLeft: 8 }}>{entry.reason}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {localMcpState.servers.length === 0 ? (
                      <div className="mac-empty">
                        <div style={{ fontSize: 32, marginBottom: 12 }}>🧩</div>
                        <div>暂无 Local MCP servers</div>
                        <div style={{ fontSize: 12, marginTop: 4 }}>这些条目会直接写入 Claude 3p 的 mcpServers</div>
                      </div>
                    ) : (
                      localMcpState.servers.map((server) => (
                        <LocalServerCard
                          key={server.key}
                          server={server}
                          onEdit={() => handleEditLocal(server)}
                          onRemove={() => requestRemoveLocal(server)}
                        />
                      ))
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'settings' && (
                <SettingsPanel
                  settings={settings}
                  localMcpState={localMcpState}
                  lightMode={lightMode}
                  refresh={refresh}
                />
              )}

              {activeTab === 'stats' && (
                <StatsPanel
                  stats={toolStats}
                  serverNames={serverNames}
                  refresh={refresh}
                />
              )}

              {hasVisitedSkills && (
                <div style={{ display: activeTab === 'skills' ? 'block' : 'none' }}>
                  <SkillsPanel />
                </div>
              )}

              {activeTab === 'mobileconfig' && <MobileConfigPanel settings={settings} />}
            </main>
          </>
        )}
      </div>

      {!loading && showServerEditor && (
        <ServerEditor
          server={editingServer}
          mode={settings.mode}
          onSave={handleSave}
          onCancel={() => setShowServerEditor(false)}
        />
      )}

      {!loading && showLocalEditor && (
        <LocalServerEditor
          server={editingLocalServer}
          onSave={handleSaveLocal}
          onCancel={() => {
            setShowLocalEditor(false)
            setEditingLocalServer(null)
          }}
        />
      )}

      {!loading && pendingLocalDelete && (
        <ConfirmDialog
          title="删除 Local MCP server"
          message={
            <>
              确定要删除 <strong style={{ color: 'var(--mac-text-primary)' }}>{pendingLocalDelete.key}</strong> 吗？
              这会立即从 Claude 3p 的 <code>mcpServers</code> 中移除该条目。
            </>
          }
          confirmLabel="确认删除"
          confirmTone="danger"
          loading={Boolean(removingLocalKey)}
          onConfirm={() => void handleRemoveLocal()}
          onCancel={() => setPendingLocalDelete(null)}
        />
      )}
    </div>
  )
}
