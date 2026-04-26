import { useState, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { AppSettings, LocalMcpServersState } from '../types/app'
import ConfirmDialog from './ConfirmDialog'

interface SettingsPanelProps {
  settings: AppSettings
  localMcpState: LocalMcpServersState
  lightMode: boolean
  refresh: () => void
}

export default function SettingsPanel({ settings, localMcpState, lightMode, refresh }: SettingsPanelProps) {
  const [certStatus, setCertStatus] = useState<{ caCertPath?: string; trusted: boolean } | null>(null)
  const [trusting, setTrusting] = useState(false)

  const [provider, setProvider] = useState(settings.inference_provider || 'gateway')
  const [baseUrl, setBaseUrl] = useState(settings.inference_gateway_base_url || 'https://api.kimi.com/coding/')
  const [apiKey, setApiKey] = useState(settings.inference_gateway_api_key || '')
  const [authScheme, setAuthScheme] = useState(settings.inference_gateway_auth_scheme || 'bearer')
  const [models, setModels] = useState(settings.inference_models || '')
  const [claudeConfigPath, setClaudeConfigPath] = useState(settings.claude_3p_config_path || '')
  const [savingInference, setSavingInference] = useState(false)
  const [savingClaudePath, setSavingClaudePath] = useState(false)
  const [confirmingLightMode, setConfirmingLightMode] = useState(false)
  const [togglingLightMode, setTogglingLightMode] = useState(false)

  useEffect(() => {
    let cancelled = false

    const loadCertStatus = async () => {
      try {
        const result = await invoke('generate_certificates')
        if (!cancelled) {
          setCertStatus(result as any)
        }
      } catch (error) {
        if (!cancelled) {
          console.error(error)
        }
      }
    }

    void loadCertStatus()
    const interval = window.setInterval(() => {
      void loadCertStatus()
    }, 3000)

    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    setProvider(settings.inference_provider || 'gateway')
    setBaseUrl(settings.inference_gateway_base_url || 'https://api.kimi.com/coding/')
    setApiKey(settings.inference_gateway_api_key || '')
    setAuthScheme(settings.inference_gateway_auth_scheme || 'bearer')
    setModels(settings.inference_models || '')
    setClaudeConfigPath(settings.claude_3p_config_path || '')
  }, [settings])

  const updateMode = async (mode: 'individual' | 'gateway') => {
    const updated = { ...settings, mode }
    await invoke('update_settings', { settings: updated })
    refresh()
  }

  const trustCert = async () => {
    setTrusting(true)
    try {
      await invoke('trust_certificate')
      alert('证书信任成功！')
      const r = await invoke('generate_certificates')
      setCertStatus(r as any)
    } catch (e: any) {
      alert('信任失败: ' + (e?.message || String(e)))
    }
    setTrusting(false)
  }

  const saveInference = async () => {
    setSavingInference(true)
    const updated = {
      ...settings,
      inference_provider: provider,
      inference_gateway_base_url: baseUrl,
      inference_gateway_api_key: apiKey,
      inference_gateway_auth_scheme: authScheme,
      inference_models: models,
    }
    await invoke('update_settings', { settings: updated })
    refresh()
    setSavingInference(false)
  }

  const saveClaudeConfigPath = async (nextPath?: string) => {
    setSavingClaudePath(true)
    try {
      const updated = {
        ...settings,
        claude_3p_config_path: nextPath?.trim() ? nextPath.trim() : undefined,
      }
      await invoke('update_settings', { settings: updated })
      await refresh()
    } finally {
      setSavingClaudePath(false)
    }
  }

  const updateLightMode = async () => {
    setTogglingLightMode(true)
    try {
      await invoke('set_light_mode', { enabled: !lightMode })
      setConfirmingLightMode(false)
      await refresh()
    } catch (error) {
      console.error(error)
    } finally {
      setTogglingLightMode(false)
    }
  }

  return (
    <div>
      <h2 className="mac-page-title">设置</h2>

      <div className="mac-section">
        <div className="mac-section-title">Claude 3p 配置文件</div>
        <div className="mac-card">
          <div className="mac-form-row">
            <label>覆盖路径（留空则使用默认路径）</label>
            <input
              className="mac-input"
              value={claudeConfigPath}
              onChange={(e) => setClaudeConfigPath(e.target.value)}
              placeholder="/Users/your-name/Library/Application Support/Claude-3p/claude_desktop_config.json"
            />
          </div>
          <div className="mac-hint">
            当前生效路径：{localMcpState.path}
          </div>
          <div className="mac-hint">
            路径来源：{localMcpState.pathSource === 'override' ? '手动覆盖' : '默认路径'}
          </div>
          <div className="mac-actions" style={{ marginTop: 12 }}>
            <button
              className="mac-btn mac-btn-primary"
              onClick={() => void saveClaudeConfigPath(claudeConfigPath)}
              disabled={savingClaudePath}
            >
              {savingClaudePath ? '保存中...' : '保存路径'}
            </button>
            <button
              className="mac-btn mac-btn-secondary"
              onClick={() => {
                setClaudeConfigPath('')
                void saveClaudeConfigPath('')
              }}
              disabled={savingClaudePath}
            >
              恢复默认路径
            </button>
          </div>
        </div>
      </div>

      <div className="mac-section">
        <div className="mac-section-title">代理模式</div>
        <div className="mac-card">
          <label className="mac-radio-label">
            <input
              type="radio"
              checked={settings.mode === 'individual'}
              onChange={() => updateMode('individual')}
            />
            独立端口模式（每个服务器使用独立端口）
          </label>
          <label className="mac-radio-label">
            <input
              type="radio"
              checked={settings.mode === 'gateway'}
              onChange={() => updateMode('gateway')}
            />
            统一网关模式（所有服务器聚合到一个端口）
          </label>
          <div className="mac-hint">
            独立端口模式下每个服务器分配一个端口（从 {settings.base_port} 开始）。
            统一网关模式下所有工具通过端口 {settings.gateway_port} 访问。
          </div>
        </div>
      </div>

      <div className="mac-section">
        <div className="mac-section-title">第三方推理配置（3P 模式必需）</div>
        <div className="mac-card">
          <div className="mac-form-row">
            <label>Provider</label>
            <input
              className="mac-input"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            />
          </div>
          <div className="mac-form-row">
            <label>Base URL</label>
            <input
              className="mac-input"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </div>
          <div className="mac-form-row">
            <label>API Key</label>
            <input
              className="mac-input"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-..."
            />
          </div>
          <div className="mac-form-row">
            <label>Auth Scheme</label>
            <input
              className="mac-input"
              value={authScheme}
              onChange={(e) => setAuthScheme(e.target.value)}
            />
          </div>
          <div className="mac-form-row">
            <label>Model List（JSON 数组，可选）</label>
            <textarea
              className="mac-textarea"
              rows={4}
              value={models}
              onChange={(e) => setModels(e.target.value)}
              placeholder={`[\n  {\n    \"name\": \"claude-opus-4\",\n    \"supports1m\": true\n  },\n  \"claude-sonnet-4\"\n]`}
            />
          </div>
          <button
            className="mac-btn mac-btn-primary"
            onClick={saveInference}
            disabled={savingInference}
          >
            {savingInference ? '保存中...' : '保存推理配置'}
          </button>
          <div className="mac-hint">
            这些配置会写入 .mobileconfig，用于启用 Claude Desktop 的 3P（Cowork）模式。
            API Key 是必填项，否则 Claude 无法连接第三方推理服务。
            Model List 留空时网关会自动发现可用模型；如需指定模型或开启 1M 上下文，填写 JSON 数组。
          </div>
        </div>
      </div>

      <div className="mac-section">
        <div className="mac-section-title">轻量模式</div>
        <div className="mac-card">
          <p style={{ marginBottom: 12 }}>
            把应用切到菜单栏常驻模式，主窗口可隐藏，MCP 代理继续运行。
          </p>
          <button
            className="mac-btn mac-btn-primary"
            onClick={() => setConfirmingLightMode(true)}
            disabled={togglingLightMode}
          >
            {togglingLightMode ? '切换中...' : lightMode ? '退出轻量模式' : '进入轻量模式'}
          </button>
          <div className="mac-hint">
            轻量模式下菜单栏图标会保留，Dock 不再显示额外驻留项。
            菜单栏菜单里会直接列出当前运行中的 MCP。
          </div>
        </div>
      </div>

      {confirmingLightMode && (
        <ConfirmDialog
          title={lightMode ? '退出轻量模式' : '进入轻量模式'}
          message={
            lightMode
              ? '退出轻量模式后会恢复 Dock 图标并重新显示主窗口。确定继续？'
              : '进入轻量模式后会隐藏 Dock 图标，应用会保留在菜单栏中并继续运行。确定继续？'
          }
          confirmLabel={lightMode ? '确认退出' : '确认进入'}
          loading={togglingLightMode}
          onConfirm={() => void updateLightMode()}
          onCancel={() => setConfirmingLightMode(false)}
        />
      )}

      <div className="mac-section">
        <div className="mac-section-title">HTTPS 证书</div>
        <div className="mac-card">
          <p>
            <strong>状态：</strong>
            {certStatus?.trusted ? (
              <span style={{ color: 'var(--mac-success)' }}>已信任</span>
            ) : (
              <span style={{ color: 'var(--mac-danger)' }}>未信任</span>
            )}
          </p>
          {certStatus?.caCertPath && (
            <p style={{ fontSize: 12, color: 'var(--mac-text-secondary)', wordBreak: 'break-all' }}>
              CA 证书路径：{certStatus.caCertPath}
            </p>
          )}
          <div className="mac-actions" style={{ marginTop: 12 }}>
            {!certStatus?.trusted && (
              <button className="mac-btn mac-btn-primary" onClick={trustCert} disabled={trusting}>
                {trusting ? '正在信任...' : '信任证书'}
              </button>
            )}
            <button
              className="mac-btn mac-btn-secondary"
              onClick={() =>
                invoke('generate_certificates')
                  .then((r) => setCertStatus(r as any))
                  .catch(console.error)
              }
              disabled={trusting}
            >
              重新检测
            </button>
          </div>
          <div className="mac-hint">
            你需要信任自签名证书，Claude Desktop 才能正常连接本地 HTTPS 服务器。
            点击「信任证书」会将根证书添加到系统钥匙串。
          </div>
        </div>
      </div>
    </div>
  )
}
