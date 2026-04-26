import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { McpServerConfig, ServerStatus } from '../types/app'
import ConfirmDialog from './ConfirmDialog'
import ToolPermissions from './ToolPermissions'

interface ServerCardProps {
  server: McpServerConfig
  status: ServerStatus | undefined
  refresh: () => void
  onEdit: () => void
}

export default function ServerCard({ server, status, refresh, onEdit }: ServerCardProps) {
  const [loading, setLoading] = useState(false)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const isRunning = status?.running ?? false
  const showFailure = status?.connectionState === 'failed' && Boolean(status.error)

  const startServer = async () => {
    setLoading(true)
    try {
      await invoke('start_server', { id: server.id })
    } catch (e) {
      alert('启动失败: ' + (e as Error).message)
    }
    setLoading(false)
    await refresh()
  }

  const stopServer = async () => {
    setLoading(true)
    try {
      await invoke('stop_server', { id: server.id })
    } catch (e) {
      alert('停止失败: ' + (e as Error).message)
    }
    setLoading(false)
    await refresh()
  }

  const removeServer = async () => {
    setLoading(true)
    try {
      await invoke('remove_server', { id: server.id })
      setConfirmingRemove(false)
      await refresh()
    } catch (e) {
      alert('删除失败: ' + (e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="mac-card">
      <div className="mac-card-header">
        <div className="mac-card-title">
          <span
            className={`mac-status-dot ${isRunning ? 'running' : 'stopped'}`}
            title={isRunning ? '运行中' : '已停止'}
          />
          {server.name}
          <span className={`mac-badge ${server.transport.type === 'stdio' ? 'mac-badge-gray' : 'mac-badge-blue'}`}>
            {server.transport.type.toUpperCase()}
          </span>
          {server.assigned_port && (
            <span className="mac-badge mac-badge-gray">端口 {server.assigned_port}</span>
          )}
        </div>
        <div className="mac-actions">
          {isRunning ? (
            <button className="mac-btn mac-btn-secondary" onClick={stopServer} disabled={loading}>
              {loading ? '停止中...' : '停止'}
            </button>
          ) : (
            <button className="mac-btn mac-btn-success" onClick={startServer} disabled={loading}>
              {loading ? '启动中...' : '启动'}
            </button>
          )}
          <button className="mac-btn mac-btn-secondary" onClick={onEdit}>编辑</button>
          <button className="mac-btn mac-btn-danger" onClick={() => setConfirmingRemove(true)}>删除</button>
        </div>
      </div>

      <div className="mac-card-body">
        {server.transport.type === 'stdio' ? (
          <div>
            <strong>命令：</strong>
            {server.transport.command} {server.transport.args.join(' ')}
          </div>
        ) : (
          <div>
            <strong>URL：</strong>
            {server.transport.url}
          </div>
        )}

        {showFailure && (
          <div className="mac-error-state">
            <strong>连接失败：</strong>
            {status?.error}
          </div>
        )}

        {status && status.tools.length > 0 && (
          <ToolPermissions server={server} refresh={refresh} />
        )}
      </div>

      {confirmingRemove && (
        <ConfirmDialog
          title="删除代理服务器"
          message={
            <>
              确定要删除 <strong style={{ color: 'var(--mac-text-primary)' }}>{server.name}</strong> 吗？
              这会从当前应用配置中移除该代理服务器。
            </>
          }
          confirmLabel="确认删除"
          confirmTone="danger"
          loading={loading}
          onConfirm={() => void removeServer()}
          onCancel={() => setConfirmingRemove(false)}
        />
      )}
    </div>
  )
}
