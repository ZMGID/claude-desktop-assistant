import { useEffect, useState } from 'react'
import type { LocalMcpServerConfig } from '../types/app'

interface LocalServerEditorProps {
  server: LocalMcpServerConfig | null
  onSave: (previousKey: string | null, config: LocalMcpServerConfig) => Promise<void> | void
  onCancel: () => void
}

export default function LocalServerEditor({ server, onSave, onCancel }: LocalServerEditorProps) {
  const [key, setKey] = useState(server?.key || '')
  const [command, setCommand] = useState(server?.command || '')
  const [args, setArgs] = useState(server?.args.join('\n') || '')
  const [env, setEnv] = useState(
    server ? Object.entries(server.env).map(([envKey, value]) => `${envKey}=${value}`).join('\n') : ''
  )
  const [cwd, setCwd] = useState(server?.cwd || '')

  useEffect(() => {
    setKey(server?.key || '')
    setCommand(server?.command || '')
    setArgs(server?.args.join('\n') || '')
    setEnv(
      server ? Object.entries(server.env).map(([envKey, value]) => `${envKey}=${value}`).join('\n') : ''
    )
    setCwd(server?.cwd || '')
  }, [server])

  const handleSave = async () => {
    if (!key.trim()) {
      alert('Server Key 不能为空')
      return
    }

    if (!command.trim()) {
      alert('Command 不能为空')
      return
    }

    const envMap: Record<string, string> = {}
    env.split('\n').forEach((line) => {
      const trimmed = line.trim()
      if (!trimmed) return

      const [envKey, ...rest] = trimmed.split('=')
      if (envKey.trim()) {
        envMap[envKey.trim()] = rest.join('=').trim()
      }
    })

    try {
      await onSave(server?.key || null, {
        key: key.trim(),
        command: command.trim(),
        args: args.split('\n').map((value) => value.trim()).filter(Boolean),
        env: envMap,
        cwd: cwd.trim() || undefined,
      })
    } catch (error) {
      alert('保存 Local MCP server 失败: ' + (error as Error).message)
    }
  }

  return (
    <div className="mac-modal-overlay" onClick={onCancel}>
      <div className="mac-modal" onClick={(event) => event.stopPropagation()}>
        <h3 className="mac-modal-title">{server ? '编辑 Local MCP server' : '添加 Local MCP server'}</h3>

        <div className="mac-form-row">
          <label>Server Key</label>
          <input
            className="mac-input"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            placeholder="例如：filesystem"
          />
        </div>

        <div className="mac-form-row">
          <label>Command</label>
          <input
            className="mac-input"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            placeholder="例如：npx"
          />
        </div>

        <div className="mac-form-row">
          <label>Args（每行一个）</label>
          <textarea
            className="mac-textarea"
            rows={5}
            value={args}
            onChange={(event) => setArgs(event.target.value)}
            placeholder="-y&#10;@modelcontextprotocol/server-filesystem&#10;/tmp"
          />
        </div>

        <div className="mac-form-row">
          <label>Env（KEY=VALUE，每行一个）</label>
          <textarea
            className="mac-textarea"
            rows={4}
            value={env}
            onChange={(event) => setEnv(event.target.value)}
            placeholder="API_KEY=xxx&#10;DEBUG=true"
          />
        </div>

        <div className="mac-form-row">
          <label>CWD（可选）</label>
          <input
            className="mac-input"
            value={cwd}
            onChange={(event) => setCwd(event.target.value)}
            placeholder="/absolute/path/to/project"
          />
        </div>

        <div className="mac-hint">
          保存后会直接写入 Claude 3p 的 <code>mcpServers</code>。修改后请完全退出并重启 Claude 3p。
        </div>

        <div className="mac-modal-footer">
          <button className="mac-btn mac-btn-secondary" onClick={onCancel}>取消</button>
          <button className="mac-btn mac-btn-primary" onClick={handleSave}>保存</button>
        </div>
      </div>
    </div>
  )
}
