// 画布内查找替换：图形文本、连线文字、标签与提示均可检索。
import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '@eflink-tech/office-kit'
import { useEditorStore } from '@/store/editorStore'
import { isLinker } from '@/types'

interface Match {
  id: string
  field: 'text' | 'linker' | 'tooltip'
  preview: string
}

export function FindReplaceDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const elements = useEditorStore((s) => s.document.elements)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const matches = useMemo<Match[]>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const out: Match[] = []
    for (const el of Object.values(elements)) {
      if (isLinker(el)) {
        if (el.text.toLowerCase().includes(q)) out.push({ id: el.id, field: 'linker', preview: el.text })
      } else {
        for (const block of el.textBlock ?? []) {
          if (block.text.toLowerCase().includes(q)) {
            out.push({ id: el.id, field: 'text', preview: block.text.replace(/\n/g, ' ').slice(0, 60) })
            break
          }
        }
        if (el.tooltip?.toLowerCase().includes(q)) out.push({ id: el.id, field: 'tooltip', preview: el.tooltip })
      }
    }
    return out
  }, [elements, query])

  const replaceAll = () => {
    const st = useEditorStore.getState()
    const q = query.trim()
    if (!q) return
    st.beginBatch()
    for (const m of matches) {
      const el = st.document.elements[m.id]
      if (!el) continue
      if (isLinker(el)) {
        st.updateLinker(m.id, { text: el.text.split(q).join(replacement) })
      } else if (m.field === 'tooltip') {
        st.updateElement(m.id, { tooltip: (el.tooltip ?? '').split(q).join(replacement) })
      } else {
        st.updateElement(m.id, {
          textBlock: (el.textBlock ?? []).map((b) => ({ ...b, text: b.text.split(q).join(replacement) })),
        })
      }
    }
    st.commitBatch()
    setQuery('')
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/45"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal className="w-[480px] rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <span className="text-sm font-semibold text-slate-700">{t('draw.find.title')}</span>
          <button className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={onClose}>✕</button>
        </div>
        <div className="space-y-3 p-5 text-sm">
          <label className="flex items-center gap-2">
            <span className="w-16 text-slate-500">{t('draw.find.input')}</span>
            <input autoFocus className="flex-1 rounded border border-slate-300 px-2 py-1.5 outline-none focus:border-[#2b7fff]"
              value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label className="flex items-center gap-2">
            <span className="w-16 text-slate-500">{t('draw.find.replace')}</span>
            <input className="flex-1 rounded border border-slate-300 px-2 py-1.5 outline-none focus:border-[#2b7fff]"
              value={replacement} onChange={(e) => setReplacement(e.target.value)} />
          </label>
          <div className="max-h-52 overflow-y-auto rounded border border-slate-200">
            {query && matches.length === 0 && <div className="p-4 text-center text-xs text-slate-400">{t('draw.find.none')}</div>}
            {matches.map((m, i) => (
              <button key={`${m.id}-${m.field}-${i}`} className="block w-full truncate px-3 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-50"
                onClick={() => useEditorStore.getState().selectIds([m.id], 'replace')}>
                {m.preview || m.field}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button className="rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50" onClick={onClose}>Esc</button>
            <button className="rounded bg-[#2b7fff] px-3 py-1.5 text-xs text-white disabled:opacity-50"
              disabled={matches.length === 0} onClick={replaceAll}>{t('draw.find.all')}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
