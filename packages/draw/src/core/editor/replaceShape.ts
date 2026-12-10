// 替换图形：保留选中元素的位置/尺寸/样式/文本，仅替换它的形状 Schema（path/锚点/文本区）。
import { useEditorStore } from '@/store/editorStore'
import { isLinker, type ElementInstance } from '@/types'
import { shapeRegistry } from '@/core/schema/registry'

/** 可替换的常用图形（与图形库主分类一致） */
export const REPLACEABLE_SHAPES = [
  'rectangle', 'roundRectangle', 'ellipse', 'triangle', 'diamond', 'hexagon', 'octagon',
  'process', 'decision', 'terminator', 'document', 'data', 'storedData', 'note', 'cloud',
]

export function replaceSelectedShapes(shapeName: string): number {
  const template = shapeRegistry.createElement(shapeName, 0, 0)
  if (!template) return 0
  const st = useEditorStore.getState()
  st.beginBatch()
  let count = 0
  for (const id of st.selectedIds) {
    const el = st.document.elements[id]
    if (!el || isLinker(el) || el.locked) continue
    const current = useEditorStore.getState().document.elements[id] as ElementInstance
    if (!current || isLinker(current)) continue
    const texts = (current.textBlock ?? []).map((b) => b.text)
    st.updateElement(id, {
      name: template.name,
      title: template.title,
      category: template.category,
      group: template.group,
      groupName: template.groupName,
      path: JSON.parse(JSON.stringify(template.path)),
      anchors: template.anchors.map((a) => ({ ...a })),
      textBlock: template.textBlock.map((b, i) => ({
        ...b,
        position: { ...b.position },
        text: texts[i] ?? texts[0] ?? '',
      })),
      attribute: { ...template.attribute },
      resizeDir: [...template.resizeDir],
    })
    count++
  }
  st.commitBatch()
  return count
}
