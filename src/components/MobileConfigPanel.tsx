import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { AppSettings } from '../types/app'

interface MobileConfigPanelProps {
  settings: AppSettings
}

export default function MobileConfigPanel({ settings }: MobileConfigPanelProps) {
  const [generating, setGenerating] = useState(false)

  const generate = async () => {
    setGenerating(true)
    try {
      const result = await invoke<{ plist: string; filename: string }>('generate_mobileconfig_cmd')
      const blob = new Blob([result.plist], { type: 'application/x-apple-aspen-config' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = result.filename
      a.click()
      URL.revokeObjectURL(url)
      alert('配置文件已下载！双击文件即可安装。')
    } catch (e: any) {
      alert('生成失败: ' + (e?.message || String(e)))
    }
    setGenerating(false)
  }

  const enabledServers = settings.servers.filter((s) => s.enabled)

  return (
    <div>
      <h2 className="mac-page-title">生成 MobileConfig</h2>

      <div className="mac-section">
        <div className="mac-section-title">配置说明</div>
        <div className="mac-card">
          <p>
            生成 <code>.mobileconfig</code> 配置文件，用于 Claude Desktop 的 <code>managedMcpServers</code> 配置。
            安装后无需每次确认工具权限。
          </p>
        </div>
      </div>

      <div className="mac-section">
        <div className="mac-section-title">将包含的服务器</div>
        <div className="mac-card">
          {enabledServers.length === 0 ? (
            <div className="mac-empty">暂无启用的服务器。请先添加并启用服务器。</div>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
              {enabledServers.map((s) => (
                <li key={s.id} style={{ marginBottom: 6 }}>
                  <strong>{s.name}</strong>
                  <span style={{ color: 'var(--mac-text-secondary)', marginLeft: 8 }}>
                    {settings.mode === 'gateway'
                      ? `https://127.0.0.1:${settings.gateway_port}/sse`
                      : `https://127.0.0.1:${s.assigned_port || '?'}/sse`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <button
        className="mac-btn mac-btn-primary"
        onClick={generate}
        disabled={generating || enabledServers.length === 0}
        style={{ marginBottom: 24 }}
      >
        {generating ? '生成中...' : '下载配置文件'}
      </button>

      <div className="mac-section">
        <div className="mac-section-title">安装步骤</div>
        <div className="mac-card">
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 2 }}>
            <li>双击下载的 <code>.mobileconfig</code> 文件</li>
            <li>打开「系统设置」→「通用」→「VPN 与设备管理」</li>
            <li>在「已下载的描述文件」下点击「安装」</li>
            <li>输入 Mac 解锁密码确认安装</li>
            <li>完全退出 Claude Desktop（Cmd+Q）后重新打开</li>
          </ol>
        </div>
      </div>
    </div>
  )
}
