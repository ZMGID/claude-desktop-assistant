import type { ReactNode } from 'react'

interface ConfirmDialogProps {
  title: string
  message: ReactNode
  confirmLabel: string
  cancelLabel?: string
  confirmTone?: 'primary' | 'danger'
  loading?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = '取消',
  confirmTone = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const confirmClassName = confirmTone === 'danger' ? 'mac-btn mac-btn-danger' : 'mac-btn mac-btn-primary'

  return (
    <div
      className="mac-modal-overlay"
      onClick={() => {
        if (!loading) {
          onCancel()
        }
      }}
    >
      <div className="mac-modal" onClick={(event) => event.stopPropagation()}>
        <h3 className="mac-modal-title">{title}</h3>
        <div style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--mac-text-secondary)' }}>{message}</div>
        <div className="mac-modal-footer">
          <button className="mac-btn mac-btn-secondary" onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </button>
          <button className={confirmClassName} onClick={onConfirm} disabled={loading}>
            {loading ? '处理中...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
