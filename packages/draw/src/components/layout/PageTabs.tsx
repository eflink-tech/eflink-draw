// 页面标签栏：多页文档的新增/切换/重命名/复制/删除/排序。
import { useState } from 'react'
import { Plus, Copy, Trash2, ChevronLeft, ChevronRight } from 'lucide-react'
import { useI18n } from '@eflink-tech/office-kit'
import { useEditorStore } from '@/store/editorStore'
import { PromptDialog } from '@/components/common/PromptDialog'

export function PageTabs() {
  const { t } = useI18n()
  const pages = useEditorStore((s) => s.pages)
  const activeId = useEditorStore((s) => s.activePageId)
  const [renameId, setRenameId] = useState<string | null>(null)

  if (pages.length <= 1) return null

  const renaming = pages.find((p) => p.id === renameId)

  return (
    <div className="flex h-8 flex-shrink-0 items-center gap-1 border-b border-[#dcdcdc] bg-[#f0f0f0] px-2 text-xs select-none">
      <button className="rounded px-1.5 py-1 text-[#666] hover:bg-[#e0e0e0]"
        title={t('draw.page.add')} onClick={() => useEditorStore.getState().addPage()}>
        <Plus size={14} />
      </button>
      <div className="flex flex-1 items-center gap-1 overflow-x-auto">
        {pages.map((p, i) => (
          <div key={p.id}
            className={`flex items-center gap-1 rounded-t px-2 py-1 ${
              p.id === activeId ? 'bg-white font-medium text-[#2b7fff] shadow-[0_-1px_2px_#0001]' : 'text-[#666] hover:bg-[#e6e6e6]'
            }`}>
            <button onDoubleClick={() => setRenameId(p.id)}
              onMouseDown={(e) => { if (e.detail === 2) e.preventDefault() }}
              onClick={() => useEditorStore.getState().switchPage(p.id)}
              title={t('draw.page.rename')}>
              {p.name || `页面 ${i + 1}`}
            </button>
            {p.id === activeId && (
              <span className="flex items-center gap-0.5 text-[#999]">
                <button title="←" disabled={i === 0} className="hover:text-[#333] disabled:opacity-30"
                  onClick={() => useEditorStore.getState().movePage(p.id, -1)}><ChevronLeft size={12} /></button>
                <button title="→" disabled={i === pages.length - 1} className="hover:text-[#333] disabled:opacity-30"
                  onClick={() => useEditorStore.getState().movePage(p.id, 1)}><ChevronRight size={12} /></button>
                <button title={t('draw.page.duplicate')} className="hover:text-[#333]"
                  onClick={() => useEditorStore.getState().duplicatePage(p.id)}><Copy size={11} /></button>
                <button title={t('draw.page.delete')} className="hover:text-red-500"
                  onClick={() => {
                    if (window.confirm(t('draw.page.confirmDelete'))) useEditorStore.getState().deletePage(p.id)
                  }}><Trash2 size={11} /></button>
              </span>
            )}
          </div>
        ))}
      </div>
      {renaming && (
        <PromptDialog title={t('draw.page.rename')} defaultValue={renaming.name}
          onSubmit={(v) => {
            if (v.trim()) useEditorStore.getState().renamePage(renaming.id, v.trim())
            setRenameId(null)
          }}
          onCancel={() => setRenameId(null)} />
      )}
    </div>
  )
}
