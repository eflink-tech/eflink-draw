// 导入弹窗：与 eflink-excel 相同交互——选择文件/粘贴文本 → 预览 → 确认导入。
import { useEffect, useState } from 'react'
import { useI18n } from '@eflink-tech/office-kit'
import { parseImportedFile, parseImportedText, type ImportedDocument } from '@/core/io/importers'
import { exportSvg } from '@/core/io/exporters'
import { layersOf } from '@/core/editor/docPages'
import { useEditorStore } from '@/store/editorStore'
import { requestFitPage } from '@/core/editor/viewportEvents'

interface ImportDialogProps { onClose: () => void }
type Busy = null | 'preview' | 'import'

function DocPreview({ doc }: { doc: ImportedDocument['doc'] }) {
  let svg = ''
  try {
    svg = exportSvg(doc, layersOf(doc), { fullPage: false })
  } catch {
    /* 转换失败时显示占位 */
  }
  if (!svg) {
    return <div className="rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-400">Preview</div>
  }
  return (
    <div
      className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white"
      style={{ maxHeight: 280 }}
      dangerouslySetInnerHTML={{ __html: svg.replace('<svg ', '<svg style="max-height:260px;width:auto;max-width:100%;" ') }}
    />
  )
}

export function ImportDialog({ onClose }: ImportDialogProps) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'file' | 'text'>('file')
  const [textKind, setTextKind] = useState<'mermaid' | 'sql' | 'csv'>('mermaid')
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<ImportedDocument | null>(null)
  const [mode, setMode] = useState<'replace' | 'append'>('replace')
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const handleFile = async (file: File) => {
    setBusy('preview')
    setError(null)
    try {
      setPreview(await parseImportedFile(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('draw.import.failed'))
    } finally {
      setBusy(null)
    }
  }

  const handleText = async () => {
    setBusy('preview')
    setError(null)
    try {
      const doc = parseImportedText(text, textKind)
      setPreview({
        doc,
        kind: textKind,
        summary: `${Object.keys(doc.elements).length} elements`,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : t('draw.import.failed'))
    } finally {
      setBusy(null)
    }
  }

  const confirm = () => {
    if (!preview) return
    setBusy('import')
    try {
      const st = useEditorStore.getState()
      if (mode === 'replace') st.loadDocument(preview.doc)
      else {
        st.insertDocument(preview.doc)
        // 追加模式会置脏并交给防抖自动保存，这里立即落盘，避免导入后马上刷新丢失
        st.saveDocument()
      }
      // 导入后把整页居中到可视区，否则新内容可能停在视口外，看起来像导入没生效
      requestFitPage()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('draw.import.failed'))
    } finally {
      setBusy(null)
    }
  }

  const shell = (width: number, body: React.ReactNode) => (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/45"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div role="dialog" aria-modal className="max-h-[85vh] overflow-hidden rounded-xl bg-white shadow-2xl" style={{ width }}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <span className="text-sm font-semibold text-slate-700">
            {preview ? t('draw.import.previewTitle') : t('draw.import.title')}
          </span>
          <button disabled={!!busy} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50" onClick={onClose}>✕</button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-5">{body}</div>
      </div>
    </div>
  )

  if (preview) {
    return shell(720, <>
      <DocPreview doc={preview.doc} />
      <div className="mt-2 text-xs text-slate-500">{preview.summary}</div>
      <div className="mt-3 flex gap-4 text-sm text-slate-700">
        <label className="flex cursor-pointer items-center gap-1.5">
          <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />
          {t('draw.import.replace')}
        </label>
        <label className="flex cursor-pointer items-center gap-1.5">
          <input type="radio" checked={mode === 'append'} onChange={() => setMode('append')} />
          {t('draw.import.merge')}
        </label>
      </div>
      <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">{t('draw.import.replaceNote')}</div>
      {error && <div className="mt-2 text-xs text-red-500">{error}</div>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          disabled={!!busy} onClick={() => { setPreview(null); setError(null) }}>{t('draw.import.back')}</button>
        <button className="rounded-lg bg-[#2b7fff] px-4 py-2 text-sm text-white hover:bg-[#1f6ff2] disabled:opacity-50"
          disabled={!!busy} onClick={confirm}>{t('draw.import.confirm')}</button>
      </div>
    </>)
  }

  return shell(560, <>
    <div className="mb-4 flex gap-2 border-b border-slate-200 text-sm">
      <button className={`px-3 py-2 ${tab === 'file' ? 'border-b-2 border-[#2b7fff] text-[#2b7fff]' : 'text-slate-500'}`}
        onClick={() => setTab('file')}>{t('draw.import.fileTab')}</button>
      <button className={`px-3 py-2 ${tab === 'text' ? 'border-b-2 border-[#2b7fff] text-[#2b7fff]' : 'text-slate-500'}`}
        onClick={() => setTab('text')}>{t('draw.import.pasteTab')}</button>
    </div>
    {tab === 'file' ? (
      <label className="block cursor-pointer rounded-xl border-2 border-dashed border-slate-300 px-6 py-10 text-center hover:border-[#2b7fff]">
        <input type="file" className="hidden" disabled={!!busy}
          accept=".efd,.json,.drawio,.xml,.mermaid,.mmd,.md,.sql,.csv,.tsv"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); e.target.value = '' }} />
        <div className="text-sm text-slate-600">{busy === 'preview' ? t('draw.import.previewing') : t('draw.import.choose')}</div>
        <div className="mt-1 text-xs text-slate-400">{t('draw.import.support')}</div>
      </label>
    ) : (
      <div>
        <select className="mb-2 rounded border border-slate-300 px-2 py-1 text-sm"
          value={textKind} onChange={(e) => setTextKind(e.target.value as typeof textKind)}>
          <option value="mermaid">Mermaid</option><option value="sql">SQL</option><option value="csv">CSV</option>
        </select>
        <textarea className="h-48 w-full rounded-lg border border-slate-300 p-3 font-mono text-xs outline-none focus:border-[#2b7fff]"
          placeholder={t('draw.import.textHint')} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="mt-2 rounded-lg bg-[#2b7fff] px-4 py-2 text-sm text-white disabled:opacity-50"
          disabled={!!busy || !text.trim()} onClick={() => void handleText()}>{t('draw.import.parse')}</button>
      </div>
    )}
    {error && <div className="mt-3 text-xs text-red-500">{error}</div>}
  </>)
}
