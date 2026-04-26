import { useEffect, useMemo, useState } from 'react'
import type { EditablePersonalSkill, SkillDetail, SkillFileEntry } from '../types/app'

interface SkillEditorProps {
  detail: SkillDetail
  saving: boolean
  onSave: (skill: EditablePersonalSkill) => Promise<void> | void
  onClose: () => void
}

export default function SkillEditor({ detail, saving, onSave, onClose }: SkillEditorProps) {
  const [slug, setSlug] = useState(detail.slug)
  const [files, setFiles] = useState<SkillFileEntry[]>(detail.files)
  const [selectedPath, setSelectedPath] = useState(detail.files[0]?.path || '')
  const [newFilePath, setNewFilePath] = useState('')

  useEffect(() => {
    setSlug(detail.slug)
    setFiles(detail.files)
    setSelectedPath(detail.files[0]?.path || '')
    setNewFilePath('')
  }, [detail])

  const selectedFile = useMemo(
    () => files.find((file) => file.path === selectedPath) || files[0] || null,
    [files, selectedPath]
  )

  const readOnly = detail.readOnly

  const addFile = () => {
    const nextPath = newFilePath.trim()
    if (!nextPath) return

    if (files.some((file) => file.path === nextPath)) {
      alert('文件路径已存在：' + nextPath)
      return
    }

    const nextFile: SkillFileEntry = {
      path: nextPath,
      content: '',
      editable: true,
      binary: false,
    }

    const nextFiles = [...files, nextFile].sort(compareFiles)
    setFiles(nextFiles)
    setSelectedPath(nextPath)
    setNewFilePath('')
  }

  const removeSelectedFile = () => {
    if (!selectedFile) return
    const nextFiles = files.filter((file) => file.path !== selectedFile.path)
    setFiles(nextFiles)
    setSelectedPath(nextFiles[0]?.path || '')
  }

  const updateSelectedContent = (content: string) => {
    if (!selectedFile) return

    setFiles((current) =>
      current.map((file) =>
        file.path === selectedFile.path
          ? {
              ...file,
              content,
            }
          : file
      )
    )
  }

  const save = async () => {
    const editableFiles = files
      .filter((file) => !file.binary)
      .map((file) => ({
        path: file.path,
        content: file.content ?? '',
      }))

    try {
      await onSave({
        slug,
        files: editableFiles,
      })
    } catch (error) {
      alert('保存 skill 失败: ' + (error as Error).message)
    }
  }

  return (
    <div className="mac-modal-overlay" onClick={onClose}>
      <div className="mac-modal mac-skill-editor" onClick={(event) => event.stopPropagation()}>
        <div className="mac-skill-editor-header">
          <div>
            <h3 className="mac-modal-title" style={{ marginBottom: 8 }}>
              {readOnly ? '查看 Skill' : detail.id === 'new-skill' ? '添加 Personal Skill' : '编辑 Personal Skill'}
            </h3>
            <div className="mac-hint">
              保存后请完全退出并重启 Claude / Claude 3p，确保 skill 重新加载。
            </div>
          </div>
          <div className="mac-skill-editor-badges">
            <span className="mac-badge mac-badge-blue">{sourceLabel(detail.source)}</span>
            {readOnly && <span className="mac-badge mac-badge-gray">只读</span>}
          </div>
        </div>

        <div className="mac-form-row">
          <label>Skill Slug</label>
          <input
            className="mac-input"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            disabled={readOnly}
            placeholder="例如：release-checklist"
          />
        </div>

        <div className="mac-skill-editor-meta">
          <div>
            <strong>目录：</strong>
            <code>{detail.skillPath || '新建 skill'}</code>
          </div>
          {detail.groupName && (
            <div>
              <strong>分组：</strong>
              {detail.groupName}
            </div>
          )}
        </div>

        {detail.warnings.length > 0 && (
          <div className="mac-error-state">
            {detail.warnings.map((warning) => (
              <div key={warning}>{warning}</div>
            ))}
          </div>
        )}

        <div className="mac-skill-editor-body">
          <div className="mac-skill-file-sidebar">
            <div className="mac-skill-file-sidebar-header">文件</div>
            <div className="mac-skill-file-list">
              {files.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  className={`mac-skill-file-item ${selectedFile?.path === file.path ? 'active' : ''}`}
                  onClick={() => setSelectedPath(file.path)}
                >
                  <span>{file.path}</span>
                  {file.binary && <span className="mac-badge mac-badge-gray">二进制</span>}
                </button>
              ))}
            </div>

            {!readOnly && (
              <div className="mac-skill-file-create">
                <input
                  className="mac-input"
                  value={newFilePath}
                  onChange={(event) => setNewFilePath(event.target.value)}
                  placeholder="references/notes.md"
                />
                <button className="mac-btn mac-btn-secondary" onClick={addFile}>添加文件</button>
              </div>
            )}
          </div>

          <div className="mac-skill-file-editor">
            {selectedFile ? (
              <>
                <div className="mac-skill-file-toolbar">
                  <div className="mac-skill-file-path">{selectedFile.path}</div>
                  {!readOnly && (
                    <button className="mac-btn mac-btn-danger" onClick={removeSelectedFile}>
                      删除文件
                    </button>
                  )}
                </div>

                {selectedFile.binary ? (
                  <div className="mac-empty" style={{ padding: 24 }}>
                    这是一个非 UTF-8 文件，只会保留展示，不支持在这里编辑。
                  </div>
                ) : (
                  <textarea
                    className="mac-textarea mac-skill-textarea"
                    value={selectedFile.content ?? ''}
                    onChange={(event) => updateSelectedContent(event.target.value)}
                    disabled={readOnly || !selectedFile.editable}
                  />
                )}
              </>
            ) : (
              <div className="mac-empty" style={{ padding: 24 }}>
                这个 skill 里还没有可展示的文件。
              </div>
            )}
          </div>
        </div>

        <div className="mac-modal-footer">
          <button className="mac-btn mac-btn-secondary" onClick={onClose}>关闭</button>
          {!readOnly && (
            <button className="mac-btn mac-btn-primary" onClick={() => void save()} disabled={saving}>
              {saving ? '保存中...' : '保存 Skill'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function sourceLabel(source: SkillDetail['source']) {
  switch (source) {
    case 'personal':
      return 'Personal Skill'
    case 'plugin':
      return 'Plugin Skill'
    case 'claude3p_runtime':
      return 'Claude 3p Runtime'
    default:
      return source
  }
}

function compareFiles(left: SkillFileEntry, right: SkillFileEntry) {
  const leftIsRootSkill = left.path === 'SKILL.md'
  const rightIsRootSkill = right.path === 'SKILL.md'

  if (leftIsRootSkill && !rightIsRootSkill) return -1
  if (!leftIsRootSkill && rightIsRootSkill) return 1
  return left.path.localeCompare(right.path)
}
