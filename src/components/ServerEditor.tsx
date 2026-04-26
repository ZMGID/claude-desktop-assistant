import { useState, useEffect } from 'react'
import type { McpServerConfig } from '../types/app'

interface ServerEditorProps {
  server: McpServerConfig | null
  mode: 'individual' | 'gateway'
  onSave: (config: McpServerConfig) => void
  onCancel: () => void
}

interface Preset {
  name: string
  icon: string
  description: string
  transport: McpServerConfig['transport']
}

const PRESETS: Preset[] = [
  {
    name: '文件系统',
    icon: '📁',
    description: '读写本地文件',
    transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'], env: {} },
  },
  {
    name: 'GitHub',
    icon: '🐙',
    description: '查询仓库、Issue、PR',
    transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: '' } },
  },
  {
    name: 'Fetch',
    icon: '🌐',
    description: 'HTTP 请求工具',
    transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-fetch'], env: {} },
  },
  {
    name: 'SQLite',
    icon: '🗄️',
    description: 'SQLite 数据库查询',
    transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sqlite', '/tmp/data.db'], env: {} },
  },
  {
    name: 'Puppeteer',
    icon: '🎭',
    description: '浏览器自动化',
    transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-puppeteer'], env: {} },
  },
  {
    name: 'Brave Search',
    icon: '🔍',
    description: 'Brave 搜索引擎',
    transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-brave-search'], env: { BRAVE_API_KEY: '' } },
  },
]

export default function ServerEditor({ server, mode: appMode, onSave, onCancel }: ServerEditorProps) {
  const [mode, setMode] = useState<'preset' | 'json' | 'manual'>('preset')
  const [name, setName] = useState(server?.name || '')
  const [type, setType] = useState<'stdio' | 'sse'>(server?.transport.type || 'stdio')
  const [port, setPort] = useState<string>(server?.assigned_port?.toString() || '')
  const [command, setCommand] = useState(
    server?.transport.type === 'stdio' ? server.transport.command : 'npx'
  )
  const [args, setArgs] = useState(
    server?.transport.type === 'stdio'
      ? server.transport.args.join('\n')
      : '-y\n@modelcontextprotocol/server-filesystem\n/tmp'
  )
  const [env, setEnv] = useState(
    server?.transport.type === 'stdio'
      ? Object.entries(server.transport.env).map(([k, v]) => `${k}=${v}`).join('\n')
      : ''
  )
  const [url, setUrl] = useState(server?.transport.type === 'sse' ? server.transport.url : '')
  const [headers, setHeaders] = useState(
    server?.transport.type === 'sse'
      ? Object.entries(server.transport.headers).map(([k, v]) => `${k}: ${v}`).join('\n')
      : ''
  )
  const [jsonInput, setJsonInput] = useState('')
  const [jsonError, setJsonError] = useState('')

  useEffect(() => {
    if (server) {
      setMode('manual')
    }
  }, [server])

  useEffect(() => {
    setName(server?.name || '')
    setType(server?.transport.type || 'stdio')
    setPort(server?.assigned_port?.toString() || '')
    if (server?.transport.type === 'stdio') {
      setCommand(server.transport.command)
      setArgs(server.transport.args.join('\n'))
      setEnv(Object.entries(server.transport.env).map(([k, v]) => `${k}=${v}`).join('\n'))
    } else if (server?.transport.type === 'sse') {
      setUrl(server.transport.url)
      setHeaders(Object.entries(server.transport.headers).map(([k, v]) => `${k}: ${v}`).join('\n'))
    }
  }, [server])

  const applyPreset = (preset: Preset) => {
    setName(preset.name)
    setType(preset.transport.type)
    if (preset.transport.type === 'stdio') {
      setCommand(preset.transport.command)
      setArgs(preset.transport.args.join('\n'))
      setEnv(Object.entries(preset.transport.env).map(([k, v]) => `${k}=${v}`).join('\n'))
    } else {
      setUrl(preset.transport.url)
      setHeaders(Object.entries(preset.transport.headers).map(([k, v]) => `${k}: ${v}`).join('\n'))
    }
    setMode('manual')
  }

  const parseJson = () => {
    setJsonError('')
    try {
      const data = JSON.parse(jsonInput)

      // Try standard MCP format: { command, args, env }
      if (typeof data.command === 'string' && Array.isArray(data.args)) {
        setName(data.name || '导入的服务器')
        setType('stdio')
        setCommand(data.command)
        setArgs(data.args.join('\n'))
        setEnv(
          Object.entries(data.env || {})
            .map(([k, v]) => `${k}=${v}`)
            .join('\n')
        )
        setMode('manual')
        return
      }

      // Try our internal format: McpServerConfig
      if (data.transport) {
        setName(data.name || '导入的服务器')
        setType(data.transport.type)
        if (data.transport.type === 'stdio') {
          setCommand(data.transport.command)
          setArgs(data.transport.args.join('\n'))
          setEnv(
            Object.entries(data.transport.env || {})
              .map(([k, v]) => `${k}=${v}`)
              .join('\n')
          )
        } else {
          setUrl(data.transport.url)
          setHeaders(
            Object.entries(data.transport.headers || {})
              .map(([k, v]) => `${k}: ${v}`)
              .join('\n')
          )
        }
        setMode('manual')
        return
      }

      // Try SSE format: { url, headers }
      if (typeof data.url === 'string') {
        setName(data.name || '导入的服务器')
        setType('sse')
        setUrl(data.url)
        setHeaders(
          Object.entries(data.headers || {})
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n')
        )
        setMode('manual')
        return
      }

      setJsonError('无法识别 JSON 格式。支持的格式：本地 stdio 对象、内部配置格式、或 SSE URL 对象')
    } catch (e) {
      setJsonError('JSON 解析失败: ' + (e as Error).message)
    }
  }

  const handleSave = () => {
    const id = server?.id || crypto.randomUUID()
    const envMap: Record<string, string> = {}
    env.split('\n').forEach((line) => {
      const [k, ...v] = line.split('=')
      if (k) envMap[k.trim()] = v.join('=').trim()
    })
    const headersMap: Record<string, string> = {}
    headers.split('\n').forEach((line) => {
      const [k, ...v] = line.split(':')
      if (k) headersMap[k.trim()] = v.join(':').trim()
    })

    const portNum = port.trim() ? parseInt(port.trim(), 10) : undefined

    const config: McpServerConfig = {
      id,
      name: name || '未命名服务器',
      enabled: true,
      transport:
        type === 'stdio'
          ? { type: 'stdio', command, args: args.split('\n').filter(Boolean), env: envMap }
          : { type: 'sse', url, headers: headersMap },
      tool_policy: server?.tool_policy || {},
      assigned_port: portNum && !isNaN(portNum) ? portNum : undefined,
    }
    onSave(config)
  }

  return (
    <div className="mac-modal-overlay" onClick={onCancel}>
      <div className="mac-modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="mac-modal-title">{server ? '编辑服务器' : '添加服务器'}</h3>

        {!server && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <button className={`mac-btn ${mode === 'preset' ? 'mac-btn-primary' : 'mac-btn-secondary'}`} onClick={() => setMode('preset')}>
              快速配置
            </button>
            <button className={`mac-btn ${mode === 'json' ? 'mac-btn-primary' : 'mac-btn-secondary'}`} onClick={() => setMode('json')}>
              导入 JSON
            </button>
            <button className={`mac-btn ${mode === 'manual' ? 'mac-btn-primary' : 'mac-btn-secondary'}`} onClick={() => setMode('manual')}>
              手动填写
            </button>
          </div>
        )}

        {mode === 'preset' && !server && (
          <div>
            <p style={{ fontSize: 12, color: 'var(--mac-text-secondary)', marginBottom: 12 }}>
              选择一个预设模板，将自动填充配置信息：
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {PRESETS.map((preset) => (
                <div
                  key={preset.name}
                  className="mac-card"
                  style={{ cursor: 'pointer', padding: 12, marginBottom: 0 }}
                  onClick={() => applyPreset(preset)}
                >
                  <div style={{ fontSize: 20, marginBottom: 4 }}>{preset.icon}</div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{preset.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--mac-text-secondary)', marginTop: 2 }}>{preset.description}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {mode === 'json' && !server && (
          <div>
            <p style={{ fontSize: 12, color: 'var(--mac-text-secondary)', marginBottom: 12 }}>
              粘贴 JSON 配置，支持本地 stdio 对象、内部配置格式或 SSE URL 对象：
            </p>
            <textarea
              className="mac-textarea"
              rows={8}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder={`示例：\n{\n  "command": "npx",\n  "args": ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],\n  "env": {}\n}`}
            />
            {jsonError && (
              <div style={{ color: 'var(--mac-danger)', fontSize: 12, marginTop: 8 }}>{jsonError}</div>
            )}
            <div style={{ marginTop: 12 }}>
              <button className="mac-btn mac-btn-primary" onClick={parseJson}>
                解析 JSON
              </button>
            </div>
          </div>
        )}

        {mode === 'manual' && (
          <>
            <div className="mac-form-row">
              <label>名称</label>
              <input className="mac-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：文件系统 MCP" />
            </div>

            <div className="mac-form-row">
              <label>连接类型</label>
              <select className="mac-select" value={type} onChange={(e) => setType(e.target.value as 'stdio' | 'sse')}>
                <option value="stdio">STDIO（本地命令）</option>
                <option value="sse">SSE（远程 URL）</option>
              </select>
            </div>

            {appMode === 'individual' && (
              <div className="mac-form-row">
                <label>代理端口（留空则自动分配）</label>
                <input
                  className="mac-input"
                  type="number"
                  min={1024}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder="例如：3001"
                />
                <div className="mac-hint" style={{ marginTop: 4 }}>
                  指定本地 HTTPS 代理监听的端口。留空时自动分配可用端口。
                </div>
              </div>
            )}

            {type === 'stdio' ? (
              <>
                <div className="mac-form-row">
                  <label>命令</label>
                  <input className="mac-input" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="例如：npx" />
                </div>
                <div className="mac-form-row">
                  <label>参数（每行一个）</label>
                  <textarea className="mac-textarea" rows={4} value={args} onChange={(e) => setArgs(e.target.value)} />
                </div>
                <div className="mac-form-row">
                  <label>环境变量（KEY=VALUE，每行一个）</label>
                  <textarea className="mac-textarea" rows={3} value={env} onChange={(e) => setEnv(e.target.value)} placeholder="API_KEY=xxx&#10;DEBUG=true" />
                </div>
              </>
            ) : (
              <>
                <div className="mac-form-row">
                  <label>URL</label>
                  <input className="mac-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/sse" />
                </div>
                <div className="mac-form-row">
                  <label>请求头（Key: Value，每行一个）</label>
                  <textarea className="mac-textarea" rows={3} value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder="Authorization: Bearer xxx&#10;X-Custom: value" />
                </div>
              </>
            )}
          </>
        )}

        <div className="mac-modal-footer">
          <button className="mac-btn mac-btn-secondary" onClick={onCancel}>取消</button>
          <button className="mac-btn mac-btn-primary" onClick={handleSave}>保存</button>
        </div>
      </div>
    </div>
  )
}
