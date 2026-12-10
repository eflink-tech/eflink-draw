// 用户可触发的自动布局：层级（连线驱动）/ 网格 / 环形。
// 与 AI 内部的 computeLayeredLayout 复用同一套分层算法，但不依赖 LLM。
import { isLinker, type ElementInstance, type LinkerInstance } from '@/types'
import { useEditorStore } from '@/store/editorStore'
import { computeLayeredLayout } from '@/ai/autoLayout'

export type UserLayoutMode = 'layer' | 'grid' | 'circle'

/** 收集参与布局的图形：优先选区，无选区时取全部未锁定图形 */
function targets(): ElementInstance[] {
  const s = useEditorStore.getState()
  const all = Object.values(s.document.elements)
    .filter((el): el is ElementInstance => !isLinker(el) && !el.locked)
  if (s.selectedIds.size === 0) return all
  return all.filter((el) => s.selectedIds.has(el.id))
}

/** 执行布局；返回是否实际移动了元素 */
export function applyUserAutoLayout(mode: UserLayoutMode): boolean {
  const s = useEditorStore.getState()
  const shapes = targets()
  if (shapes.length < 2) return false
  const positions = new Map<string, { x: number; y: number }>()
  const minX = Math.min(...shapes.map((el) => el.props.x))
  const minY = Math.min(...shapes.map((el) => el.props.y))
  const maxX = Math.max(...shapes.map((el) => el.props.x + el.props.w))
  const maxY = Math.max(...shapes.map((el) => el.props.y + el.props.h))

  if (mode === 'layer') {
    const ids = new Set(shapes.map((s) => s.id))
    const edges = Object.values(s.document.elements)
      .filter((el): el is LinkerInstance => isLinker(el))
      .filter((l) => l.from.id && l.to.id && ids.has(l.from.id) && ids.has(l.to.id))
      .map((l) => ({ from: l.from.id!, to: l.to.id! }))
    const result = computeLayeredLayout({
      movable: shapes.map((el, i) => ({
        id: el.id, x: el.props.x, y: el.props.y, w: el.props.w, h: el.props.h, order: i,
      })),
      edges,
      fixed: [],
    })
    for (const [id, p] of result.positions) positions.set(id, p)
  } else if (mode === 'grid') {
    const cols = Math.ceil(Math.sqrt(shapes.length))
    const cellW = Math.max(...shapes.map((el) => el.props.w)) + 60
    const cellH = Math.max(...shapes.map((el) => el.props.h)) + 60
    shapes.forEach((el, i) => {
      positions.set(el.id, {
        x: minX + (i % cols) * cellW,
        y: minY + Math.floor(i / cols) * cellH,
      })
    })
  } else {
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    const rx = Math.max(200, (maxX - minX) / 2 + 80)
    const ry = Math.max(160, (maxY - minY) / 2 + 80)
    shapes.forEach((el, i) => {
      const a = (i / shapes.length) * Math.PI * 2 - Math.PI / 2
      positions.set(el.id, {
        x: cx + Math.cos(a) * rx - el.props.w / 2,
        y: cy + Math.sin(a) * ry - el.props.h / 2,
      })
    })
  }

  const st = useEditorStore.getState()
  st.beginBatch()
  for (const el of shapes) {
    const p = positions.get(el.id)
    if (!p) continue
    st.updateElement(el.id, { props: { ...el.props, x: Math.round(p.x), y: Math.round(p.y) } })
  }
  st.commitBatch()
  return true
}
