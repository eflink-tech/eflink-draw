// 统一导出层：图片（PNG/JPEG/WebP）、SVG、PDF、HTML、XML(.drawio)、工程文件(.efd.json)。
// 所有格式共用「可导出文档」口径：隐藏图层剔除、页面按导出选项裁切。
import {
  isLinker, rgbToCSS, type DocumentData, type ElementInstance, type LayerRecord, type LinkerInstance,
} from '@/types'
import { computeContentBounds } from '@/core/editor/contentBounds'
import { computePageRect } from '@/core/editor/grid'
import { evaluateExpression } from '@/core/utils/expression'
import { getPathActions, parsePathSegment } from '@/core/utils/pathActions'
import { renderDocumentToDataUrl } from '@/core/editor/renderDocumentImage'
import { serializeDocumentFile } from '@/core/editor/fileOps'

export type ImageFormat = 'png' | 'jpeg' | 'webp'
export type ExportFormat = ImageFormat | 'svg' | 'pdf' | 'html' | 'xml' | 'efd'

export interface ExportOptions {
  /** 图片倍率，默认 2 */
  scale?: number
  /** 图片质量（jpeg/webp），默认 0.92 */
  quality?: number
  /** true = 整页（默认）；false = 裁到内容外接框 */
  fullPage?: boolean
  /** 内容裁切时的四周留白（世界坐标） */
  padding?: number
  /** 透明背景（仅图片/SVG） */
  transparent?: boolean
  /** PDF 页面：custom = 按画板尺寸，a4 = A4 横向自适应 */
  pdfPage?: 'custom' | 'a4'
}

/** 隐藏图层不进导出；返回浅拷贝文档 */
export function exportableDocument(doc: DocumentData, layers: LayerRecord[]): DocumentData {
  const elements: DocumentData['elements'] = {}
  for (const el of Object.values(doc.elements)) {
    if (!isLinker(el) && el.attribute?.visible === false) continue
    const layer = layers.find((l) => l.id === (el.layerId ?? layers[0]?.id))
    if (layer?.visible === false) continue
    elements[el.id] = el
  }
  return { ...doc, elements }
}

/** 导出区域（世界坐标） */
export function exportArea(doc: DocumentData, opts: ExportOptions) {
  if (opts.fullPage !== false) {
    const rect = computePageRect(doc.page)
    return { x: 0, y: 0, width: Math.max(1, Math.ceil(rect.width)), height: Math.max(1, Math.ceil(rect.height)) }
  }
  const bounds = computeContentBounds(doc)
  if (!bounds) return { x: 0, y: 0, width: 1, height: 1 }
  const p = opts.padding ?? 0
  return {
    x: bounds.minX - p,
    y: bounds.minY - p,
    width: Math.max(1, Math.ceil(bounds.maxX - bounds.minX + p * 2)),
    height: Math.max(1, Math.ceil(bounds.maxY - bounds.minY + p * 2)),
  }
}

export async function exportImage(
  doc: DocumentData,
  layers: LayerRecord[],
  format: ImageFormat,
  opts: ExportOptions = {},
): Promise<string> {
  const view = exportableDocument(doc, layers)
  if (opts.transparent) view.page = { ...view.page, backgroundColor: 'transparent' }
  return renderDocumentToDataUrl(view, {
    pixelRatio: opts.scale ?? 2,
    mimeType: `image/${format}`,
    quality: opts.quality ?? 0.92,
    fullPage: opts.fullPage !== false,
    padding: opts.padding ?? 0,
  })
}

// ── SVG ──────────────────────────────────────────────────────
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function pathData(actions: ReturnType<typeof getPathActions>, w: number, h: number): string {
  const e = (d: number | string) => evaluateExpression(d, { w, h })
  const parts: string[] = []
  for (const a of actions) {
    if (a.action === 'move') parts.push(`M${e(a.x)},${e(a.y)}`)
    else if (a.action === 'line') parts.push(`L${e(a.x)},${e(a.y)}`)
    else if (a.action === 'curve') {
      parts.push(`C${e(a.x1)},${e(a.y1)} ${e(a.x2)},${e(a.y2)} ${e(a.x)},${e(a.y)}`)
    } else if (a.action === 'quadraticCurve') parts.push(`Q${e(a.x1)},${e(a.y1)} ${e(a.x)},${e(a.y)}`)
    else if (a.action === 'close') parts.push('Z')
  }
  return parts.join(' ')
}

function flipTransform(el: ElementInstance): string {
  if (!el.flipX && !el.flipY) return ''
  const cx = el.props.x + el.props.w / 2
  const cy = el.props.y + el.props.h / 2
  return ` transform="translate(${cx},${cy}) scale(${el.flipX ? -1 : 1},${el.flipY ? -1 : 1}) translate(${-cx},${-cy})"`
}

function svgTexts(el: ElementInstance): string {
  const { x, y, w, h } = el.props
  const out: string[] = []
  for (const block of el.textBlock ?? []) {
    const p = block.position
    const bx = x + evaluateExpression(p.x, { w, h })
    const by = y + evaluateExpression(p.y, { w, h })
    const bw = evaluateExpression(p.w, { w, h })
    const bh = evaluateExpression(p.h, { w, h })
    const font = el.fontStyle ?? {}
    const align = font.textAlign === 'left' ? 'start' : font.textAlign === 'right' ? 'end' : 'middle'
    const baseline = font.vAlign === 'top' ? 'hanging' : font.vAlign === 'bottom' ? 'auto' : 'central'
    const size = font.size ?? 13
    const lines = String(block.text ?? '').split('\n')
    const lineH = size * 1.25
    const startY = font.vAlign === 'top' ? by + size : font.vAlign === 'bottom' ? by + bh - (lines.length - 1) * lineH : by + bh / 2 - ((lines.length - 1) * lineH) / 2
    const tspans = lines.map((line, i) =>
      `<tspan x="${bx + bw / (align === 'start' ? 1 : align === 'end' ? 1 : 2)}" y="${startY + i * lineH}">${esc(line)}</tspan>`,
    ).join('')
    if (!lines.some((l) => l.trim())) continue
    out.push(
      `<text text-anchor="${align}" dominant-baseline="${baseline}" font-family="${esc(font.fontFamily ?? 'Arial')}" font-size="${size}" font-weight="${font.bold ? 'bold' : 'normal'}" font-style="${font.italic ? 'italic' : 'normal'}"${font.underline ? ' text-decoration="underline"' : ''} fill="${font.color ? rgbToCSS(font.color) : '#323232'}"${flipTransform(el)}>${tspans}</text>`,
    )
  }
  return out.join('')
}

function svgElement(el: ElementInstance, defs: string[]): string {
  const { x, y, w, h } = el.props
  const t = flipTransform(el)
  if (el.name === 'image' && el.imageSrc) {
    const fit = el.imageMode === 'stretch' ? 'none' : el.imageMode === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet'
    const link = el.link ? `<a href="${esc(el.link)}" target="_blank">` : ''
    const img = `<image x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${fit}" href="${esc(el.imageSrc)}"${t}/>`
    return link ? `${link}${img}</a>` : img
  }
  const fill = el.fillStyle ?? { type: 'solid', color: '255,255,255' }
  let fillAttr = 'none'
  if (fill.type === 'solid' && fill.color) fillAttr = rgbToCSS(fill.color)
  else if (fill.type === 'gradient') {
    const gid = `grad-${el.id}`
    const stops = `<stop offset="0%" stop-color="${rgbToCSS(fill.beginColor ?? '255,255,255')}"/><stop offset="100%" stop-color="${rgbToCSS(fill.endColor ?? '200,200,200')}"/>`
    if (fill.gradientType === 'radial') defs.push(`<radialGradient id="${gid}">${stops}</radialGradient>`)
    else {
      const rad = ((fill.angle ?? 0) * Math.PI) / 180
      defs.push(`<linearGradient id="${gid}" x1="${0.5 - Math.cos(rad) / 2}" y1="${0.5 - Math.sin(rad) / 2}" x2="${0.5 + Math.cos(rad) / 2}" y2="${0.5 + Math.sin(rad) / 2}">${stops}</linearGradient>`)
    }
    fillAttr = `url(#${gid})`
  }
  const stroke = el.lineStyle?.lineColor ? rgbToCSS(el.lineStyle.lineColor) : '#323232'
  const sw = el.lineStyle?.lineWidth ?? 0
  const dash = el.lineStyle?.lineStyle === 'dashed' ? ' stroke-dasharray="8 4"'
    : el.lineStyle?.lineStyle === 'dot' ? ' stroke-dasharray="2 3"'
    : el.lineStyle?.lineStyle === 'dotdash' ? ' stroke-dasharray="2 3 8 4"' : ''
  const ss = el.shapeStyle
  const shadow = ss?.shadowEnabled
    ? ` filter="url(#shadow-${el.id})"` : ''
  if (ss?.shadowEnabled) {
    defs.push(`<filter id="shadow-${el.id}"><feDropShadow dx="${ss.shadowOffsetX ?? 0}" dy="${ss.shadowOffsetY ?? 0}" stdDeviation="${(ss.shadowBlur ?? 0) / 2}" flood-color="${ss.shadowColor ? rgbToCSS(ss.shadowColor) : '#00000080'}"/></filter>`)
  }
  const parts: string[] = []
  for (const seg of el.path ?? []) {
    const s = parsePathSegment(seg)
    const segmentFill = s.fillStyle?.type === 'none' ? 'none' : s.fillStyle?.color ? rgbToCSS(s.fillStyle.color) : fillAttr
    const segStroke = s.lineStyle?.lineColor ? rgbToCSS(s.lineStyle.lineColor) : stroke
    parts.push(
      `<path d="${pathData(getPathActions(seg), w, h)}" fill="${segmentFill}" fill-rule="${s.fillRule ?? 'nonzero'}" stroke="${segStroke}" stroke-width="${s.lineStyle?.lineWidth ?? sw}"${dash}/>`,
    )
  }
  const body = `<g opacity="${el.shapeStyle?.alpha ?? 1}"${shadow}${t}>${parts.join('')}${svgTexts(el)}</g>`
  return el.link && el.name !== 'image'
    ? `<a href="${esc(el.link)}" target="_blank">${body}</a>` : body
}

function svgLinker(l: LinkerInstance): string {
  const pts = l.points.length >= 2 ? l.points : [l.from, l.to]
  const d = l.linkerType === 'curve' && pts.length >= 3
    ? `M${pts[0]!.x},${pts[0]!.y} ` + pts.slice(1).map((p) => `L${p.x},${p.y}`).join(' ')
    : `M${pts[0]!.x},${pts[0]!.y} ` + pts.slice(1).map((p) => `L${p.x},${p.y}`).join(' ')
  const color = l.lineStyle.lineColor ? rgbToCSS(l.lineStyle.lineColor) : '#323232'
  const sw = l.lineStyle.lineWidth ?? 1.5
  const end = l.lineStyle.endArrowStyle && l.lineStyle.endArrowStyle !== 'none'
    ? ' marker-end="url(#arrow-end)"' : ''
  const begin = l.lineStyle.beginArrowStyle && l.lineStyle.beginArrowStyle !== 'none'
    ? ' marker-start="url(#arrow-end)"' : ''
  const label = l.text
    ? (() => {
        const p = l.textPos ?? {
          x: (l.from.x + l.to.x) / 2,
          y: (l.from.y + l.to.y) / 2,
        }
        const size = l.fontStyle?.size ?? 13
        return `<text x="${p.x}" y="${p.y - 6}" text-anchor="middle" font-size="${size}" font-family="Arial" fill="${l.fontStyle?.color ? rgbToCSS(l.fontStyle.color) : '#323232'}">${esc(l.text)}</text>`
      })()
    : ''
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${sw}"${begin}${end}/>${label}`
}

export function exportSvg(doc: DocumentData, layers: LayerRecord[], opts: ExportOptions = {}): string {
  const view = exportableDocument(doc, layers)
  const area = exportArea(view, opts)
  const defs: string[] = [
    '<marker id="arrow-end" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#323232"/></marker>',
  ]
  const linkers = Object.values(view.elements).filter((el): el is LinkerInstance => isLinker(el))
  const shapes = Object.values(view.elements)
    .filter((el): el is ElementInstance => !isLinker(el))
    .sort((a, b) => a.props.zindex - b.props.zindex)
  const bg = opts.transparent || view.page.backgroundColor === 'transparent' ? '' :
    `<rect x="${area.x}" y="${area.y}" width="${area.width}" height="${area.height}" fill="${rgbToCSS(view.page.backgroundColor)}"/>`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${area.width}" height="${area.height}" viewBox="${area.x} ${area.y} ${area.width} ${area.height}">\n<defs>${defs.join('')}</defs>\n${bg}${linkers.map(svgLinker).join('')}${shapes.map((el) => svgElement(el, defs)).join('')}\n</svg>`
}

// ── PDF（纯前端最小 PDF 写入器：JPEG 图像页）───────────────────
function base64ToBinary(b64: string): string {
  const raw = atob(b64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!)
  return s
}

export async function exportPdf(
  doc: DocumentData,
  layers: LayerRecord[],
  opts: ExportOptions = {},
): Promise<Blob> {
  const view = exportableDocument(doc, layers)
  const area = exportArea(view, opts)
  const dataUrl = await exportImage(view, layers, 'jpeg', { ...opts, transparent: false, scale: opts.scale ?? 2 })
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const imgBytes = base64ToBinary(b64)
  // 图像像素尺寸由 scale 推得；PDF 页面用 pt（1px = 0.75pt），A4 时等比缩放
  const pxW = area.width * (opts.scale ?? 2)
  const pxH = area.height * (opts.scale ?? 2)
  let pageW = pxW * 0.75
  let pageH = pxH * 0.75
  if (opts.pdfPage === 'a4') {
    const maxW = 842 - 48
    const maxH = 595 - 48
    const k = Math.min(maxW / pageW, maxH / pageH, 1)
    pageW *= k
    pageH *= k
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    `<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n${imgBytes}\nendstream`,
    `<< /Length ${`q ${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm /Im0 Do Q\n`.length} >>\nstream\nq ${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm /Im0 Do Q\nendstream`,
  ]
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(pdf.length)
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  const bytes = new Uint8Array(pdf.length)
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xff
  return new Blob([bytes], { type: 'application/pdf' })
}

// ── HTML（内嵌图片 + 可点击链接热区）───────────────────────────
export async function exportHtml(
  doc: DocumentData,
  layers: LayerRecord[],
  opts: ExportOptions = {},
): Promise<string> {
  const view = exportableDocument(doc, layers)
  const area = exportArea(view, opts)
  const dataUrl = await exportImage(view, layers, 'png', opts)
  const hotspots = Object.values(view.elements)
    .filter((el): el is ElementInstance => !isLinker(el) && !!el.link)
    .map((el) => {
      const left = ((el.props.x - area.x) / area.width) * 100
      const top = ((el.props.y - area.y) / area.height) * 100
      const w = (el.props.w / area.width) * 100
      const h = (el.props.h / area.height) * 100
      return `<a class="hotspot" href="${esc(el.link)}" target="_blank" rel="noopener" title="${esc(el.tooltip ?? el.title)}" style="left:${left}%;top:${top}%;width:${w}%;height:${h}%"></a>`
    }).join('')
  return `<!DOCTYPE html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(view.page.title ?? 'Diagram')}</title>\n<style>body{margin:0;padding:24px;background:#f5f5f5;font-family:system-ui,sans-serif}.canvas{position:relative;display:inline-block;max-width:100%;box-shadow:0 2px 12px #0002;background:#fff}img{display:block;max-width:100%;height:auto}.hotspot{position:absolute;border-radius:4px}.hotspot:hover{outline:2px solid #2b7fff88;background:#2b7fff11}</style></head>\n<body><div class="canvas"><img src="${dataUrl}" alt="${esc(view.page.title ?? 'Diagram')}"/>${hotspots}</div></body></html>`
}

// ── draw.io XML ──────────────────────────────────────────────
function shapeStyleOf(el: ElementInstance): string {
  const parts: string[] = []
  const fill = el.fillStyle?.type === 'solid' && el.fillStyle.color
    ? `#${el.fillStyle.color.split(',').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
    : 'none'
  const stroke = el.lineStyle?.lineColor
    ? `#${el.lineStyle.lineColor.split(',').map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`
    : '#323232'
  parts.push(`fillColor=${fill}`, `strokeColor=${stroke}`, `strokeWidth=${el.lineStyle?.lineWidth ?? 1.5}`)
  if (el.name === 'roundRectangle' || el.name === 'terminator') parts.push('rounded=1')
  if (el.name === 'diamond' || el.name === 'decision') parts.push('shape=rhombus')
  if (el.name === 'ellipse') parts.push('ellipse=1')
  if (el.name === 'cylinder' || el.name === 'storedData') parts.push('shape=cylinder3')
  return parts.join(';') + ';'
}

export function exportXml(doc: DocumentData, layers: LayerRecord[]): string {
  const pages = doc.pages?.length ? doc.pages : [{
    id: 'single', name: doc.page.title ?? 'Diagram', page: doc.page,
    elements: doc.elements, layers,
  }]
  const diagrams = pages.map((p) => {
    const view = exportableDocument({ ...doc, page: p.page, elements: p.elements }, p.layers ?? layers)
    const cells = Object.values(view.elements)
      .filter((el) => !isLinker(el))
      .sort((a, b) => a.props.zindex - b.props.zindex)
      .map((el) => {
        const shape = el as ElementInstance
        const value = (shape.textBlock ?? []).map((b) => b.text).join('\n').trim()
        const linkAttr = shape.link ? `link="${esc(shape.link)}"` : ''
        return `<mxCell id="${esc(shape.id)}" value="${esc(value)}" style="${esc(shapeStyleOf(shape))}" vertex="1" parent="1" ${linkAttr}><mxGeometry x="${shape.props.x}" y="${shape.props.y}" width="${shape.props.w}" height="${shape.props.h}" as="geometry"/></mxCell>`
      })
    const edges = Object.values(view.elements).filter((el): el is LinkerInstance => isLinker(el)).map((l) => {
      const src = l.from.id ? ` source="${esc(l.from.id)}"` : ''
      const tgt = l.to.id ? ` target="${esc(l.to.id)}"` : ''
      const points = l.points?.length
        ? `<Array as="points">${l.points.map((p) => `<mxPoint x="${p.x}" y="${p.y}"/>`).join('')}</Array>`
        : ''
      return `<mxCell id="${esc(l.id)}" value="${esc(l.text)}" style="edgeStyle=orthogonalEdgeStyle;rounded=0;endArrow=block;" edge="1" parent="1"${src}${tgt}><mxGeometry relative="1" as="geometry">${points}</mxGeometry></mxCell>`
    })
    return `<diagram id="${esc(p.id)}" name="${esc(p.name)}"><mxGraphModel dx="800" dy="600" grid="1" gridSize="10" page="1" pageWidth="${p.page.width}" pageHeight="${p.page.height}"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}${edges.join('')}</root></mxGraphModel></diagram>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="eflink.tech" version="21.0.0">${diagrams}</mxfile>`
}

export async function exportDocument(
  doc: DocumentData,
  layers: LayerRecord[],
  format: ExportFormat,
  opts: ExportOptions = {},
): Promise<{ blob: Blob; filename: string }> {
  const title = (doc.page.title ?? 'diagram').replace(/[\\/:*?"<>|]/g, '').slice(0, 60) || 'diagram'
  const ext = format === 'jpeg' ? 'jpg' : format
  const filename = `${title}.${ext}`
  if (format === 'svg') return { blob: new Blob([exportSvg(doc, layers, opts)], { type: 'image/svg+xml' }), filename }
  if (format === 'xml') return { blob: new Blob([exportXml(doc, layers)], { type: 'application/xml' }), filename }
  if (format === 'efd') return { blob: new Blob([serializeDocumentFile(doc)], { type: 'application/json' }), filename }
  if (format === 'pdf') return { blob: await exportPdf(doc, layers, opts), filename }
  if (format === 'html') return { blob: new Blob([await exportHtml(doc, layers, opts)], { type: 'text/html' }), filename }
  const url = await exportImage(doc, layers, format, opts)
  const res = await fetch(url)
  return { blob: await res.blob(), filename }
}
