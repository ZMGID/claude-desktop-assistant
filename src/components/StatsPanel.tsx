import { useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { ToolStatsResponse } from '../types/app'
import ConfirmDialog from './ConfirmDialog'

interface StatsPanelProps {
  stats: ToolStatsResponse
  serverNames: Record<string, string>
  refresh: () => Promise<void>
}

const summaryCards: Array<{
  key: 'totalCalls' | 'successCalls' | 'errorCalls' | 'blockedCalls'
  label: string
  valueClassName?: string
}> = [
  { key: 'totalCalls', label: '总调用' },
  { key: 'successCalls', label: '成功', valueClassName: 'success' },
  { key: 'errorCalls', label: '失败', valueClassName: 'danger' },
  { key: 'blockedCalls', label: '拦截', valueClassName: 'warning' },
]

export default function StatsPanel({ stats, serverNames, refresh }: StatsPanelProps) {
  const [resetting, setResetting] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)

  const servers = useMemo(
    () =>
      [...stats.servers].sort((a, b) => {
        if (b.totalCalls !== a.totalCalls) {
          return b.totalCalls - a.totalCalls
        }
        return (b.lastCalledAt || '').localeCompare(a.lastCalledAt || '')
      }),
    [stats.servers]
  )

  const resetStats = async () => {
    setResetting(true)
    try {
      await invoke('reset_tool_stats')
      setConfirmingReset(false)
      await refresh()
    } catch (e) {
      alert('清零统计失败: ' + (e as Error).message)
    } finally {
      setResetting(false)
    }
  }

  return (
    <div>
      <div className="mac-page-header">
        <div>
          <h2 className="mac-page-title">工具调用统计</h2>
          <div className="mac-page-subtitle">累计统计，跨重启保留</div>
        </div>
        <button
          className="mac-btn mac-btn-secondary"
          onClick={() => setConfirmingReset(true)}
          disabled={resetting || stats.summary.totalCalls === 0}
        >
          {resetting ? '清零中...' : '清零统计'}
        </button>
      </div>

      {stats.summary.totalCalls === 0 ? (
        <div className="mac-empty">
          <div>暂无工具调用统计</div>
          <div style={{ fontSize: 12, marginTop: 4 }}>当代理开始转发工具调用后，这里会显示累计结果。</div>
        </div>
      ) : (
        <>
          <div className="mac-stats-grid">
            {summaryCards.map((card) => (
              <div key={card.key} className="mac-stat-card">
                <div className="mac-stat-label">{card.label}</div>
                <div className={`mac-stat-value${card.valueClassName ? ` ${card.valueClassName}` : ''}`}>
                  {stats.summary[card.key].toLocaleString()}
                </div>
              </div>
            ))}
          </div>

          <div className="mac-stats-meta">
            共 {stats.summary.serverCount} 个服务器，{stats.summary.toolCount} 个工具条目
            {stats.summary.updatedAt ? `，最近更新：${formatTimestamp(stats.summary.updatedAt)}` : ''}
          </div>

          <div className="mac-stats-list">
            {servers.map((server) => {
              const tools = [...server.tools].sort((a, b) => {
                if (b.totalCalls !== a.totalCalls) {
                  return b.totalCalls - a.totalCalls
                }
                return (b.lastCalledAt || '').localeCompare(a.lastCalledAt || '')
              })

              return (
                <section key={server.serverId} className="mac-card mac-stats-server">
                  <div className="mac-stats-server-header">
                    <div>
                      <div className="mac-stats-server-title">
                        {serverNames[server.serverId] || '已删除服务器'}
                      </div>
                      <div className="mac-stats-server-id">{server.serverId}</div>
                    </div>
                    <div className="mac-stats-server-meta">
                      <span className="mac-badge mac-badge-gray">总调用 {server.totalCalls.toLocaleString()}</span>
                      <span className="mac-badge mac-badge-green">成功 {server.successCalls.toLocaleString()}</span>
                      <span className="mac-badge mac-badge-red">失败 {server.errorCalls.toLocaleString()}</span>
                      <span className="mac-badge mac-badge-orange">拦截 {server.blockedCalls.toLocaleString()}</span>
                    </div>
                  </div>

                  <div className="mac-stats-last-called">
                    最近调用：{server.lastCalledAt ? formatTimestamp(server.lastCalledAt) : '从未'}
                  </div>

                  <table className="mac-table">
                    <thead>
                      <tr>
                        <th>工具名</th>
                        <th>总次数</th>
                        <th>成功</th>
                        <th>失败</th>
                        <th>拦截</th>
                        <th>最后调用</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tools.map((tool) => (
                        <tr key={`${server.serverId}-${tool.name}`}>
                          <td>{tool.name}</td>
                          <td>{tool.totalCalls.toLocaleString()}</td>
                          <td>{tool.successCalls.toLocaleString()}</td>
                          <td>{tool.errorCalls.toLocaleString()}</td>
                          <td>{tool.blockedCalls.toLocaleString()}</td>
                          <td>{tool.lastCalledAt ? formatTimestamp(tool.lastCalledAt) : '从未'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )
            })}
          </div>
        </>
      )}

      {confirmingReset && (
        <ConfirmDialog
          title="清零工具统计"
          message="确定要清零所有工具调用统计吗？此操作不可撤销。"
          confirmLabel="确认清零"
          confirmTone="danger"
          loading={resetting}
          onConfirm={() => void resetStats()}
          onCancel={() => setConfirmingReset(false)}
        />
      )}
    </div>
  )
}

function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return date.toLocaleString('zh-CN', {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}
