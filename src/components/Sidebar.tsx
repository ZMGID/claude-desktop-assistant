import type { ReactElement } from 'react'
import brandIcon from '../assets/claude-desktop-assistant-sidebar.png'
import type { AppTab } from '../types/app'

interface SidebarProps {
  activeTab: AppTab
  onTabChange: (tab: AppTab) => void
}

type SidebarIconProps = {
  className?: string
}

type SidebarTab = {
  id: AppTab
  label: string
  detail: string
  Icon: ({ className }: SidebarIconProps) => ReactElement
}

function ServersIcon({ className }: SidebarIconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3.75" y="4.75" width="16.5" height="10.5" rx="2.5" />
      <path d="M9 19.25h6" strokeLinecap="round" />
      <path d="M12 15.5v3.75" strokeLinecap="round" />
    </svg>
  )
}

function StatsIcon({ className }: SidebarIconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M4.75 19.25h14.5" strokeLinecap="round" />
      <path d="M7.5 17V10.75" strokeLinecap="round" />
      <path d="M12 17V6.75" strokeLinecap="round" />
      <path d="M16.5 17V12.25" strokeLinecap="round" />
    </svg>
  )
}

function SkillsIcon({ className }: SidebarIconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M7.5 5.75h9a1.75 1.75 0 0 1 1.75 1.75v9a1.75 1.75 0 0 1-1.75 1.75h-9A1.75 1.75 0 0 1 5.75 16.5v-9A1.75 1.75 0 0 1 7.5 5.75Z" />
      <path d="M9.25 9.25h5.5" strokeLinecap="round" />
      <path d="M9.25 12h5.5" strokeLinecap="round" />
      <path d="M9.25 14.75h3.25" strokeLinecap="round" />
    </svg>
  )
}

function SettingsIcon({ className }: SidebarIconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path
        d="M12 7.75a4.25 4.25 0 1 1 0 8.5a4.25 4.25 0 0 1 0-8.5Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 13.2v-2.4l-2-.55a5.84 5.84 0 0 0-.48-1.18l1.08-1.77l-1.7-1.7l-1.77 1.08c-.38-.2-.78-.36-1.18-.48L12.4 4h-2.8l-.55 2c-.4.12-.8.28-1.18.48L6.1 5.4L4.4 7.1l1.08 1.77c-.2.38-.36.78-.48 1.18l-2 .55v2.8l2 .55c.12.4.28.8.48 1.18L4.4 16.9l1.7 1.7l1.77-1.08c.38.2.78.36 1.18.48l.55 2h2.8l.55-2c.4-.12.8-.28 1.18-.48l1.77 1.08l1.7-1.7l-1.08-1.77c.2-.38.36-.78.48-1.18l2-.55Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ConfigIcon({ className }: SidebarIconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M7.25 4.75h7.5l3.25 3.25v10a1.75 1.75 0 0 1-1.75 1.75h-9.5A1.75 1.75 0 0 1 5 18V6.5a1.75 1.75 0 0 1 1.75-1.75Z" />
      <path d="M14.75 4.75V8h3.25" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 11.25h7" strokeLinecap="round" />
      <path d="M8.5 14.25h7" strokeLinecap="round" />
    </svg>
  )
}

const tabs: SidebarTab[] = [
  { id: 'servers', label: '服务器', detail: '代理与 Local MCP', Icon: ServersIcon },
  { id: 'skills', label: 'Skills', detail: '自定义与内置技能', Icon: SkillsIcon },
  { id: 'stats', label: '统计', detail: '工具调用概览', Icon: StatsIcon },
  { id: 'settings', label: '设置', detail: '应用偏好与行为', Icon: SettingsIcon },
  { id: 'mobileconfig', label: '配置', detail: 'Claude 3p 文件', Icon: ConfigIcon },
]

export default function Sidebar({ activeTab, onTabChange }: SidebarProps) {
  return (
    <aside className="mac-sidebar">
      <div className="mac-sidebar-brand" data-tauri-drag-region>
        <img
          src={brandIcon}
          alt=""
          className="mac-sidebar-brand-mark"
          width={40}
          height={40}
        />
        <div className="mac-sidebar-brand-copy">
          <div className="mac-sidebar-brand-title">Claude Desktop Assistant</div>
          <div className="mac-sidebar-brand-subtitle">Proxy + Local MCP</div>
        </div>
      </div>

      <div className="mac-sidebar-section-label">导航</div>

      <nav className="mac-sidebar-nav" aria-label="主导航">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`mac-sidebar-item ${activeTab === tab.id ? 'active' : ''}`}
            onClick={() => onTabChange(tab.id)}
          >
            <span className="mac-sidebar-item-icon" aria-hidden="true">
              <tab.Icon className="mac-sidebar-item-glyph" />
            </span>
            <span className="mac-sidebar-item-copy">
              <span className="mac-sidebar-item-label">{tab.label}</span>
              <span className="mac-sidebar-item-meta">{tab.detail}</span>
            </span>
          </button>
        ))}
      </nav>

      <div className="mac-sidebar-drag-fill" data-tauri-drag-region aria-hidden="true" />
    </aside>
  )
}
