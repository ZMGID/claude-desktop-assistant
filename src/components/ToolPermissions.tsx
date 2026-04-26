import { useState, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { McpServerConfig, ServerStatus } from '../types/app'

interface ToolPermissionsProps {
  server: McpServerConfig
  refresh: () => void
}

export default function ToolPermissions({ server, refresh }: ToolPermissionsProps) {
  const [tools, setTools] = useState<{ name: string; description?: string; policy: string }[]>([])
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const loadTools = async () => {
      try {
        const status = await invoke<{ running: boolean; servers: ServerStatus[] }>('get_proxy_status')
        const s = status.servers.find((x) => x.id === server.id)
        if (s) {
          const loadedTools = s.tools.map((t) => ({
            name: t.name,
            description: t.description,
            policy: server.tool_policy[t.name] || 'allow',
          }))
          setTools(loadedTools)

          // Auto-save default "allow" policy if tool_policy is empty
          if (Object.keys(server.tool_policy).length === 0 && loadedTools.length > 0) {
            const defaultPolicy: Record<string, 'allow' | 'ask' | 'blocked'> = {}
            loadedTools.forEach((t) => (defaultPolicy[t.name] = 'allow'))
            const updated: McpServerConfig = {
              ...server,
              tool_policy: defaultPolicy,
            }
            await invoke('update_server', { id: server.id, config: updated })
          }
        }
      } catch (e) {
        console.error(e)
      }
    }
    loadTools()
  }, [server])

  const updatePolicy = async (toolName: string, policy: 'allow' | 'ask' | 'blocked') => {
    const updated: McpServerConfig = {
      ...server,
      tool_policy: { ...server.tool_policy, [toolName]: policy },
    }
    await invoke('update_server', { id: server.id, config: updated })
    setTools(tools.map((t) => (t.name === toolName ? { ...t, policy } : t)))
    refresh()
  }

  if (tools.length === 0) return null

  return (
    <div style={{ marginTop: 12 }}>
      <button className="mac-expand-btn" onClick={() => setExpanded(!expanded)}>
        {expanded ? '▾ 收起工具权限' : '▸ 展开工具权限'}
      </button>

      {expanded && (
        <div style={{ marginTop: 10 }}>
          <table className="mac-table">
            <thead>
              <tr>
                <th>工具名称</th>
                <th>权限策略</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={tool.name}>
                  <td>
                    <div>{tool.name}</div>
                    {tool.description && (
                      <div style={{ fontSize: 11, color: 'var(--mac-text-secondary)', marginTop: 2 }}>
                        {tool.description}
                      </div>
                    )}
                  </td>
                  <td>
                    <select
                      className="mac-select"
                      style={{ width: 'auto', minWidth: 100 }}
                      value={tool.policy}
                      onChange={(e) => updatePolicy(tool.name, e.target.value as 'allow' | 'ask' | 'blocked')}
                    >
                      <option value="allow">允许</option>
                      <option value="ask">询问</option>
                      <option value="blocked">阻止</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
