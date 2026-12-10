// 图层面板：新建/重命名/显隐/锁定/排序/删除，选中图形可移到指定图层。
import { useState } from 'react'
import { Eye, EyeOff, Lock, Unlock, Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react'
import { useI18n } from '@eflink-tech/office-kit'
import { useEditorStore } from '@/store/editorStore'
import { PromptDialog } from '@/components/common/PromptDialog'
import { Section } from '../fields'

export function LayerSection() {
  const { t } = useI18n()
  const layers = useEditorStore((s) => s.layers)
  const elements = useEditorStore((s) => s.document.elements)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const [renameId, setRenameId] = useState<string | null>(null)
  const renameTarget = layers.find((l) => l.id === renameId)

  const countOf = (id: string) => Object.values(elements).filter(
    (el) => (el.layerId ?? layers[0]?.id) === id,
  ).length

  return (
    <Section title={t('draw.layer.title')}>
      <div className="space-y-1">
        {/* 顶层优先显示 */}
        {[...layers].reverse().map((layer, revIdx) => {
          const idx = layers.length - 1 - revIdx
          return (
            <div key={layer.id}
              className={`flex items-center gap-1 rounded px-1 py-1 hover:bg-[#f0f0f0] ${
                layer.visible ? '' : 'opacity-50'
              }`}>
              <button className="p-0.5 text-[#777] hover:text-[#333]"
                title={layer.visible ? '隐藏图层' : '显示图层'}
                onClick={() => useEditorStore.getState().toggleLayerVisible(layer.id)}>
                {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button className="p-0.5 text-[#777] hover:text-[#333]"
                title={layer.locked ? '解锁图层' : '锁定图层'}
                onClick={() => useEditorStore.getState().toggleLayerLock(layer.id)}>
                {layer.locked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
              <button className="min-w-0 flex-1 truncate text-left"
                title={t('draw.layer.moveTo')}
                onDoubleClick={() => setRenameId(layer.id)}
                onClick={() => {
                  if (selectedIds.size > 0) useEditorStore.getState().assignSelectionToLayer(layer.id)
                }}>
                {layer.name} <span className="text-[#aaa]">({countOf(layer.id)})</span>
              </button>
              <button className="p-0.5 text-[#999] hover:text-[#333] disabled:opacity-30"
                disabled={idx >= layers.length - 1}
                title="上移图层"
                onClick={() => useEditorStore.getState().moveLayer(layer.id, 1)}><ArrowUp size={12} /></button>
              <button className="p-0.5 text-[#999] hover:text-[#333] disabled:opacity-30"
                disabled={idx <= 0}
                title="下移图层"
                onClick={() => useEditorStore.getState().moveLayer(layer.id, -1)}><ArrowDown size={12} /></button>
              <button className="p-0.5 text-[#999] hover:text-red-500 disabled:opacity-30"
                disabled={layers.length <= 1}
                title={t('draw.layer.delete')}
                onClick={() => useEditorStore.getState().removeLayer(layer.id)}><Trash2 size={12} /></button>
            </div>
          )
        })}
        <button className="mt-1 flex items-center gap-1 rounded px-1 py-1 text-[#2b7fff] hover:bg-[#eef5ff]"
          onClick={() => useEditorStore.getState().addLayer()}>
          <Plus size={13} /> {t('draw.layer.add')}
        </button>
      </div>
      {renameTarget && (
        <PromptDialog title="重命名图层" defaultValue={renameTarget.name}
          onSubmit={(v) => {
            if (v.trim()) useEditorStore.getState().renameLayer(renameTarget.id, v.trim())
            setRenameId(null)
          }}
          onCancel={() => setRenameId(null)} />
      )}
    </Section>
  )
}
