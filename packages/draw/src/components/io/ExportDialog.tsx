// 导出弹窗：与 eflink-excel 相同交互——单一入口，弹窗内选格式；导出中显示 loading 并禁用其余项。
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { useI18n } from '@eflink-tech/office-kit'
import { exportDocument, type ExportFormat, type ExportOptions } from '@/core/io/exporters'
import { collectDocument } from '@/core/editor/docPages'
import { triggerDownload } from '@/core/editor/fileOps'
import { useEditorStore } from '@/store/editorStore'

interface ExportDialogProps { onClose: () => void }

/** 双 rAF 等 loading 真正绘制一帧后再开始重导出 */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}

export function ExportDialog({ onClose }: ExportDialogProps) {
  const { t } = useI18n()
  const [busy, setBusy] = useState<ExportFormat | null>(null)
  const [scale, setScale] = useState(2)
  const [quality, setQuality] = useState(0.92)
  const [transparent, setTransparent] = useState(false)
  const [crop, setCrop] = useState(false)
  const [padding, setPadding] = useState(24)
  const [pdfPage, setPdfPage] = useState<'custom' | 'a4'>('custom')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const run = async (format: ExportFormat) => {
    if (busy) return
    flushSync(() => setBusy(format))
    await nextPaint()
    try {
      const s = useEditorStore.getState()
      const doc = collectDocument(s.document, s.activePageId, s.layers)
      const opts: ExportOptions = {
        scale, quality, transparent, fullPage: !crop, padding, pdfPage,
      }
      const { blob, filename } = await exportDocument(doc, s.layers, format, opts)
      const url = URL.createObjectURL(blob)
      triggerDownload(url, filename)
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : t('draw.import.failed'))
    } finally {
      setBusy(null)
    }
  }

  const options: Array<{ key: ExportFormat; title: string; desc: string }> = [
    { key: 'png', title: t('draw.export.png'), desc: t('draw.export.pngDesc') },
    { key: 'jpeg', title: t('draw.export.jpeg'), desc: t('draw.export.jpegDesc') },
    { key: 'webp', title: t('draw.export.webp'), desc: t('draw.export.webpDesc') },
    { key: 'svg', title: t('draw.export.svg'), desc: t('draw.export.svgDesc') },
    { key: 'pdf', title: t('draw.export.pdf'), desc: t('draw.export.pdfDesc') },
    { key: 'html', title: t('draw.export.html'), desc: t('draw.export.htmlDesc') },
    { key: 'xml', title: t('draw.export.xml'), desc: t('draw.export.xmlDesc') },
    { key: 'efd', title: t('draw.export.efd'), desc: t('draw.export.efdDesc') },
  ]

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/45"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div role="dialog" aria-modal aria-label={t('draw.export.title')}
        className="max-h-[85vh] overflow-hidden rounded-xl bg-white shadow-2xl" style={{ width: 560 }}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <span className="text-sm font-semibold text-slate-700">{t('draw.export.title')}</span>
          <button disabled={!!busy} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-50" onClick={onClose}>✕</button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-5">
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 text-xs font-medium text-slate-500">{t('draw.export.options')}</div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
              <label className="flex items-center gap-1">
                {t('draw.export.scale')}
                <select className="rounded border border-slate-300 bg-white px-1.5 py-1" value={scale}
                  onChange={(e) => setScale(Number(e.target.value))}>
                  {[1, 2, 3, 4].map((v) => <option key={v} value={v}>{v}x</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1">
                {t('draw.export.quality')}
                <select className="rounded border border-slate-300 bg-white px-1.5 py-1" value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}>
                  {[0.6, 0.8, 0.92, 1].map((v) => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
                {t('draw.export.transparent')}
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={crop} onChange={(e) => setCrop(e.target.checked)} />
                {t('draw.export.crop')}
              </label>
              {crop && <label className="flex items-center gap-1">
                {t('draw.export.padding')}
                <input type="number" min={0} max={200} value={padding}
                  onChange={(e) => setPadding(Number(e.target.value))}
                  className="w-14 rounded border border-slate-300 px-1.5 py-1" />
              </label>}
              <label className="flex items-center gap-1">
                {t('draw.export.pdfPage')}
                <select className="rounded border border-slate-300 bg-white px-1.5 py-1" value={pdfPage}
                  onChange={(e) => setPdfPage(e.target.value as typeof pdfPage)}>
                  <option value="custom">{t('draw.export.custom')}</option>
                  <option value="a4">{t('draw.export.a4')}</option>
                </select>
              </label>
            </div>
          </div>
          <div className="space-y-2.5">
            {options.map((option) => (
              <button key={option.key} type="button" disabled={!!busy}
                className="w-full rounded-lg border border-gray-200 px-4 py-3 text-left hover:border-[#2b7fff] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => void run(option.key)}>
                <div className="flex items-center gap-2 text-sm font-medium text-gray-700">
                  {busy === option.key && <Loader2 size={14} className="animate-spin" />}
                  {busy === option.key ? t('draw.export.busy') : option.title}
                </div>
                <div className="mt-0.5 text-xs text-gray-400">{option.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
