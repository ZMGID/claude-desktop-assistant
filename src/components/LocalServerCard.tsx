import type { LocalMcpServerConfig } from '../types/app'

interface LocalServerCardProps {
  server: LocalMcpServerConfig
  onEdit: () => void
  onRemove: () => void
}

export default function LocalServerCard({ server, onEdit, onRemove }: LocalServerCardProps) {
  return (
    <div className="mac-card">
      <div className="mac-card-header">
        <div className="mac-card-title">
          {server.key}
          <span className="mac-badge mac-badge-green">LOCAL MCP</span>
        </div>
        <div className="mac-actions">
          <button className="mac-btn mac-btn-secondary" onClick={onEdit}>编辑</button>
          <button className="mac-btn mac-btn-danger" onClick={onRemove}>删除</button>
        </div>
      </div>

      <div className="mac-card-body">
        <div>
          <strong>命令：</strong>
          {server.command}
        </div>
        {server.args.length > 0 && (
          <div style={{ marginTop: 6 }}>
            <strong>参数：</strong>
            {server.args.join(' ')}
          </div>
        )}
        {server.cwd && (
          <div style={{ marginTop: 6 }}>
            <strong>CWD：</strong>
            {server.cwd}
          </div>
        )}
        <div style={{ marginTop: 6 }}>
          <strong>环境变量：</strong>
          {Object.keys(server.env).length} 项
        </div>
      </div>
    </div>
  )
}
