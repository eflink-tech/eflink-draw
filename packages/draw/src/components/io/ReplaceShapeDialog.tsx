import { useState } from 'react'
import { useI18n } from '@eflink-tech/office-kit'
import { REPLACEABLE_SHAPES, replaceSelectedShapes } from '@/core/editor/replaceShape'
import { shapeRegistry } from '@/core/schema/registry'
import { translateTitle } from '@/i18n'

export function ReplaceShapeDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const [shape, setShape] = useState(REPLACEABLE_SHAPES[0]!)
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/45"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-modal className="w-[360px] rounded-xl bg-white p-5 shadow-2xl">
        <div className="mb-3 text-sm font-semibold text-slate-700">{t('draw.action.replaceShape')}</div>
        <select className="w-full rounded border border-slate-300 px-2 py-2 text-sm"
          value={shape} onChange={(e) => setShape(e.target.value)}>
          {REPLACEABLE_SHAPES.map((name) => (
            <option key={name} value={name}>{translateTitle(shapeRegistry.getShape(name)?.title ?? name)}</option>
          ))}
        </select>
        <div className="mt-4 flex justify-end gap-2">
          <button className="rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-600" onClick={onClose}>Esc</button>
          <button className="rounded bg-[#2b7fff] px-3 py-1.5 text-xs text-white"
            onClick={() => { replaceSelectedShapes(shape); onClose() }}>{t('action.confirm')}</button>
        </div>
      </div>
    </div>
  )
}
