// 自定义图形库：把用户上传的 SVG 转成图形 Schema，存 localStorage 并注册到 shapeRegistry。
// 支持 M/L/H/V/C/Q/Z（含相对指令）；复杂 SVG（fill 渐变、滤镜）按路径轮廓保留。
import type { PathAction, ShapeDefinition } from '@/types'
import { shapeRegistry } from '@/core/schema/registry'

const STORAGE_KEY = 'draw.customShapes.v1'

export interface CustomShapeRecord {
  id: string
  name: string
  title: string
  actions: PathAction[][]
}

export function loadCustomShapes(): CustomShapeRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.name && Array.isArray(s.actions)) : []
  } catch {
    return []
  }
}

function saveCustomShapes(list: CustomShapeRecord[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    /* 隐私模式：仅内存有效 */
  }
}

/** 极简 SVG path 解析 → PathAction[]（坐标统一为绝对值） */
function parseSvgPath(d: string): PathAction[] {
  const tokens = d.match(/[MLHVQCZmlhvqcz]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  const actions: PathAction[] = []
  let i = 0
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  const num = () => {
    const v = Number(tokens[i++])
    return Number.isFinite(v) ? v : 0
  }
  while (i < tokens.length) {
    const cmd = tokens[i++]!
    const rel = cmd === cmd.toLowerCase()
    const upper = cmd.toUpperCase()
    if (upper === 'Z') {
      actions.push({ action: 'close' })
      cx = sx
      cy = sy
      continue
    }
    if (upper === 'M' || upper === 'L') {
      const x = num()
      const y = num()
      cx = rel ? cx + x : x
      cy = rel ? cy + y : y
      if (upper === 'M') { sx = cx; sy = cy }
      actions.push({ action: upper === 'M' ? 'move' : 'line', x: cx, y: cy })
    } else if (upper === 'H') {
      const x = num()
      cx = rel ? cx + x : x
      actions.push({ action: 'line', x: cx, y: cy })
    } else if (upper === 'V') {
      const y = num()
      cy = rel ? cy + y : y
      actions.push({ action: 'line', x: cx, y: cy })
    } else if (upper === 'C') {
      const x1 = num(); const y1 = num(); const x2 = num(); const y2 = num(); const x = num(); const y = num()
      if (rel) {
        actions.push({ action: 'curve', x1: cx + x1, y1: cy + y1, x2: cx + x2, y2: cy + y2, x: cx + x, y: cy + y })
        cx += x; cy += y
      } else {
        actions.push({ action: 'curve', x1, y1, x2, y2, x, y })
        cx = x; cy = y
      }
    } else if (upper === 'Q') {
      const x1 = num(); const y1 = num(); const x = num(); const y = num()
      if (rel) {
        actions.push({ action: 'quadraticCurve', x1: cx + x1, y1: cy + y1, x: cx + x, y: cy + y })
        cx += x; cy += y
      } else {
        actions.push({ action: 'quadraticCurve', x1, y1, x, y })
        cx = x; cy = y
      }
    }
  }
  return actions
}

/** 收集所有坐标，归一化到 100×100 的图形局部坐标系 */
function normalize(actions: PathAction[]): PathAction[] {
  const coords: Array<[number, number]> = []
  for (const a of actions) {
    if (a.action === 'move' || a.action === 'line') coords.push([a.x as number, a.y as number])
    else if (a.action === 'curve') coords.push([a.x1 as number, a.y1 as number], [a.x2 as number, a.y2 as number], [a.x as number, a.y as number])
    else if (a.action === 'quadraticCurve') coords.push([a.x1 as number, a.y1 as number], [a.x as number, a.y as number])
  }
  if (coords.length === 0) return actions
  const minX = Math.min(...coords.map((p) => p[0]))
  const minY = Math.min(...coords.map((p) => p[1]))
  const maxX = Math.max(...coords.map((p) => p[0]))
  const maxY = Math.max(...coords.map((p) => p[1]))
  const k = 100 / Math.max(1, maxX - minX, maxY - minY)
  const map = (x: number, y: number) => ({ x: (x - minX) * k, y: (y - minY) * k })
  return actions.map((a) => {
    if (a.action === 'move' || a.action === 'line') return { ...a, ...map(a.x as number, a.y as number) }
    if (a.action === 'curve') {
      return {
        ...a,
        ...map(a.x1 as number, a.y1 as number),
        x2: map(a.x2 as number, a.y2 as number).x,
        y2: map(a.x2 as number, a.y2 as number).y,
        ...map(a.x as number, a.y as number),
      }
    }
    if (a.action === 'quadraticCurve') return { ...a, ...map(a.x1 as number, a.y1 as number), ...map(a.x as number, a.y as number) }
    return a
  })
}

/** 从 SVG 文本创建图形记录 */
export function customShapeFromSvg(svg: string, name: string): CustomShapeRecord {
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (parsed.querySelector('parsererror')) throw new Error('SVG 解析失败')
  const paths = [...parsed.querySelectorAll('path[d]')]
  if (paths.length === 0) throw new Error('SVG 中没有 path 元素')
  const segments = paths
    .map((p) => normalize(parseSvgPath(p.getAttribute('d') ?? '')))
    .filter((a) => a.length > 0)
  if (segments.length === 0) throw new Error('SVG 路径无法识别（支持 M/L/H/V/C/Q/Z）')
  return {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: `custom:${name}`,
    title: name,
    actions: segments,
  }
}

/** 注册到全局 shapeRegistry（分类 'custom'） */
export function registerCustomShape(record: CustomShapeRecord) {
  const def: ShapeDefinition = {
    name: record.name,
    title: record.title,
    category: 'custom',
    group: '',
    groupName: null,
    path: record.actions as ShapeDefinition['path'],
    props: { w: 100, h: 100 },
    fillStyle: { type: 'solid', color: '255,255,255' },
    lineStyle: { lineWidth: 1.5, lineColor: '50,50,50' },
    textBlock: [],
    anchors: [{ x: 'w/2', y: 0 }, { x: 'w/2', y: 'h' }, { x: 0, y: 'h/2' }, { x: 'w', y: 'h/2' }],
  }
  shapeRegistry.addShape(def)
}

/** 启动时把已保存的自定义图形全部注册 */
export function registerSavedCustomShapes() {
  for (const record of loadCustomShapes()) registerCustomShape(record)
}

/** 新增自定义图形（持久化 + 注册） */
export function addCustomShape(record: CustomShapeRecord) {
  const next = [record, ...loadCustomShapes()]
  saveCustomShapes(next)
  registerCustomShape(record)
}

/** 删除自定义图形 */
export function removeCustomShape(name: string) {
  saveCustomShapes(loadCustomShapes().filter((s) => s.name !== name))
}
