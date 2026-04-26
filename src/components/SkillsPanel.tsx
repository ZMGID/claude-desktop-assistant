import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import ConfirmDialog from './ConfirmDialog'
import SkillEditor from './SkillEditor'
import type { EditablePersonalSkill, SkillDetail, SkillGroup, SkillIssue, SkillsOverview, SkillSummary } from '../types/app'

const EMPTY_OVERVIEW: SkillsOverview = {
  personalRoot: '',
  pluginsRoot: '',
  claude3pRoot: '',
  personalSkills: [],
  pluginGroups: [],
  claude3pGroups: [],
  issues: [],
}

export default function SkillsPanel() {
  const [overview, setOverview] = useState<SkillsOverview>(EMPTY_OVERVIEW)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeDetail, setActiveDetail] = useState<SkillDetail | null>(null)
  const [loadingSkillId, setLoadingSkillId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<SkillSummary | null>(null)
  const [removing, setRemoving] = useState(false)

  const loadOverview = async (mode: 'initial' | 'refresh' = 'refresh') => {
    if (mode === 'initial') {
      setLoading(true)
    } else {
      setRefreshing(true)
    }

    try {
      const result = await invoke<SkillsOverview>('get_skills_overview')
      setOverview(result)
      setError(null)
    } catch (fetchError) {
      setError((fetchError as Error).message)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadOverview('initial')
  }, [])

  const personalIssues = useMemo(
    () => overview.issues.filter((issue) => issue.source === 'personal'),
    [overview.issues]
  )
  const pluginIssues = useMemo(
    () => overview.issues.filter((issue) => issue.source === 'plugin'),
    [overview.issues]
  )
  const runtimeIssues = useMemo(
    () => overview.issues.filter((issue) => issue.source === 'claude3p_runtime'),
    [overview.issues]
  )

  const openSkill = async (summary: SkillSummary) => {
    setLoadingSkillId(summary.id)
    try {
      const detail = await invoke<SkillDetail>('get_skill_detail', { skillId: summary.id })
      setActiveDetail(detail)
    } catch (fetchError) {
      alert('读取 skill 详情失败: ' + (fetchError as Error).message)
    } finally {
      setLoadingSkillId(null)
    }
  }

  const openNewSkill = () => {
    setActiveDetail({
      id: 'new-skill',
      slug: '',
      name: 'New Skill',
      source: 'personal',
      readOnly: false,
      rootPath: overview.personalRoot,
      skillPath: '',
      warnings: [],
      files: [
        {
          path: 'SKILL.md',
          content: defaultSkillTemplate('new-skill'),
          editable: true,
          binary: false,
        },
      ],
    })
  }

  const saveSkill = async (skill: EditablePersonalSkill) => {
    if (!activeDetail) return

    setSaving(true)
    try {
      await invoke('upsert_personal_skill', {
        previousSlug: activeDetail.id === 'new-skill' ? null : activeDetail.slug,
        skill,
      })
      setActiveDetail(null)
      await loadOverview()
    } finally {
      setSaving(false)
    }
  }

  const removeSkill = async () => {
    if (!pendingDelete) return

    setRemoving(true)
    try {
      await invoke('remove_personal_skill', { slug: pendingDelete.slug })
      setPendingDelete(null)
      await loadOverview()
    } catch (removeError) {
      alert('删除 skill 失败: ' + (removeError as Error).message)
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div>
      <div className="mac-page-header">
        <div>
          <h2 className="mac-page-title">Skill 管理</h2>
          <div className="mac-page-subtitle">Personal Skills 可编辑；插件与 Claude 3p Runtime Skills 只读展示。</div>
        </div>
        <div className="mac-actions">
          <button className="mac-btn mac-btn-secondary" onClick={() => void loadOverview()} disabled={loading || refreshing}>
            {refreshing ? '刷新中...' : '手动刷新'}
          </button>
        </div>
      </div>

      <div className="mac-card">
        <div className="mac-card-body">
          <div><strong>Personal root：</strong><code>{overview.personalRoot || '~/.claude/skills'}</code></div>
          <div style={{ marginTop: 6 }}><strong>Plugins root：</strong><code>{overview.pluginsRoot || '~/.claude/plugins'}</code></div>
          <div style={{ marginTop: 6 }}><strong>Claude 3p root：</strong><code>{overview.claude3pRoot || '~/Library/Application Support/Claude-3p'}</code></div>
          <div className="mac-hint">只有 Personal Skills 会被这个应用直接写入；其余来源仅用于查看和对照。</div>
        </div>
      </div>

      {error && (
        <div className="mac-error-state" style={{ marginBottom: 12 }}>
          Skills 读取失败：{error}
        </div>
      )}

      {loading ? (
        <div className="mac-loading-state" style={{ paddingTop: 48 }}>
          <div className="mac-spinner" />
          <div className="mac-loading-text">正在扫描 skills...</div>
        </div>
      ) : (
        <div className="mac-skills-stack">
          <section className="mac-section">
            <div className="mac-split-header">
              <div>
                <div className="mac-section-title">Personal Skills</div>
                <div className="mac-hint">这些 skills 来自你的 <code>~/.claude/skills</code>，支持新增、编辑和删除。</div>
              </div>
              <button className="mac-btn mac-btn-primary" onClick={openNewSkill}>+ 添加 Personal Skill</button>
            </div>

            <IssueList issues={personalIssues} />

            {overview.personalSkills.length === 0 ? (
              <div className="mac-empty">
                <div>暂无 Personal Skills</div>
                <div style={{ fontSize: 12, marginTop: 4 }}>点击右侧按钮创建一个新的 skill 目录。</div>
              </div>
            ) : (
              overview.personalSkills.map((skill) => (
                <SkillCard
                  key={skill.id}
                  skill={skill}
                  loading={loadingSkillId === skill.id}
                  primaryLabel="查看 / 编辑"
                  onPrimary={() => void openSkill(skill)}
                  onSecondary={() => setPendingDelete(skill)}
                />
              ))
            )}
          </section>

          <GroupedSkillsSection
            title="Installed Plugin Skills"
            hint="这些 skills 来自已安装插件的 skills 目录，供只读查看。"
            groups={overview.pluginGroups}
            issues={pluginIssues}
            loadingSkillId={loadingSkillId}
            onOpen={openSkill}
            emptyLabel="暂无 Installed Plugin Skills"
          />

          <GroupedSkillsSection
            title="Claude 3p Runtime Skills"
            hint="这些 skills 是 Claude 3p 运行时插件目录中的副本，只读展示，方便对照。"
            groups={overview.claude3pGroups}
            issues={runtimeIssues}
            loadingSkillId={loadingSkillId}
            onOpen={openSkill}
            emptyLabel="暂无 Claude 3p Runtime Skills"
          />
        </div>
      )}

      {activeDetail && (
        <SkillEditor
          detail={activeDetail}
          saving={saving}
          onSave={saveSkill}
          onClose={() => setActiveDetail(null)}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="删除 Personal Skill"
          message={
            <>
              确定要删除 <strong style={{ color: 'var(--mac-text-primary)' }}>{pendingDelete.slug}</strong> 吗？
              这会删除对应的整个 skill 目录。
            </>
          }
          confirmLabel="确认删除"
          confirmTone="danger"
          loading={removing}
          onConfirm={() => void removeSkill()}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  )
}

function GroupedSkillsSection({
  title,
  hint,
  groups,
  issues,
  loadingSkillId,
  onOpen,
  emptyLabel,
}: {
  title: string
  hint: string
  groups: SkillGroup[]
  issues: SkillIssue[]
  loadingSkillId: string | null
  onOpen: (skill: SkillSummary) => Promise<void>
  emptyLabel: string
}) {
  return (
    <section className="mac-section">
      <div className="mac-section-title">{title}</div>
      <div className="mac-hint" style={{ marginBottom: 12 }}>{hint}</div>

      <IssueList issues={issues} />

      {groups.length === 0 ? (
        <div className="mac-empty">
          <div>{emptyLabel}</div>
        </div>
      ) : (
        groups.map((group) => (
          <div key={group.id} className="mac-skill-group">
            <div className="mac-skill-group-header">
              <div>
                <div className="mac-skill-group-title">{group.name}</div>
                {group.description && <div className="mac-hint">{group.description}</div>}
              </div>
              <span className="mac-badge mac-badge-gray">{group.skills.length} 个 skills</span>
            </div>

            {group.skills.map((skill) => (
              <SkillCard
                key={skill.id}
                skill={skill}
                loading={loadingSkillId === skill.id}
                primaryLabel="查看"
                onPrimary={() => void onOpen(skill)}
              />
            ))}
          </div>
        ))
      )}
    </section>
  )
}

function SkillCard({
  skill,
  loading,
  primaryLabel,
  onPrimary,
  onSecondary,
}: {
  skill: SkillSummary
  loading: boolean
  primaryLabel: string
  onPrimary: () => void
  onSecondary?: () => void
}) {
  return (
    <div className="mac-card">
      <div className="mac-card-header">
        <div className="mac-card-title">
          <span>{skill.name}</span>
          <span className="mac-badge mac-badge-blue">{sourceLabel(skill.source)}</span>
        </div>
        <div className="mac-actions">
          <button className="mac-btn mac-btn-secondary" onClick={onPrimary} disabled={loading}>
            {loading ? '加载中...' : primaryLabel}
          </button>
          {onSecondary && (
            <button className="mac-btn mac-btn-danger" onClick={onSecondary}>删除</button>
          )}
        </div>
      </div>

      <div className="mac-card-body">
        <div className="mac-skill-card-meta">
          <div><strong>Slug：</strong>{skill.slug}</div>
          <div><strong>文件数：</strong>{skill.fileCount}</div>
          <div><strong>更新时间：</strong>{skill.updatedAt ? formatTimestamp(skill.updatedAt) : '未知'}</div>
        </div>
        {skill.description && <div style={{ marginTop: 8 }}>{skill.description}</div>}
        <div style={{ marginTop: 8 }}>
          <strong>目录：</strong>
          <code>{skill.skillPath}</code>
        </div>
        {skill.warnings.length > 0 && (
          <div className="mac-hint" style={{ marginTop: 8 }}>
            {skill.warnings.join('；')}
          </div>
        )}
      </div>
    </div>
  )
}

function IssueList({ issues }: { issues: SkillIssue[] }) {
  if (issues.length === 0) return null

  return (
    <div className="mac-skill-issues">
      {issues.map((issue) => (
        <div key={issue.id} className="mac-error-state">
          <strong>{issue.title}</strong>
          <div>{issue.message}</div>
          <div style={{ marginTop: 4 }}>
            <code>{issue.path}</code>
          </div>
        </div>
      ))}
    </div>
  )
}

function defaultSkillTemplate(slug: string) {
  return `---
name: ${slug}
description: "Describe what this skill helps Claude accomplish."
---

# ${slug}

Describe when this skill should be used and the steps Claude should follow.`
}

function sourceLabel(source: SkillSummary['source']) {
  switch (source) {
    case 'personal':
      return 'Personal'
    case 'plugin':
      return 'Plugin'
    case 'claude3p_runtime':
      return 'Claude 3p'
    default:
      return source
  }
}

function formatTimestamp(value: string) {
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
