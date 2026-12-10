// 数据属性面板：链接 / 悬浮提示 / 标签，并支持图片模式与翻转。
import { useI18n } from '@eflink-tech/office-kit'
import { useEditorStore } from '@/store/editorStore'
import { isLinker, type ElementInstance, type LinkerInstance } from '@/types'
import { Row, Section } from '../fields'

export function DataSection({ first }: { first: ElementInstance | LinkerInstance }) {
  const { t } = useI18n()
  const set = (patch: Partial<ElementInstance> | Partial<LinkerInstance>) => {
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el || (isLinker(el) !== isLinker(first))) continue
      if (isLinker(el)) st.updateLinker(id, patch as Partial<LinkerInstance>)
      else st.updateElement(id, patch as Partial<ElementInstance>)
    }
  }

  return (
    <Section title={t('draw.data.title')}>
      <Row label={t('draw.data.link')}>
        <input className="w-full rounded border border-[#ddd] px-1.5 py-1 text-xs outline-none focus:border-[#2b7fff]"
          value={(first as ElementInstance).link ?? ''} placeholder="https://"
          onChange={(e) => set({ link: e.target.value } as Partial<ElementInstance>)} />
      </Row>
      <Row label={t('draw.data.tooltip')}>
        <input className="w-full rounded border border-[#ddd] px-1.5 py-1 text-xs outline-none focus:border-[#2b7fff]"
          value={first.tooltip ?? ''}
          onChange={(e) => set({ tooltip: e.target.value })} />
      </Row>
      <Row label={t('draw.data.tags')}>
        <input className="w-full rounded border border-[#ddd] px-1.5 py-1 text-xs outline-none focus:border-[#2b7fff]"
          value={(first.tags ?? []).join(',')}
          onChange={(e) => set({ tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
      </Row>
      {!isLinker(first) && (first as ElementInstance).name === 'image' && (
        <Row label={t('draw.export.svg')}>
          <select className="w-full rounded border border-[#ddd] px-1 py-1 text-xs"
            value={(first as ElementInstance).imageMode ?? 'contain'}
            onChange={(e) => set({ imageMode: e.target.value as ElementInstance['imageMode'] } as Partial<ElementInstance>)}>
            <option value="contain">Contain</option>
            <option value="cover">Cover</option>
            <option value="stretch">Stretch</option>
          </select>
        </Row>
      )}
      {!isLinker(first) && (
        <Row label={t('draw.action.flipH')}>
          <div className="flex gap-2">
            <button className={`rounded border px-2 py-1 ${first.flipX ? 'border-[#2b7fff] bg-[#eaf3ff]' : 'border-[#ddd]'}`}
              onClick={() => set({ flipX: !first.flipX } as Partial<ElementInstance>)}>↔</button>
            <button className={`rounded border px-2 py-1 ${first.flipY ? 'border-[#2b7fff] bg-[#eaf3ff]' : 'border-[#ddd]'}`}
              onClick={() => set({ flipY: !first.flipY } as Partial<ElementInstance>)}>↕</button>
          </div>
        </Row>
      )}
    </Section>
  )
}
