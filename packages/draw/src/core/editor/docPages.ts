// 多页与图层辅助：页面切换前把活动页同步回 pages，保存/导出时收集完整文档。
// 设计约束：既有编辑动作只改 document.page / document.elements，避免侵入历史栈与所有 mutation。
import {
  createDefaultLayer,
  createPageRecord,
  type DocumentData,
  type ElementInstance,
  type LayerRecord,
  type LinkerInstance,
  type PageConfig,
  type PageRecord,
} from '@/types'
import { isLinker } from '@/types'

/** 由文档得到页列表（兼容旧单页文档） */
export function pagesOf(doc: DocumentData): PageRecord[] {
  if (doc.pages?.length) return doc.pages
  return [createPageRecord(doc.page, doc.elements, doc.page.title)]
}

/** 由文档得到图层列表（兼容旧文档） */
export function layersOf(doc: DocumentData): LayerRecord[] {
  const pages = doc.pages
  if (pages?.length) {
    const id = doc.activePageId ?? pages[0]!.id
    const active = pages.find((p) => p.id === id) ?? pages[0]!
    return active.layers?.length ? active.layers : [createDefaultLayer()]
  }
  return [createDefaultLayer()]
}

/** 把当前活动页快照写回 pages（不修改入参） */
export function syncActivePage(
  pages: PageRecord[],
  activePageId: string,
  page: PageConfig,
  elements: DocumentData['elements'],
  layers: LayerRecord[],
  name?: string,
): PageRecord[] {
  const next = pages.map((p) => ({ ...p }))
  const idx = next.findIndex((p) => p.id === activePageId)
  const snapshot: PageRecord = {
    id: activePageId,
    name: name ?? next[idx]?.name ?? page.title ?? '未命名图表',
    page: JSON.parse(JSON.stringify(page)) as PageConfig,
    elements: JSON.parse(JSON.stringify(elements)) as DocumentData['elements'],
    layers: JSON.parse(JSON.stringify(layers)) as LayerRecord[],
  }
  if (idx >= 0) next[idx] = snapshot
  else next.push(snapshot)
  return next
}

/** 收集完整文档（保存/导出用）：活动页快照进 pages，保留其余页 */
export function collectDocument(
  doc: DocumentData,
  activePageId: string,
  layers: LayerRecord[],
): DocumentData {
  return {
    ...doc,
    pages: syncActivePage(pagesOf(doc), activePageId, doc.page, doc.elements, layers, doc.page.title),
    activePageId,
    meta: { ...doc.meta, activePageId },
  }
}

/** 元素在其图层中是否可交互（图层锁定优先级高于元素自身） */
export function isElementLockedByLayer(
  el: ElementInstance | LinkerInstance,
  layers: LayerRecord[],
): boolean {
  const layer = layers.find((l) => l.id === (el.layerId ?? layers[0]?.id))
  return el.locked || layer?.locked === true
}

/** 元素是否因图层隐藏而不可见 */
export function isElementHiddenByLayer(
  el: ElementInstance | LinkerInstance,
  layers: LayerRecord[],
): boolean {
  if (!isLinker(el) && el.attribute?.visible === false) return true
  const layer = layers.find((l) => l.id === (el.layerId ?? layers[0]?.id))
  return layer?.visible === false
}

/** 给渲染器用的元素视图：隐藏图层剔除、锁定图层置为 locked（不改 store 数据） */
export function withLayerFlags<T extends ElementInstance | LinkerInstance>(
  el: T,
  layers: LayerRecord[],
): T | null {
  if (isElementHiddenByLayer(el, layers)) return null
  if (isLinker(el)) {
    return isElementLockedByLayer(el, layers) && !el.locked ? { ...el, locked: true } : el
  }
  return isElementLockedByLayer(el, layers) && !el.locked ? ({ ...el, locked: true } as T) : el
}
