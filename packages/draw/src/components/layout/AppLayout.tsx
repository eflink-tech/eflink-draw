// src/components/layout/AppLayout.tsx
import type { ReactNode } from 'react'
import { Shrink } from 'lucide-react'
import { useI18n } from '@eflink-tech/office-kit'
import { useUIStore } from '@/store/uiStore'
import { RightToolbar } from './RightToolbar'
import { ContextMenu } from '@/components/menus/ContextMenu'
import { useContextMenu } from '@/components/menus/useContextMenu'
import { PageTabs } from './PageTabs'

interface AppLayoutProps {
  topBar: ReactNode
  leftPanel: ReactNode
  canvas: ReactNode
  rightPanel: ReactNode
  bottomBar: ReactNode
  aiPanel?: ReactNode
  /** 嵌入式：占满父容器而不是整个视口（宿主可把编辑器放进弹窗/面板） */
  contained?: boolean
}

/**
 * 主布局容器：TopBar + 中间三栏 + BottomBar
 * 中间区域从左到右：左面板 → 画布 → 属性面板(260px) → AI 面板(380px) → 竖排工具栏(40px)
 */
export function AppLayout({ topBar, leftPanel, canvas, rightPanel, bottomBar, aiPanel, contained = false }: AppLayoutProps) {
  const rootClass = contained
    ? 'flex flex-col h-full w-full overflow-hidden bg-[#f5f5f5]'
    : 'flex flex-col h-screen w-screen overflow-hidden bg-[#f5f5f5]'
  const { t } = useI18n()
  const leftVisible = useUIStore((s) => s.leftPanelVisible)
  const rightVisible = useUIStore((s) => s.rightPanelVisible)
  const aiVisible = useUIStore((s) => s.aiPanelVisible)
  const focusMode = useUIStore((s) => s.focusMode)
  const setFocusMode = useUIStore((s) => s.setFocusMode)
  const ctxMenu = useContextMenu()

  // 专注模式：仅画布占满窗口，隐藏顶/底栏与左右面板；右上角浮动退出按钮
  if (focusMode) {
    return (
      <div className={rootClass}>
        <main className="relative flex-1 overflow-hidden bg-[#e8e8e8]">
          {canvas}
          <button
            className="absolute right-3 top-3 z-50 flex items-center gap-1.5 rounded-md border border-[#d5d5d5] bg-white px-2.5 py-1.5 text-xs text-[#555] shadow-md hover:bg-[#f0f0f0]"
            onClick={() => setFocusMode(false)}
            title={t('draw.status.exitFocus')}
          >
            <Shrink size={14} />
            <span>{t('draw.focus.exit')}</span>
          </button>
        </main>
      </div>
    )
  }

  return (
    <div className={rootClass}>
      {/* 顶部栏 */}
      {topBar}
      {/* 页面标签（仅多页时显示） */}
      <PageTabs />

      {/* 中间区域 */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* 左侧面板（阴影投向画布；relative z-10 防止被 main 背景覆盖） */}
        {leftVisible && (
          <aside className="relative z-10 w-[220px] flex-shrink-0 border-r border-[#e0e0e0] bg-[#fafafa] overflow-y-auto shadow-[4px_0_10px_rgba(0,0,0,0.08)]">
            {leftPanel}
          </aside>
        )}

        {/* 画布区域 */}
        <main className="flex-1 overflow-hidden bg-[#e8e8e8]">
          {canvas}
        </main>

        {/* 右侧面板 */}
        {rightVisible && (
          <aside className="relative z-10 w-[260px] flex-shrink-0 border-l border-[#e0e0e0] bg-[#fafafa] overflow-y-auto shadow-[-4px_0_10px_rgba(0,0,0,0.08)]">
            {rightPanel}
          </aside>
        )}

        {/* AI 助手面板（常驻挂载以保留会话，靠 .efk-ai-slot 宽度过渡滑入滑出） */}
        <div className="efk-ai-slot" data-open={aiVisible}>
          {aiPanel}
        </div>

        {/* 右侧竖排工具栏（始终贴窗口最右缘） */}
        <RightToolbar />
      </div>

      {/* 底部状态栏 */}
      {bottomBar}

      {/* 右键菜单 */}
      <ContextMenu open={ctxMenu.open} x={ctxMenu.x} y={ctxMenu.y} items={ctxMenu.items} onClose={ctxMenu.onClose} />
    </div>
  )
}
