// 版本历史：自动/手动保存的滚动快照，可预览摘要并一键恢复。
import { useState } from 'react'
import { useI18n } from '@eflink-tech/office-kit'
import { appendSnapshot, loadSnapshots, clearSnapshots } from '@/core/editor/persistence'
import { useEditorStore } from '@/store/editorStore'

export function VersionHistoryDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const [versions, setVersions] = useState(() => loadSnapshots())
  const refresh = () => setVersions(loadSnapshots())

  const saveCurrent = () => {
    const s = useEditorStore.getState()
    s.saveDocument()
    appendSnapshot(s.document, 'manual')
    refresh()
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/45"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal className="w-[520px] max-h-[80vh] overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <span className="text-sm font-semibold text-slate-700">{t('draw.file.history')}</span>
          <button className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={onClose}>✕</button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-4 text-sm">
          {versions.length === 0 && <div className="py-8 text-center text-xs text-slate-400">—</div>}
          {versions.map((v) => (
            <div key={v.at} className="mb-2 flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
              <div>
                <div className="text-slate-700">
                  {new Date(v.at).toLocaleString()}
                  <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                    {v.kind === 'manual' ? t('draw.file.saveVersion') : t('draw.status.autoSaved')}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-slate-400">
                  {t('draw.status.elements', { count: Object.keys(v.doc.elements).length })}
                </div>
              </div>
              <button className="rounded bg-[#2b7fff] px-3 py-1 text-xs text-white hover:bg-[#1f6ff2]"
                onClick={() => {
                  if (!window.confirm('恢复该版本将覆盖当前画布，确定？')) return
                  useEditorStore.getState().loadDocument(v.doc)
                  onClose()
                }}>恢复</button>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button className="rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
            onClick={() => { clearSnapshots(); refresh() }}>清空</button>
          <button className="rounded bg-[#2b7fff] px-3 py-1.5 text-xs text-white hover:bg-[#1f6ff2]"
            onClick={saveCurrent}>{t('draw.file.saveVersion')}</button>
        </div>
      </div>
    </div>
  )
}
