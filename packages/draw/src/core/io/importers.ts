// 统一导入层：.efd.json 工程文件、draw.io XML、Mermaid/SQL/CSV 文本 → DocumentData。
// 文本导入为确定性生成（不依赖 LLM），生成后与手动绘制的元素完全等价。
import {
  createDefaultPageConfig, createEmptyDocument, createPageRecord, isLinker,
  type DocumentData, type ElementInstance, type LinkerInstance, type PageRecord,
} from '@/types'
import '@/core/schema/shapes' // 保证独立导入本模块时图形注册表已填充
import { parseDocumentFile } from '@/core/editor/fileOps'
import { shapeRegistry } from '@/core/schema/registry'
import { createLinkerInstance, getAnchorPoints, getLinkerPoints } from '@/core/editor/linker'

export type ImportedKind = 'efd' | 'drawio' | 'mermaid' | 'sql' | 'csv'

export interface ImportedDocument {
  doc: DocumentData
  kind: ImportedKind
  /** 预览摘要：页数 / 元素数等 */
  summary: string
}

/** 创建图形元素并写入文本（失败回退矩形） */
function makeShape(name: string, x: number, y: number, w: number, h: number, text: string, z: number): ElementInstance {
  const el = shapeRegistry.createElement(name, x, y) ?? shapeRegistry.createElement('rectangle', x, y)!
  el.props = { ...el.props, x, y, w: Math.max(20, w), h: Math.max(20, h), zindex: z }
  el.textBlock = [{ position: { x: 10, y: 0, w: 'w-20', h: 'h' }, text }]
  return el
}

/** 选择离目标中心最近的锚点 */
function nearestAnchor(el: ElementInstance, tx: number, ty: number) {
  const cx = el.props.x + el.props.w / 2
  const cy = el.props.y + el.props.h / 2
  let best = { x: cx, y: cy, angle: 0 }
  let bestD = Infinity
  for (const a of getAnchorPoints(el)) {
    const d = (a.x - tx) ** 2 + (a.y - ty) ** 2
    if (d < bestD) { best = a; bestD = d }
  }
  return best
}

/** 在两个图形之间创建连线（含路由点） */
function connect(
  elements: DocumentData['elements'], fromId: string, toId: string, text: string, z: number,
): LinkerInstance | null {
  const a = elements[fromId] as ElementInstance | undefined
  const b = elements[toId] as ElementInstance | undefined
  if (!a || !b || isLinker(a) || isLinker(b)) return null
  const ac = { x: a.props.x + a.props.w / 2, y: a.props.y + a.props.h / 2 }
  const bc = { x: b.props.x + b.props.w / 2, y: b.props.y + b.props.h / 2 }
  const pa = nearestAnchor(a, bc.x, bc.y)
  const pb = nearestAnchor(b, ac.x, ac.y)
  const linker = createLinkerInstance(
    { id: a.id, x: pa.x, y: pa.y, angle: pa.angle },
    { id: b.id, x: pb.x, y: pb.y, angle: pb.angle },
    z,
  )
  linker.text = text
  linker.points = getLinkerPoints(linker, (id) => {
    const el = elements[id]
    return el && !isLinker(el) ? el.props : null
  })
  return linker
}

function hexToRgb(hex?: string | null): string | undefined {
  if (!hex) return undefined
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return undefined
  const n = parseInt(m[1]!, 16)
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`
}

function decodeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}

function shapeNameFromStyle(style: string): string {
  if (/shape=rhombus/.test(style)) return 'diamond'
  if (/ellipse=1|shape=ellipse/.test(style)) return 'ellipse'
  if (/shape=cylinder/.test(style)) return 'cylinder'
  if (/shape=document/.test(style)) return 'document'
  if (/shape=hexagon/.test(style)) return 'hexagon'
  if (/rounded=1/.test(style)) return 'roundRectangle'
  if (/shape=note|shape=folded/.test(style)) return 'note'
  return 'rectangle'
}

/** 解析 draw.io / mxGraphModel XML（支持多 diagram） */
export function parseDrawioXml(text: string): DocumentData {
  const parsed = new DOMParser().parseFromString(text, 'application/xml')
  if (parsed.querySelector('parsererror')) throw new Error('XML 解析失败')
  if (/compressed="true"/.test(text)) {
    throw new Error('该 draw.io 文件使用了压缩格式，请在 draw.io 中另存为「未压缩 XML」后重试')
  }
  const diagrams = [...parsed.querySelectorAll('diagram')]
  const targets = diagrams.length ? diagrams : [parsed.documentElement]
  const pages: PageRecord[] = []

  for (const [pi, node] of targets.entries()) {
    const cells = [...node.querySelectorAll('mxCell')]
    if (cells.length === 0) continue
    const idMap: Record<string, string> = {}
    const elements: DocumentData['elements'] = {}
    const rawEdges: Array<{ source: string; target: string; label: string }> = []
    let z = 0
    for (const cell of cells) {
      const id = cell.getAttribute('id') ?? ''
      if (!id || id === '0' || id === '1') continue
      const isVertex = cell.getAttribute('vertex') === '1'
      const isEdge = cell.getAttribute('edge') === '1'
      if (!isVertex && !isEdge) continue
      const style = cell.getAttribute('style') ?? ''
      const value = decodeXml(cell.getAttribute('value') ?? '').replace(/<[^>]+>/g, '').trim()
      if (isVertex) {
        const geo = cell.querySelector('mxGeometry')
        const x = Number(geo?.getAttribute('x') ?? 0)
        const y = Number(geo?.getAttribute('y') ?? 0)
        const w = Number(geo?.getAttribute('width') ?? 80)
        const h = Number(geo?.getAttribute('height') ?? 40)
        const el = makeShape(shapeNameFromStyle(style), x, y, w, h, value, z++)
        const fill = hexToRgb(/fillColor=([^;]+)/.exec(style)?.[1])
        const stroke = hexToRgb(/strokeColor=([^;]+)/.exec(style)?.[1])
        const fontColor = hexToRgb(/fontColor=([^;]+)/.exec(style)?.[1])
        if (fill) el.fillStyle = { ...el.fillStyle, type: 'solid', color: fill }
        if (stroke) el.lineStyle = { ...el.lineStyle, lineColor: stroke }
        if (fontColor) el.fontStyle = { ...el.fontStyle, color: fontColor }
        const fontSize = Number(/fontSize=([^;]+)/.exec(style)?.[1] ?? 0)
        if (fontSize > 0) el.fontStyle = { ...el.fontStyle, size: fontSize }
        el.link = decodeXml(/link=([^;]+)/.exec(style)?.[1] ?? '')
        idMap[id] = el.id
        elements[el.id] = el
      } else {
        rawEdges.push({ source: cell.getAttribute('source') ?? '', target: cell.getAttribute('target') ?? '', label: value })
      }
    }
    for (const e of rawEdges) {
      const from = idMap[e.source]
      const to = idMap[e.target]
      if (!from || !to) continue
      const linker = connect(elements, from, to, e.label, z++)
      if (linker) elements[linker.id] = linker
    }
    const title = node.getAttribute('name') || `页面 ${pi + 1}`
    const pageConfig = createDefaultPageConfig({ title })
    pages.push(createPageRecord(pageConfig, elements, title))
  }
  if (pages.length === 0) throw new Error('未在 XML 中找到可导入的图形')
  return {
    ...createEmptyDocument(),
    pages,
    page: pages[0]!.page,
    elements: pages[0]!.elements,
    activePageId: pages[0]!.id,
  }
}

// ── Mermaid flowchart ────────────────────────────────────────
interface MermaidNode { key: string; label: string; shape: string }

export function parseMermaid(text: string): DocumentData {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(flowchart|graph|%%)/i.test(l))
  const nodes = new Map<string, MermaidNode>()
  const edges: Array<{ from: string; to: string; label: string }> = []
  const ensureNode = (raw: string) => {
    const key = raw.split(/[({[]/)[0]!.trim()
    if (!key) return ''
    if (!nodes.has(key)) {
      const rest = raw.slice(key.length).trim()
      const shape = rest.startsWith('{') ? 'diamond' : rest.startsWith('(') ? 'ellipse' : 'roundRectangle'
      const label = rest.replace(/^[[{(]|[\]})]$/g, '').trim() || key
      nodes.set(key, { key, label, shape })
    }
    return key
  }
  for (const line of lines) {
    // A[文本] -->|条件| B{判断}
    const arrow = line.match(/^(.+?)\s*(?:-->|-\.->|---)\s*(?:\|([^|]*)\|\s*)?(.+)$/)
    if (arrow) {
      const from = ensureNode(arrow[1]!)
      const to = ensureNode(arrow[3]!)
      if (from && to) edges.push({ from, to, label: arrow[2] ?? '' })
    } else {
      ensureNode(line)
    }
  }
  if (nodes.size === 0) throw new Error('未识别到 Mermaid 节点')
  // 简单分层：BFS 深度 → y，同层顺序 → x
  const depth = new Map<string, number>()
  const roots = [...nodes.keys()].filter((k) => !edges.some((e) => e.to === k))
  const queue = roots.length ? roots : [nodes.keys().next().value!]
  for (const r of queue) depth.set(r, 0)
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]!
    for (const e of edges.filter((e) => e.from === cur)) {
      if (depth.has(e.to)) continue
      depth.set(e.to, (depth.get(cur) ?? 0) + 1)
      queue.push(e.to)
    }
  }
  for (const k of nodes.keys()) if (!depth.has(k)) depth.set(k, 0)
  const elements: DocumentData['elements'] = {}
  const idMap: Record<string, string> = {}
  const byDepth = new Map<number, string[]>()
  for (const k of nodes.keys()) {
    const d = depth.get(k)!
    byDepth.set(d, [...(byDepth.get(d) ?? []), k])
  }
  let z = 0
  for (const [d, keys] of [...byDepth.entries()].sort((a, b) => a[0] - b[0])) {
    keys.forEach((k, i) => {
      const n = nodes.get(k)!
      const el = makeShape(n.shape, 100 + i * 220, 80 + d * 160, 150, 70, n.label, z++)
      idMap[k] = el.id
      elements[el.id] = el
    })
  }
  for (const e of edges) {
    const linker = connect(elements, idMap[e.from]!, idMap[e.to]!, e.label, z++)
    if (linker) elements[linker.id] = linker
  }
  return { ...createEmptyDocument('Mermaid 导入'), elements }
}

// ── SQL DDL ──────────────────────────────────────────────────
export function parseSql(text: string): DocumentData {
  const tables: Array<{ name: string; columns: string[] }> = []
  const fks: Array<{ from: string; column: string; to: string }> = []
  const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?(\w+)[`"]?\s*\(([\s\S]*?)\)\s*;/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const name = m[1]!
    const columns: string[] = []
    for (const line of m[2]!.split(/\n|,/)) {
      const row = line.trim().replace(/[`"]/g, '')
      if (!row) continue
      const fk = /FOREIGN\s+KEY\s*\(\s*(\w+)\s*\)\s*REFERENCES\s+(\w+)\s*\(\s*\w+\s*\)/i.exec(row)
      if (fk) { fks.push({ from: name, column: fk[1]!, to: fk[2]! }); continue }
      if (/^(PRIMARY|UNIQUE|KEY|CONSTRAINT|INDEX|CHECK)/i.test(row)) continue
      columns.push(row.replace(/\s+/g, ' ').slice(0, 42))
    }
    tables.push({ name, columns })
  }
  if (tables.length === 0) throw new Error('未识别到 CREATE TABLE 语句')
  const elements: DocumentData['elements'] = {}
  const idMap: Record<string, string> = {}
  let z = 0
  tables.forEach((table, i) => {
    const h = 44 + table.columns.length * 22
    const el = makeShape('rectangle', 100 + (i % 4) * 280, 100 + Math.floor(i / 4) * 340, 220, h,
      [table.name, ...table.columns].join('\n'), z++)
    el.fontStyle = { ...el.fontStyle, textAlign: 'left', size: 12 }
    el.textBlock = [{ position: { x: 12, y: 6, w: 'w-24', h: 'h-12' }, text: [table.name, ...table.columns].join('\n') }]
    idMap[table.name] = el.id
    elements[el.id] = el
  })
  for (const fk of fks) {
    if (!idMap[fk.from] || !idMap[fk.to]) continue
    const l = connect(elements, idMap[fk.from]!, idMap[fk.to]!, fk.column, z++)
    if (l) elements[l.id] = l
  }
  return { ...createEmptyDocument('SQL 导入'), elements }
}

// ── CSV / TSV ────────────────────────────────────────────────
export function parseCsv(text: string): DocumentData {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? ''
  const delim = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ','
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((line) =>
    line.split(delim).map((cell) => cell.trim().replace(/^"|"$/g, '')),
  )
  if (rows.length === 0) throw new Error('CSV 内容为空')
  const colCount = Math.max(...rows.map((r) => r.length))
  const elements: DocumentData['elements'] = {}
  let z = 0
  rows.forEach((row, ri) => {
    for (let ci = 0; ci < colCount; ci++) {
      const el = makeShape(ri === 0 ? 'roundRectangle' : 'rectangle', 80 + ci * 150, 80 + ri * 40,
        146, 36, row[ci] ?? '', z++)
      el.fontStyle = { ...el.fontStyle, bold: ri === 0, size: 12 }
      elements[el.id] = el
    }
  })
  return { ...createEmptyDocument('表格导入'), elements }
}

/** 根据文件后缀/内容自动识别并解析 */
export async function parseImportedFile(file: File): Promise<ImportedDocument> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.json') || name.endsWith('.efd')) {
    const doc = parseDocumentFile(await file.text())
    if (!doc) throw new Error('工程文件结构不合法')
    return { doc, kind: 'efd', summary: `${Object.keys(doc.elements).length} 个元素${doc.pages?.length ? ` · ${doc.pages.length} 页` : ''}` }
  }
  const text = await file.text()
  if (name.endsWith('.xml') || name.endsWith('.drawio') || name.endsWith('.mxgraph')) {
    const doc = parseDrawioXml(text)
    return { doc, kind: 'drawio', summary: `${doc.pages?.length ?? 1} 页 · ${Object.keys(doc.elements).length} 个元素` }
  }
  if (name.endsWith('.sql')) {
    const doc = parseSql(text)
    return { doc, kind: 'sql', summary: `${Object.keys(doc.elements).length} 个元素` }
  }
  if (name.endsWith('.csv') || name.endsWith('.tsv')) {
    const doc = parseCsv(text)
    return { doc, kind: 'csv', summary: `${Object.keys(doc.elements).length} 个单元格` }
  }
  if (/^\s*(flowchart|graph)\b/i.test(text) || /-->|---/.test(text)) {
    const doc = parseMermaid(text)
    return { doc, kind: 'mermaid', summary: `${Object.keys(doc.elements).length} 个元素` }
  }
  const doc = parseCsv(text)
  return { doc, kind: 'csv', summary: `${Object.keys(doc.elements).length} 个单元格` }
}

/** 文本粘贴导入（弹窗里选类型） */
export function parseImportedText(text: string, kind: 'mermaid' | 'sql' | 'csv'): DocumentData {
  if (kind === 'mermaid') return parseMermaid(text)
  if (kind === 'sql') return parseSql(text)
  return parseCsv(text)
}
