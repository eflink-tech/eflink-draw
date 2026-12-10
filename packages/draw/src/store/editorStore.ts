import { create } from 'zustand'
import type {
  DocumentData, ElementInstance, LayerRecord, LinkerDraft, LinkerInstance, PageConfig, PageRecord,
} from '@/types'
import {
  createDefaultLayer, createDefaultPageConfig, createEmptyDocument, createPageRecord, DEFAULT_PAGE_TITLE, isLinker,
} from '@/types'
import { collectDocument, pagesOf, syncActivePage, withLayerFlags } from '@/core/editor/docPages'
import {
  attachedLinkerIds,
  deleteElementsInDoc,
  moveElementsInDoc,
  normalizeZIndex,
  resizeElementInDoc,
} from '@/core/editor/documentOps'
import { LINKER_FONT_DEFAULTS } from '@/core/editor/linker'
import { writeLinkerStyleMemory } from '@/core/editor/linkerStyleMemory'
import { resolveJunctionLinkers } from '@/core/editor/linkerJunction'
import { applyJunctionResolution, rectGetterOf } from '@/core/editor/documentOps'
import { resetManualRoute } from '@/core/editor/manualRoute'
import { expandGroupIds, newGroupId, remapGroupIdsForCopy } from '@/core/editor/groupOps'
import { saveDocumentToStorage, mirrorToRemote } from '@/core/editor/persistence'
import { preloadNetworkGroups } from '@/core/schema/shapes/networkLoader'
import { HistoryManager, applyCommand, reverseCommand, getPageFromCommand } from '@/core/editor/history'
import { alignShapes, applyShapeTransform, distributeShapes, matchSize } from '@/core/editor/alignmentOps'
import type { ActiveSwimlaneTarget } from '@/core/editor/swimlane'
import type { SeqMessageDraft } from '@/core/editor/seqMessage'

/** 剪贴板数据（复制时深拷贝的选中元素，含端点引用映射） */
export interface ClipboardData {
  shapes: ElementInstance[]
  linkers: LinkerInstance[]
  /** 原始 ID → 新 ID 映射（粘贴时恢复连线端点引用） */
  idMap: Record<string, string>
}

/** 全局历史管理器实例（store 外部创建，供所有方法使用） */
export const historyManager: HistoryManager = new HistoryManager(() => {
  // 延迟获取，避免循环引用
  return useEditorStore.getState().document.elements
})

/** 排列操作的公共落库：换元素表 + 单条 update 历史（changedIds 覆盖被联动路由的连线） */
function commitAlign(
  state: EditorState,
  elements: Record<string, ElementInstance | LinkerInstance>,
  changedIds: string[],
): Partial<EditorState> {
  if (changedIds.length === 0) return state
  const shapes = changedIds
    .map((id) => state.document.elements[id])
    .filter((el): el is ElementInstance | LinkerInstance => el != null)
    .map((el) => JSON.parse(JSON.stringify(el)))
  const updates = changedIds
    .map((id) => elements[id])
    .filter((el): el is ElementInstance | LinkerInstance => el != null)
    .map((el) => JSON.parse(JSON.stringify(el)))
  historyManager.send('update', { shapes, updates })
  return { document: { ...state.document, elements }, isDirty: true }
}

/** 插入模板时与现有内容的间距 / 与页面边缘的最小留白 */
const INSERT_GAP = 80
const INSERT_PAGE_MARGIN = 40

/** 新图形落点：置于当前最顶层（否则 zindex=0 会掉到已有图形下面） */
function topZIndex(elements: DocumentData['elements']): number {
  return Math.max(0, ...Object.values(elements).map((e) => e.props.zindex)) + 1
}

/** 元素集合包围盒（连线取端点与折点） */
function boundsOf(elements: (ElementInstance | LinkerInstance)[]) {
  if (elements.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const el of elements) {
    if (isLinker(el)) {
      for (const p of [el.from, el.to, ...el.points]) {
        minX = Math.min(minX, p.x)
        minY = Math.min(minY, p.y)
        maxX = Math.max(maxX, p.x)
        maxY = Math.max(maxY, p.y)
      }
    } else {
      minX = Math.min(minX, el.props.x)
      minY = Math.min(minY, el.props.y)
      maxX = Math.max(maxX, el.props.x + el.props.w)
      maxY = Math.max(maxY, el.props.y + el.props.h)
    }
  }
  return { minX, minY, maxX, maxY }
}

interface Viewport {
  x: number
  y: number
  scale: number
}

interface EditorState {
  /** 当前文档数据 */
  document: DocumentData
  /** 多页列表（活动页与 document.page/elements 保持同步） */
  pages: PageRecord[]
  /** 当前活动页 id */
  activePageId: string
  /** 当前页的图层列表（顺序：前 = 底） */
  layers: LayerRecord[]
  /** 选中的元素 ID 集合（含图形与连线） */
  selectedIds: Set<string>
  /** 鼠标悬停的元素 ID */
  hoveredId: string | null
  /** 连线创建草稿（锚点拖拽中） */
  linkerDraft: LinkerDraft | null
  /** 文字编辑状态：block 为图形 textBlock 下标；连线为 -1；fresh 标记刚创建未输入的自由文本 */
  /** seg：连线的分段文字下标（block = -1 时有效） */
  textEdit: { id: string; block: number; fresh?: boolean; seg?: number } | null
  /** 泳道图中当前填色目标（画布点击标题带/泳道设定；工具栏的颜色按钮直接作用于它） */
  activeTarget: ActiveSwimlaneTarget | null
  /** 面板拖拽创建中的图形预览（creating_from_panel；位置由 panelDrag 直操） */
  creatingShape: ElementInstance | null
  /** UML 时序消息拖拽草稿（从激活条缘拉出；Canvas 渲染预览、mouseup 提交/取消） */
  seqDraft: SeqMessageDraft | null
  /** 剪贴板（复制时存入，粘贴时读取） */
  clipboard: ClipboardData | null
  /** 当前工具 */
  currentTool: 'select' | 'hand' | 'text' | 'linker' | 'freehand'
  /** 文档是否被修改（未保存） */
  isDirty: boolean
  /** 视口状态 */
  viewport: Viewport

  // Actions
  setDocument: (doc: DocumentData) => void
  /** ⌘S 保存：写 localStorage，成功后清除脏标记；失败返回 false */
  saveDocument: () => boolean

  // 多页
  switchPage: (id: string) => void
  addPage: () => void
  duplicatePage: (id: string) => void
  renamePage: (id: string, name: string) => void
  deletePage: (id: string) => void
  movePage: (id: string, delta: number) => void

  // 图层
  addLayer: () => void
  renameLayer: (id: string, name: string) => void
  toggleLayerVisible: (id: string) => void
  toggleLayerLock: (id: string) => void
  removeLayer: (id: string) => void
  moveLayer: (id: string, delta: number) => void
  assignSelectionToLayer: (id: string) => void

  /** 启动恢复：载入文档并清空历史栈、复位全部编辑态（不复用 setDocument） */
  loadDocument: (doc: DocumentData) => void
  /** 新建空白文档：清历史、复位编辑态、落盘覆盖自动保存 */
  newDocument: () => void
  /** 以模板文档新建：与 newDocument 同语义（清历史、落盘），但载入模板元素 */
  newDocumentFromTemplate: (doc: DocumentData) => void
  /** 把模板文档并入当前画布：整体放到现有内容右侧，页面按需扩张，单条历史 */
  insertDocument: (doc: DocumentData) => void
  selectElement: (id: string, multi?: boolean) => void
  clearSelection: () => void
  setHoveredId: (id: string | null) => void
  setActiveTarget: (target: ActiveSwimlaneTarget | null) => void
  setTool: (tool: EditorState['currentTool']) => void
  updateElement: (id: string, updates: Partial<ElementInstance>) => void
  resizeElement: (id: string, x: number, y: number, w: number, h: number) => void
  moveElements: (ids: string[], dx: number, dy: number) => void
  /** 批量设置选区（全选/框选入口；mode='add' 合并现有选区） */
  selectIds: (ids: string[], mode: 'replace' | 'add') => void
  /** 切换字体样式（加粗/斜体/下划线）：作用于全部选中图形与连线，单条历史 */
  toggleFontStyle: (key: 'bold' | 'italic' | 'underline') => void
  /** 移动元素但不记历史（供方向键连按批处理，配合 beginBatch/commitBatch） */
  moveElementsNoHistory: (ids: string[], dx: number, dy: number) => void
  /** ⌘G 组合：≥2 个未锁定图形编为新组；被抽空的旧组自动解散；单条历史 */
  groupSelected: () => void
  /** ⇧⌘G 取消组合：整组清除选中图形所属各组的 groupId；单条历史 */
  ungroupSelected: () => void
  addElement: (element: ElementInstance) => void
  addLinker: (linker: LinkerInstance) => void
  updateLinker: (id: string, updates: Partial<LinkerInstance>) => void
  /** 重置手动路由：清除 manualRoute 并按当前图形位置重新自动路由 */
  resetLinkerRoute: (id: string) => void
  deleteElement: (id: string) => void
  deleteElements: (ids: string[]) => void
  setLinkerDraft: (draft: LinkerDraft | null) => void
  copySelectedElements: () => void
  pasteElements: (offsetX?: number, offsetY?: number) => void
  setTextEdit: (v: { id: string; block: number; fresh?: boolean; seg?: number } | null) => void
  updatePage: (patch: Partial<PageConfig>) => void
  setCreatingShape: (el: ElementInstance | null) => void
  setSeqDraft: (d: SeqMessageDraft | null) => void
  updateViewport: (viewport: Partial<Viewport>) => void
  getVisibleElements: () => (ElementInstance | LinkerInstance)[]

  // 撤销重做
  undo: () => void
  redo: () => void
  canUndo: () => boolean
  canRedo: () => boolean

  // 批量控制（拖拽/调整大小时使用）
  beginBatch: (ids?: string[]) => void
  commitBatch: () => void

  // 层级调整
  layerShapes: (ids: string[], action: 'front' | 'back' | 'forward' | 'backward') => void

  // 排列：对齐/分布/匹配大小（≥2/≥3 个非连线未锁定图形；单条历史，附着连线联动）
  alignShapes: (ids: string[], dir: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => void
  distributeShapes: (ids: string[], dir: 'horizontal' | 'vertical') => void
  matchSize: (ids: string[], opts: { w?: boolean; h?: boolean }) => void

  // 锁定/解锁
  toggleLock: (ids: string[]) => void
  lockShapes: (ids: string[]) => void
  unlockShapes: (ids: string[]) => void

  // 格式刷
  brushData: {
    fillStyle?: ElementInstance['fillStyle']
    lineStyle?: ElementInstance['lineStyle']
    fontStyle?: ElementInstance['fontStyle']
  } | null
  startBrush: () => void
  applyBrush: (targetIds: string[]) => void
  cancelBrush: () => void
}

/** 从文档推导多页/图层启动状态（旧文档自动包一层单页） */
function docBootState(doc: DocumentData) {
  const pages = pagesOf(doc)
  const activePageId = doc.activePageId && pages.some((p) => p.id === doc.activePageId)
    ? doc.activePageId
    : pages[0]!.id
  const active = pages.find((p) => p.id === activePageId) ?? pages[0]!
  return {
    document: { ...doc, page: active.page, elements: active.elements },
    pages,
    activePageId,
    layers: active.layers?.length ? active.layers : [createDefaultLayer()],
  }
}

/** 换页/换文档时复位编辑态，避免选区/草稿指向旧元素 */
const resetEditState = {
  selectedIds: new Set<string>(),
  hoveredId: null,
  linkerDraft: null,
  textEdit: null,
  activeTarget: null,
  creatingShape: null,
  seqDraft: null,
  clipboard: null,
  currentTool: 'select' as const,
  brushData: null,
}

export const useEditorStore = create<EditorState>((set, get) => ({
  ...docBootState(createEmptyDocument()),
  selectedIds: new Set(),
  hoveredId: null,
  linkerDraft: null,
  textEdit: null,
  activeTarget: null,
  creatingShape: null,
  seqDraft: null,
  clipboard: null,
  currentTool: 'select',
  isDirty: false,
  brushData: null,
  // 初始视口：页面左上角对齐容器左上角（Canvas 组件可在首次渲染时居中）
  viewport: { x: 0, y: 0, scale: 1 },

  // 换文档必关编辑器：旧文档的编辑会话对新文档无意义（textEdit 必须指向当前文档内元素）
  setDocument: (doc) => {
    const boot = docBootState(doc)
    set({
      ...boot,
      document: { ...boot.document, elements: normalizeZIndex(boot.document.elements) },
      isDirty: false,
      textEdit: null,
    })
  },

  // ⌘S 保存：写 localStorage，成功后清除脏标记；失败保留 isDirty 提示未保存
  saveDocument: () => {
    const state = get()
    const full = collectDocument(state.document, state.activePageId, state.layers)
    const ok = saveDocumentToStorage(full)
    if (ok) {
      set({ document: full, isDirty: false })
      mirrorToRemote(full)
    }
    return ok
  },

  // 启动恢复：载入持久化文档。与 setDocument 的区别：
  // - 清空历史栈（持久化文档的撤销/重做对用户无意义）
  // - 复位全部编辑态（选区/草稿/剪贴板/工具/格式刷/悬停），避免指向旧文档元素
  loadDocument: (doc) => {
    historyManager.clear()
    // 图标品类矢量数据定向预载，仅服务于左侧面板；渲染不依赖（元素自带 path）
    void preloadNetworkGroups(doc.meta?.iconGroups ?? [])
    const boot = docBootState(doc)
    const next: DocumentData = { ...boot.document, elements: normalizeZIndex(boot.document.elements) }
    // 导入/版本恢复属于整份接管，必须立即落盘；否则 isDirty=false 会让自动保存跳过，刷新即丢失
    saveDocumentToStorage(next)
    mirrorToRemote(next)
    set({ ...boot, document: next, ...resetEditState, isDirty: false })
  },

  newDocument: () => {
    const doc = createEmptyDocument()
    const boot = docBootState(doc)
    historyManager.clear()
    saveDocumentToStorage(boot.document)
    mirrorToRemote(boot.document)
    set({ ...boot, ...resetEditState, isDirty: false })
  },

  newDocumentFromTemplate: (doc) => {
    // 模板文档自带全新 ID，直接接管；持久化与空白新建保持一致（刷新可恢复）
    const boot = docBootState(doc)
    const next: DocumentData = { ...boot.document, elements: normalizeZIndex(boot.document.elements) }
    historyManager.clear()
    saveDocumentToStorage(next)
    mirrorToRemote(next)
    set({ ...boot, document: next, ...resetEditState, isDirty: false })
  },

  // ── 多页 ──────────────────────────────
  switchPage: (id) => {
    const s = get()
    if (id === s.activePageId || !s.pages.some((p) => p.id === id)) return
    const pages = syncActivePage(s.pages, s.activePageId, s.document.page, s.document.elements, s.layers, s.document.page.title)
    const target = pages.find((p) => p.id === id)!
    historyManager.clear()
    set({
      pages,
      activePageId: id,
      document: { ...s.document, page: target.page, elements: target.elements },
      layers: target.layers?.length ? target.layers : [createDefaultLayer()],
      ...resetEditState,
      isDirty: true,
    })
  },

  addPage: () => {
    const s = get()
    const pages = syncActivePage(s.pages, s.activePageId, s.document.page, s.document.elements, s.layers, s.document.page.title)
    const page = createDefaultPageConfig({ title: `页面 ${pages.length + 1}` })
    const layers = [createDefaultLayer()]
    const record: PageRecord = createPageRecord(page, {}, `页面 ${pages.length + 1}`, layers)
    const all = [...pages, record]
    historyManager.clear()
    set({
      pages: all,
      activePageId: record.id,
      document: { ...s.document, page, elements: {} },
      layers,
      ...resetEditState,
      isDirty: true,
    })
  },

  duplicatePage: (id) => {
    const s = get()
    const pages = syncActivePage(s.pages, s.activePageId, s.document.page, s.document.elements, s.layers, s.document.page.title)
    const base = pages.find((p) => p.id === id)!
    const copy: PageRecord = {
      ...JSON.parse(JSON.stringify(base)),
      id: `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${base.name} 副本`,
      page: { ...base.page, title: `${base.page.title ?? DEFAULT_PAGE_TITLE} 副本` },
    }
    // 副本元素换发新 ID，连线的端点引用同步重映射
    const idMap: Record<string, string> = {}
    for (const el of Object.values(copy.elements)) {
      const old = el.id
      el.id = `el-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
      idMap[old] = el.id
    }
    for (const el of Object.values(copy.elements)) {
      if (!isLinker(el)) continue
      if (el.from.id) el.from.id = idMap[el.from.id] ?? null
      if (el.to.id) el.to.id = idMap[el.to.id] ?? null
    }
    const all = [...pages, copy]
    historyManager.clear()
    set({
      pages: all,
      activePageId: copy.id,
      document: { ...s.document, page: copy.page, elements: copy.elements },
      layers: copy.layers,
      ...resetEditState,
      isDirty: true,
    })
  },

  renamePage: (id, name) => {
    const s = get()
    set({
      pages: s.pages.map((p) => (p.id === id ? { ...p, name } : p)),
      document: id === s.activePageId ? { ...s.document, page: { ...s.document.page, title: name } } : s.document,
      isDirty: true,
    })
  },

  deletePage: (id) => {
    const s = get()
    if (s.pages.length <= 1) return
    const pages = syncActivePage(s.pages, s.activePageId, s.document.page, s.document.elements, s.layers, s.document.page.title)
    const all = pages.filter((p) => p.id !== id)
    if (all.length === pages.length) return
    historyManager.clear()
    if (id === s.activePageId) {
      const target = all[0]!
      set({
        pages: all,
        activePageId: target.id,
        document: { ...s.document, page: target.page, elements: target.elements },
        layers: target.layers,
        ...resetEditState,
        isDirty: true,
      })
    } else {
      set({ pages: all, isDirty: true })
    }
  },

  movePage: (id, delta) => {
    const s = get()
    const pages = syncActivePage(s.pages, s.activePageId, s.document.page, s.document.elements, s.layers, s.document.page.title)
    const from = pages.findIndex((p) => p.id === id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= pages.length) return
    const next = [...pages]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved!)
    set({ pages: next, isDirty: true })
  },

  // ── 图层 ──────────────────────────────
  addLayer: () => {
    const s = get()
    const layer = createDefaultLayer(`图层 ${s.layers.length + 1}`)
    set({ layers: [...s.layers, layer], isDirty: true })
  },

  renameLayer: (id, name) => {
    const s = get()
    set({ layers: s.layers.map((l) => (l.id === id ? { ...l, name } : l)), isDirty: true })
  },

  toggleLayerVisible: (id) => {
    const s = get()
    set({
      layers: s.layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)),
      selectedIds: new Set(),
      isDirty: true,
    })
  },

  toggleLayerLock: (id) => {
    const s = get()
    set({ layers: s.layers.map((l) => (l.id === id ? { ...l, locked: !l.locked } : l)), isDirty: true })
  },

  removeLayer: (id) => {
    const s = get()
    if (s.layers.length <= 1) return
    const layer = s.layers.find((l) => l.id === id)
    if (!layer) return
    const fallback = s.layers.find((l) => l.id !== id)!.id
    const elements = { ...s.document.elements }
    for (const el of Object.values(elements)) {
      if ((el.layerId ?? s.layers[0]?.id) !== id) continue
      // 删除图层时保留其内容，移到最底层图层，避免误删数据
      elements[el.id] = { ...el, layerId: fallback }
    }
    set({ layers: s.layers.filter((l) => l.id !== id), document: { ...s.document, elements }, isDirty: true })
  },

  moveLayer: (id, delta) => {
    const s = get()
    const from = s.layers.findIndex((l) => l.id === id)
    const to = from + delta
    if (from < 0 || to < 0 || to >= s.layers.length) return
    const next = [...s.layers]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved!)
    set({ layers: next, isDirty: true })
  },

  assignSelectionToLayer: (id) => {
    const s = get()
    if (s.selectedIds.size === 0) return
    const elements = { ...s.document.elements }
    const old: Array<ElementInstance | LinkerInstance> = []
    const updates: Array<ElementInstance | LinkerInstance> = []
    for (const sid of s.selectedIds) {
      const el = elements[sid]
      if (!el || (el.layerId ?? s.layers[0]?.id) === id) continue
      old.push(JSON.parse(JSON.stringify(el)))
      elements[sid] = { ...el, layerId: id }
      updates.push(elements[sid]!)
    }
    if (old.length > 0) historyManager.send('update', { shapes: old, updates })
    set({ document: { ...s.document, elements }, isDirty: true })
  },


  insertDocument: (doc) =>
    set((state) => {
      const existingBounds = boundsOf(Object.values(state.document.elements))
      const templateBounds = boundsOf(Object.values(doc.elements))
      if (!templateBounds) return state

      // 空画布沿用模板原始坐标；已有内容则放到其右侧、顶部对齐，避免覆盖
      const dx = existingBounds ? Math.round(existingBounds.maxX + INSERT_GAP - templateBounds.minX) : 0
      const dy = existingBounds ? Math.round(existingBounds.minY - templateBounds.minY) : 0

      // 层级接续当前最大 z-index，并保持模板内部声明顺序
      let z = Math.max(0, ...Object.values(state.document.elements).map((e) => e.props.zindex)) + 1
      const added: Record<string, ElementInstance | LinkerInstance> = {}
      for (const el of Object.values(doc.elements).sort((a, b) => a.props.zindex - b.props.zindex)) {
        const clone = JSON.parse(JSON.stringify(el)) as ElementInstance | LinkerInstance
        clone.props.zindex = z++
        if (isLinker(clone)) {
          clone.from = { ...clone.from, x: clone.from.x + dx, y: clone.from.y + dy }
          clone.to = { ...clone.to, x: clone.to.x + dx, y: clone.to.y + dy }
          clone.points = clone.points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
        } else {
          clone.props.x += dx
          clone.props.y += dy
        }
        added[clone.id] = clone
      }

      // 页面只增不减：容纳插入内容即可
      const page = state.document.page
      const merged = boundsOf([...Object.values(state.document.elements), ...Object.values(added)])!
      const pagePatch: Partial<PageConfig> = {}
      if (merged.maxX + INSERT_PAGE_MARGIN > page.width) {
        pagePatch.width = Math.ceil(merged.maxX + INSERT_PAGE_MARGIN)
      }
      if (merged.maxY + INSERT_PAGE_MARGIN > page.height) {
        pagePatch.height = Math.ceil(merged.maxY + INSERT_PAGE_MARGIN)
      }
      const hasPagePatch = pagePatch.width !== undefined || pagePatch.height !== undefined

      // 元素创建与扩页合并为一条历史，undo 一次整体回退
      historyManager.beginBatch([])
      try {
        historyManager.send('create', { elements: JSON.parse(JSON.stringify(Object.values(added))) })
        if (hasPagePatch) {
          historyManager.send('updatePage', {
            oldPage: JSON.parse(JSON.stringify(page)),
            newPage: { ...page, ...pagePatch },
          })
        }
      } finally {
        historyManager.commit()
      }

      return {
        document: {
          ...state.document,
          page: { ...page, ...pagePatch },
          elements: { ...state.document.elements, ...added },
        },
        selectedIds: new Set(Object.keys(added)),
        isDirty: true,
      }
    }),

  // 普通点击：单选；multi（Ctrl/Shift）：切换加入/移出选区
  selectElement: (id, multi = false) =>
    set((state) => {
      const ids = expandGroupIds(state.document.elements, [id])
      if (multi) {
        const next = new Set(state.selectedIds)
        // 若该组任一成员已在选区，则整组移出；否则整组加入
        const present = ids.some((x) => next.has(x))
        for (const x of ids) {
          if (present) next.delete(x)
          else next.add(x)
        }
        return { selectedIds: next }
      }
      // 选区已恰为整组时避免无谓更新
      if (state.selectedIds.size === ids.length && ids.every((x) => state.selectedIds.has(x))) {
        return state
      }
      return { selectedIds: new Set(ids) }
    }),

  clearSelection: () => set({ selectedIds: new Set() }),

  setHoveredId: (id) => set((s) => (s.hoveredId === id ? s : { hoveredId: id })),

  setActiveTarget: (target) =>
    set((s) => {
      const cur = s.activeTarget
      const same =
        (cur === null && target === null) ||
        (!!cur && !!target && cur.id === target.id && cur.kind === target.kind && cur.index === target.index)
      return same ? s : { activeTarget: target }
    }),

  setTool: (tool) => set({ currentTool: tool }),

  updateElement: (id, updates) =>
    set((state) => {
      const el = state.document.elements[id]
      if (!el || el.name === 'linker') return state
      const oldEl = JSON.parse(JSON.stringify(el))
      const newEl = { ...el, ...updates } as ElementInstance
      historyManager.send('update', { shapes: [oldEl], updates: [newEl] })
      return {
        document: {
          ...state.document,
          elements: {
            ...state.document.elements,
            [id]: newEl,
          },
        },
        isDirty: true,
      }
    }),

  resizeElement: (id, x, y, w, h) =>
    set((state) => {
      const oldEl = state.document.elements[id]
      if (!oldEl) return state
      const oldSnapshot = JSON.parse(JSON.stringify(oldEl))
      const newDoc = resizeElementInDoc(state.document, id, x, y, w, h)
      const newEl = newDoc.elements[id]
      if (newEl) {
        historyManager.send('update', { shapes: [oldSnapshot], updates: [JSON.parse(JSON.stringify(newEl))] })
      }
      return { document: newDoc, isDirty: true }
    }),

  moveElements: (ids, dx, dy) =>
    set((state) => {
      // 快照范围并入被联动路由的附着连线（否则撤销移动后连线端点不回位）
      const snapshotIds = [...new Set([...ids, ...attachedLinkerIds(state.document.elements, ids)])]
      const oldSnapshots = snapshotIds
        .map((id) => state.document.elements[id])
        .filter((el): el is ElementInstance | LinkerInstance => el != null)
        .map((el) => JSON.parse(JSON.stringify(el)))
      const newDoc = moveElementsInDoc(state.document, ids, dx, dy)
      const newSnapshots = snapshotIds
        .map((id) => newDoc.elements[id])
        .filter((el): el is ElementInstance | LinkerInstance => el != null)
        .map((el) => JSON.parse(JSON.stringify(el)))
      if (oldSnapshots.length > 0) {
        historyManager.send('update', { shapes: oldSnapshots, updates: newSnapshots })
      }
      return { document: newDoc, isDirty: true }
    }),

  moveElementsNoHistory: (ids, dx, dy) =>
    set((state) => {
      const newDoc = moveElementsInDoc(state.document, ids, dx, dy)
      return { document: newDoc, isDirty: true }
    }),

  selectIds: (ids, mode) =>
    set((state) => {
      // 框选/全选入口：命中任一组成员即整组展开
      const expanded = expandGroupIds(state.document.elements, ids)
      if (mode === 'add') {
        if (expanded.length === 0) return state
        const next = new Set(state.selectedIds)
        for (const id of expanded) next.add(id)
        return { selectedIds: next }
      }
      if (expanded.length === 0) {
        return state.selectedIds.size === 0 ? state : { selectedIds: new Set<string>() }
      }
      return { selectedIds: new Set(expanded) }
    }),

  toggleFontStyle: (key) => {
    const state = get()
    if (state.selectedIds.size === 0) return
    // 批处理包裹：多个元素的切换合并为一条撤销记录
    state.beginBatch()
    for (const id of [...state.selectedIds]) {
      const el = get().document.elements[id]
      if (!el) continue
      if (isLinker(el)) {
        // 连线 fontStyle 可选，以 LINKER_FONT_DEFAULTS 兜底取当前值
        const base = { ...LINKER_FONT_DEFAULTS, ...el.fontStyle }
        get().updateLinker(id, { fontStyle: { ...el.fontStyle, [key]: !base[key] } })
      } else {
        const current = el.fontStyle ?? {}
        get().updateElement(id, { fontStyle: { ...current, [key]: !(current[key] ?? false) } })
      }
    }
    state.commitBatch()
  },

  groupSelected: () =>
    set((state) => {
      // 参与者 = 选中、非连线、未锁定图形（选择已整组展开，无需再展开）
      const participants = [...state.selectedIds]
        .map((id) => state.document.elements[id])
        .filter((el): el is ElementInstance => el != null && !isLinker(el) && !el.locked)
      if (participants.length < 2) return state

      const gid = newGroupId()
      // 旧快照与涉及的旧组
      const oldSnapshots = new Map<string, ElementInstance>()
      const touchedGroups = new Set<string>()
      for (const p of participants) {
        oldSnapshots.set(p.id, JSON.parse(JSON.stringify(p)))
        if (p.groupId) touchedGroups.add(p.groupId)
      }

      // 写入新组
      const elements = { ...state.document.elements }
      for (const p of participants) {
        elements[p.id] = { ...p, groupId: gid }
      }

      // 解散检查：被抽走成员的旧组若剩余 ≤1 成员则自动解散
      for (const oldGid of touchedGroups) {
        const remaining = Object.values(elements).filter(
          (el): el is ElementInstance => !isLinker(el) && el.groupId === oldGid,
        )
        if (remaining.length <= 1) {
          for (const r of remaining) {
            const old = state.document.elements[r.id]
            if (old && !oldSnapshots.has(r.id)) {
              oldSnapshots.set(r.id, JSON.parse(JSON.stringify(old)))
            }
            const { groupId: _omit, ...rest } = r
            elements[r.id] = rest
          }
        }
      }

      // 单条 'update' 历史：旧快照与新状态平行数组
      const shapes: ElementInstance[] = []
      const updates: ElementInstance[] = []
      for (const [id, oldEl] of oldSnapshots) {
        shapes.push(oldEl)
        updates.push(JSON.parse(JSON.stringify(elements[id])))
      }
      historyManager.send('update', { shapes, updates })
      return { document: { ...state.document, elements }, isDirty: true }
    }),

  ungroupSelected: () =>
    set((state) => {
      // 收集选中图形所属的组
      const gids = new Set<string>()
      for (const id of state.selectedIds) {
        const el = state.document.elements[id]
        if (el && !isLinker(el) && el.groupId) gids.add(el.groupId)
      }
      if (gids.size === 0) return state

      // 整组清除（不只选中成员）
      const shapes: ElementInstance[] = []
      const updates: ElementInstance[] = []
      const elements = { ...state.document.elements }
      for (const el of Object.values(state.document.elements)) {
        if (!isLinker(el) && el.groupId && gids.has(el.groupId)) {
          shapes.push(JSON.parse(JSON.stringify(el)))
          const { groupId: _omit, ...rest } = el
          elements[el.id] = rest
          updates.push(JSON.parse(JSON.stringify(rest)))
        }
      }
      historyManager.send('update', { shapes, updates })
      return { document: { ...state.document, elements }, isDirty: true }
    }),

  addElement: (element) =>
    set((state) => {
      const el: ElementInstance = {
        ...element,
        props: { ...element.props, zindex: topZIndex(state.document.elements) },
      }
      historyManager.send('create', { elements: [JSON.parse(JSON.stringify(el))] })
      return {
        document: {
          ...state.document,
          elements: {
            ...state.document.elements,
            [el.id]: el,
          },
        },
        isDirty: true,
      }
    }),

  addLinker: (linker) =>
    set((state) => {
      historyManager.send('create', { elements: [JSON.parse(JSON.stringify(linker))] })
      return {
        document: {
          ...state.document,
          elements: {
            ...state.document.elements,
            [linker.id]: linker,
          },
        },
        isDirty: true,
      }
    }),

  updateLinker: (id, updates) => {
    // 连线样式记忆：修改线型/样式的操作同步作为新建连线的默认
    // （面板 / 顶部工具栏 / AI 代用户改样式都收口于此；端点/路由类更新不带这些字段，不触发）
    if (updates.lineStyle || updates.linkerType) {
      const ls = updates.lineStyle
      writeLinkerStyleMemory({
        linkerType: updates.linkerType,
        lineWidth: ls?.lineWidth,
        lineColor: ls?.lineColor,
        lineStyle: ls?.lineStyle,
        beginArrowStyle: ls?.beginArrowStyle,
        endArrowStyle: ls?.endArrowStyle,
      })
    }
    return set((state) => {
      const el = state.document.elements[id]
      if (!el || !isLinker(el)) return state
      const oldEl = JSON.parse(JSON.stringify(el))
      const newEl = { ...el, ...updates } as LinkerInstance
      const shapes: Array<ElementInstance | LinkerInstance> = [oldEl]
      const newSnapshots: Array<ElementInstance | LinkerInstance> = [newEl]
      const merged = { ...state.document.elements, [id]: newEl }
      // junction 二阶联动：本连线是宿主时，附着其上的端点跟随（含拓扑链式），
      // 联动结果并入同一条历史记录（一次撤销整体回位）
      if (updates.points != null || updates.from != null || updates.to != null || updates.manualRoute != null) {
        for (const [lid, nl] of resolveJunctionLinkers(merged, rectGetterOf(merged))) {
          if (lid === id) continue
          shapes.push(JSON.parse(JSON.stringify(state.document.elements[lid])))
          newSnapshots.push(JSON.parse(JSON.stringify(nl)))
          merged[lid] = nl
        }
      }
      historyManager.send('update', { shapes, updates: newSnapshots })
      return {
        document: {
          ...state.document,
          elements: merged,
        },
        isDirty: true,
      }
    })
  },

  resetLinkerRoute: (id) => {
    const state = get()
    const next = resetManualRoute(state.document, id)
    if (next === state.document) return
    const oldEl = JSON.parse(JSON.stringify(state.document.elements[id]))
    const newEl = JSON.parse(JSON.stringify(next.elements[id]!))
    const shapes: Array<ElementInstance | LinkerInstance> = [oldEl]
    const updates: Array<ElementInstance | LinkerInstance> = [newEl]
    // junction 二阶联动：重算路由后附着其上的端点跟随（并入同一条历史）
    const elements = { ...next.elements }
    for (const lid of applyJunctionResolution(elements)) {
      if (lid === id) continue
      shapes.push(JSON.parse(JSON.stringify(state.document.elements[lid])))
      updates.push(JSON.parse(JSON.stringify(elements[lid])))
    }
    historyManager.send('update', { shapes, updates })
    set({ document: { ...next, elements }, isDirty: true })
  },

  deleteElement: (id) => get().deleteElements([id]),

  deleteElements: (ids) =>
    set((state) => {
      if (ids.length === 0) return state
      // 先缓存被删除的元素快照（用于 undo）
      const removedElements = ids
        .map((id) => state.document.elements[id])
        .filter((el): el is ElementInstance | LinkerInstance => el != null)
        .map((el) => JSON.parse(JSON.stringify(el)))
      const { document, removedIds, detached } = deleteElementsInDoc(state.document, ids)
      // 还需要包含级联删除的连线
      const cascadedLinkers = [...removedIds]
        .filter((id) => !ids.includes(id))
        .map((id) => state.document.elements[id])
        .filter((el): el is LinkerInstance => el != null && isLinker(el))
        .map((el) => JSON.parse(JSON.stringify(el)))
      const allRemoved = [...removedElements, ...cascadedLinkers]
      // junction 脱附更新与删除并入同一条历史（beginBatch 分组，undo 一次整体恢复）
      const detachedUpdates = detached
        .map((id) => ({ old: state.document.elements[id], next: document.elements[id] }))
        .filter(
          (d): d is { old: ElementInstance | LinkerInstance; next: ElementInstance | LinkerInstance } =>
            d.old != null && d.next != null,
        )
      if (allRemoved.length > 0 || detachedUpdates.length > 0) {
        historyManager.beginBatch()
        if (allRemoved.length > 0) {
          historyManager.send('remove', { elements: allRemoved })
        }
        if (detachedUpdates.length > 0) {
          historyManager.send('update', {
            shapes: detachedUpdates.map((d) => JSON.parse(JSON.stringify(d.old))),
            updates: detachedUpdates.map((d) => JSON.parse(JSON.stringify(d.next))),
          })
        }
        historyManager.commit()
      }
      return {
        document,
        selectedIds: new Set([...state.selectedIds].filter((sid) => !removedIds.has(sid))),
        textEdit:
          state.textEdit && removedIds.has(state.textEdit.id) ? null : state.textEdit,
        isDirty: true,
      }
    }),

  setLinkerDraft: (draft) => set({ linkerDraft: draft }),

  // 复制选中元素（深拷贝 + ID 映射；连线端点仅当对端也在选区时保留引用）
  copySelectedElements: () =>
    set((state) => {
      if (state.selectedIds.size === 0) return state
      const idMap: Record<string, string> = {}
      const shapes: ElementInstance[] = []
      const linkers: LinkerInstance[] = []
      const selectedIds = new Set(state.selectedIds)

      // 按 zindex 升序排序，保持层级顺序
      const sorted = [...state.selectedIds]
        .map((id) => state.document.elements[id])
        .filter((el): el is ElementInstance | LinkerInstance => el != null)
        .sort((a, b) => a.props.zindex - b.props.zindex)

      // 两遍法：第一遍统一发新 ID，第二遍 remap 端点/ junction 引用
      //（单遍法中后出现的图形尚未进 idMap，其连线端点会被误判为自由端）
      const copies = new Map<string, ElementInstance | LinkerInstance>()
      for (const el of sorted) {
        const newId = `el-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        idMap[el.id] = newId
        const copy: ElementInstance | LinkerInstance = JSON.parse(JSON.stringify(el))
        copy.id = newId
        copies.set(el.id, copy)
      }
      for (const el of sorted) {
        const copy = copies.get(el.id)!
        if (isLinker(copy)) {
          // 连线端点：对端在选区则映射新 ID，否则变为自由端点
          if (copy.from.id && selectedIds.has(copy.from.id)) {
            copy.from.id = idMap[copy.from.id] ?? null
          } else {
            copy.from.id = null
          }
          if (copy.to.id && selectedIds.has(copy.to.id)) {
            copy.to.id = idMap[copy.to.id] ?? null
          } else {
            copy.to.id = null
          }
          // junction：宿主在选区则映射新宿主 ID（t 保留）；不在选区则脱附保坐标
          if (copy.from.junction) {
            copy.from.junction = selectedIds.has(copy.from.junction.linkerId)
              ? { ...copy.from.junction, linkerId: idMap[copy.from.junction.linkerId] ?? copy.from.junction.linkerId }
              : undefined
          }
          if (copy.to.junction) {
            copy.to.junction = selectedIds.has(copy.to.junction.linkerId)
              ? { ...copy.to.junction, linkerId: idMap[copy.to.junction.linkerId] ?? copy.to.junction.linkerId }
              : undefined
          }
          linkers.push(copy)
        } else {
          shapes.push(copy)
        }
      }

      return {
        // 副本组重映射：与原组彻底独立（整组复制时换发新 groupId）
        clipboard: { shapes: remapGroupIdsForCopy(shapes, state.document.elements), linkers, idMap },
      }
    }),

  // 粘贴剪贴板元素（默认偏移 20px；offsetX/offsetY 指定时以该点为包围盒中心）
  pasteElements: (offsetX?: number, offsetY?: number) =>
    set((state) => {
      if (!state.clipboard) return state
      const { shapes, linkers } = state.clipboard
      if (shapes.length === 0 && linkers.length === 0) return state

      const newElements: Record<string, ElementInstance | LinkerInstance> = {}
      const dx = offsetX !== undefined ? 0 : 20
      const dy = offsetY !== undefined ? 0 : 20
      const zMax = Math.max(
        0,
        ...Object.values(state.document.elements).map((e) => e.props.zindex),
      )

      let z = zMax + 1
      for (const shape of shapes) {
        const s: ElementInstance = {
          ...JSON.parse(JSON.stringify(shape)),
          props: { ...shape.props, zindex: z++ },
        }
        // 有指定偏移则以包围盒中心为基准；否则统一 +20px
        if (offsetX !== undefined && offsetY !== undefined) {
          s.props.x = offsetX - s.props.w / 2
          s.props.y = offsetY - s.props.h / 2
        } else {
          s.props.x += dx
          s.props.y += dy
        }
        newElements[s.id] = s
      }
      for (const linker of linkers) {
        const l: LinkerInstance = {
          ...JSON.parse(JSON.stringify(linker)),
          props: { ...linker.props, zindex: z++ },
        }
        if (offsetX !== undefined && offsetY !== undefined) {
          // 偏移所有点坐标
          const cx = offsetX
          const cy = offsetY
          // 计算包围盒中心与目标中心的偏移
          const lx = (linker.from.x + linker.to.x) / 2
          const ly = (linker.from.y + linker.to.y) / 2
          const pdx = cx - lx
          const pdy = cy - ly
          l.from.x += pdx
          l.from.y += pdy
          l.to.x += pdx
          l.to.y += pdy
          l.points = l.points.map((p) => ({ x: p.x + pdx, y: p.y + pdy }))
        } else {
          l.from.x += dx
          l.from.y += dy
          l.to.x += dx
          l.to.y += dy
          l.points = l.points.map((p) => ({ x: p.x + dx, y: p.y + dy }))
        }
        newElements[l.id] = l
      }

      // junction 归位：粘贴后附着端点按新宿主路径重求坐标（宿主不在选区时复制阶段已脱附）
      const merged = { ...state.document.elements, ...newElements }
      for (const [lid, nl] of resolveJunctionLinkers(merged, rectGetterOf(merged))) {
        if (newElements[lid] != null) newElements[lid] = nl
      }

      // 记录到历史（用于 undo）
      const allNew = Object.values(newElements)
      if (allNew.length > 0) {
        historyManager.send('create', { elements: JSON.parse(JSON.stringify(allNew)) })
      }

      return {
        document: {
          ...state.document,
          elements: { ...state.document.elements, ...newElements },
        },
        selectedIds: new Set(Object.keys(newElements)),
        isDirty: true,
      }
    }),

  setTextEdit: (v) => set((s) => (s.textEdit === v ? s : { textEdit: v })),

  updatePage: (patch) =>
    set((state) => {
      const oldPage = JSON.parse(JSON.stringify(state.document.page))
      const newPage = { ...state.document.page, ...patch }
      historyManager.send('updatePage', { oldPage, newPage })
      return {
        document: { ...state.document, page: newPage },
        isDirty: true,
      }
    }),

  setCreatingShape: (el) => set((s) => (s.creatingShape === el ? s : { creatingShape: el })),

  setSeqDraft: (d) => set((s) => (s.seqDraft === d ? s : { seqDraft: d })),

  updateViewport: (vp) =>
    set((state) => ({
      viewport: { ...state.viewport, ...vp },
    })),

  getVisibleElements: () => {
    const { elements } = get().document
    const layers = get().layers
    return Object.values(elements)
      .map((el) => withLayerFlags(el, layers))
      .filter((el): el is ElementInstance | LinkerInstance => el != null)
  },

  // 撤销重做实现
  undo: () => {
    const cmds = historyManager.undo()
    if (!cmds) return

    set((state) => {
      let elements = { ...state.document.elements }
      let page = state.document.page

      for (const cmd of cmds) {
        if (cmd.action === 'updatePage') {
          const { oldPage } = getPageFromCommand(cmd)
          if (oldPage) page = oldPage
        } else {
          elements = reverseCommand(cmd, elements)
        }
      }

      return {
        document: { ...state.document, elements, page },
        isDirty: true,
      }
    })
  },

  redo: () => {
    const cmds = historyManager.redo()
    if (!cmds) return

    set((state) => {
      let elements = { ...state.document.elements }
      let page = state.document.page

      for (const cmd of cmds) {
        if (cmd.action === 'updatePage') {
          const { newPage } = getPageFromCommand(cmd)
          if (newPage) page = newPage
        } else {
          elements = applyCommand(cmd, elements)
        }
      }

      return {
        document: { ...state.document, elements, page },
        isDirty: true,
      }
    })
  },

  canUndo: () => historyManager.canUndo(),
  canRedo: () => historyManager.canRedo(),

  beginBatch: (ids) => historyManager.beginBatch(ids),
  commitBatch: () => historyManager.commit(),

  // 层级调整
  layerShapes: (ids, action) =>
    set((state) => {
      const elements = { ...state.document.elements }
      const idSet = new Set(ids)
      const allEls = Object.values(elements)

      // 仅图形参与 z 序（连线不占 z 层）
      const shapeEls = allEls.filter((e): e is ElementInstance => !isLinker(e))
      // 按 zindex 升序（底→顶）
      const sorted = [...shapeEls].sort((a, b) => a.props.zindex - b.props.zindex)

      const oldSnapshots: ElementInstance[] = []
      const newSnapshots: ElementInstance[] = []

      if (action === 'forward' || action === 'backward') {
        // 单步移动前统一归一化为 0..n-1（叠放序），避免同 z / 大间隔导致交换后重分配无变化
        for (let i = 0; i < sorted.length; i++) {
          const el = sorted[i]!
          if (el.props.zindex === i) continue
          const oldEl = JSON.parse(JSON.stringify(el)) as ElementInstance
          const newEl = { ...el, props: { ...el.props, zindex: i } } as ElementInstance
          elements[el.id] = newEl
          sorted[i] = newEl
          oldSnapshots.push(oldEl)
          newSnapshots.push(newEl)
        }

        const movable = (e: ElementInstance) => idSet.has(e.id) && !e.locked

        const swapZAt = (i: number, j: number) => {
          const a = sorted[i]!
          const b = sorted[j]!
          const zA = a.props.zindex
          const zB = b.props.zindex
          if (zA === zB) return
          const oldA = JSON.parse(JSON.stringify(a)) as ElementInstance
          const oldB = JSON.parse(JSON.stringify(b)) as ElementInstance
          const newA = { ...a, props: { ...a.props, zindex: zB } } as ElementInstance
          const newB = { ...b, props: { ...b.props, zindex: zA } } as ElementInstance
          elements[a.id] = newA
          elements[b.id] = newB
          sorted[i] = newA
          sorted[j] = newB
          oldSnapshots.push(oldA, oldB)
          newSnapshots.push(newA, newB)
        }

        if (action === 'forward') {
          // 顶→底：可移动块与上方相邻不可移动元素交换 zindex
          for (let i = sorted.length - 1; i >= 0; i--) {
            if (movable(sorted[i]!) && i + 1 < sorted.length && !movable(sorted[i + 1]!)) {
              swapZAt(i, i + 1)
            }
          }
        } else {
          // 底→顶：可移动块与下方相邻不可移动元素交换 zindex
          for (let i = 0; i < sorted.length; i++) {
            if (movable(sorted[i]!) && i - 1 >= 0 && !movable(sorted[i - 1]!)) {
              swapZAt(i - 1, i)
            }
          }
        }
      } else {
        // front / back：整体置于最顶/最底
        const allZ = shapeEls.map((e) => e.props.zindex)
        const maxZ = allZ.length > 0 ? Math.max(...allZ) : 0
        const minZ = allZ.length > 0 ? Math.min(...allZ) : 0
        for (const id of ids) {
          const el = elements[id]
          if (!el || isLinker(el) || el.locked) continue
          const oldEl = JSON.parse(JSON.stringify(el)) as ElementInstance
          const newZ = action === 'front' ? maxZ + 1 : minZ - 1
          const newEl = { ...el, props: { ...el.props, zindex: newZ } } as ElementInstance
          elements[id] = newEl
          oldSnapshots.push(oldEl)
          newSnapshots.push(newEl)
        }
      }

      if (oldSnapshots.length > 0) {
        historyManager.send('update', { shapes: oldSnapshots, updates: newSnapshots })
      }

      return { document: { ...state.document, elements }, isDirty: true }
    }),

  alignShapes: (ids, dir) =>
    set((state) => {
      const { elements, changedIds } = applyShapeTransform(state.document.elements, ids, (els) => alignShapes(els, dir))
      return commitAlign(state, elements, changedIds)
    }),

  distributeShapes: (ids, dir) =>
    set((state) => {
      const { elements, changedIds } = applyShapeTransform(state.document.elements, ids, (els) => distributeShapes(els, dir))
      return commitAlign(state, elements, changedIds)
    }),

  matchSize: (ids, opts) =>
    set((state) => {
      const { elements, changedIds } = applyShapeTransform(state.document.elements, ids, (els) => matchSize(els, opts))
      return commitAlign(state, elements, changedIds)
    }),

  // 锁定/解锁
  toggleLock: (ids) =>
    set((state) => {
      const elements = { ...state.document.elements }
      // 检查是否全部已锁定
      const allLocked = ids.every((id) => elements[id]?.locked)
      const newLocked = !allLocked // 切换

      const oldSnapshots: ElementInstance[] = []
      const newSnapshots: ElementInstance[] = []

      for (const id of ids) {
        const el = elements[id]
        if (!el || isLinker(el)) continue
        const oldEl = JSON.parse(JSON.stringify(el)) as ElementInstance
        const newEl = { ...el, locked: newLocked } as ElementInstance
        elements[id] = newEl
        oldSnapshots.push(oldEl)
        newSnapshots.push(newEl)
      }

      if (oldSnapshots.length > 0) {
        historyManager.send('update', { shapes: oldSnapshots, updates: newSnapshots })
      }

      return { document: { ...state.document, elements }, isDirty: true }
    }),

  // 锁定图形
  lockShapes: (ids) =>
    set((state) => {
      const elements = { ...state.document.elements }
      const oldSnapshots: ElementInstance[] = []
      const newSnapshots: ElementInstance[] = []

      for (const id of ids) {
        const el = elements[id]
        if (!el || isLinker(el) || el.locked) continue
        const oldEl = JSON.parse(JSON.stringify(el)) as ElementInstance
        const newEl = { ...el, locked: true } as ElementInstance
        elements[id] = newEl
        oldSnapshots.push(oldEl)
        newSnapshots.push(newEl)
      }

      if (oldSnapshots.length > 0) {
        historyManager.send('update', { shapes: oldSnapshots, updates: newSnapshots })
      }

      return { document: { ...state.document, elements }, isDirty: true }
    }),

  // 解锁图形
  unlockShapes: (ids) =>
    set((state) => {
      const elements = { ...state.document.elements }
      const oldSnapshots: ElementInstance[] = []
      const newSnapshots: ElementInstance[] = []

      for (const id of ids) {
        const el = elements[id]
        if (!el || isLinker(el) || !el.locked) continue
        const oldEl = JSON.parse(JSON.stringify(el)) as ElementInstance
        const newEl = { ...el, locked: false } as ElementInstance
        elements[id] = newEl
        oldSnapshots.push(oldEl)
        newSnapshots.push(newEl)
      }

      if (oldSnapshots.length > 0) {
        historyManager.send('update', { shapes: oldSnapshots, updates: newSnapshots })
      }

      return { document: { ...state.document, elements }, isDirty: true }
    }),

  // 格式刷：复制第一个选中图形的样式
  startBrush: () =>
    set((state) => {
      if (state.selectedIds.size === 0) return state
      const firstId = [...state.selectedIds][0]!
      const el = state.document.elements[firstId]
      if (!el || isLinker(el)) return state

      return {
        brushData: {
          fillStyle: JSON.parse(JSON.stringify(el.fillStyle)),
          lineStyle: JSON.parse(JSON.stringify(el.lineStyle)),
          fontStyle: JSON.parse(JSON.stringify(el.fontStyle)),
        },
      }
    }),

  // 格式刷：应用样式到目标
  applyBrush: (targetIds) =>
    set((state) => {
      if (!state.brushData) return state
      const elements = { ...state.document.elements }

      const oldSnapshots: ElementInstance[] = []
      const newSnapshots: ElementInstance[] = []

      for (const id of targetIds) {
        const el = elements[id]
        if (!el || isLinker(el) || el.locked) continue

        const oldEl = JSON.parse(JSON.stringify(el)) as ElementInstance
        const newEl: ElementInstance = {
          ...el,
          // 格式刷样式合并：brushData 的字段覆盖目标（空对象也保留，避免 ?? 不触发）
          fillStyle: state.brushData.fillStyle ? { ...(el.fillStyle ?? {}), ...state.brushData.fillStyle } : el.fillStyle,
          lineStyle: state.brushData.lineStyle ? { ...(el.lineStyle ?? {}), ...state.brushData.lineStyle } : el.lineStyle,
          fontStyle: state.brushData.fontStyle ? { ...(el.fontStyle ?? {}), ...state.brushData.fontStyle } : el.fontStyle,
        }
        elements[id] = newEl
        oldSnapshots.push(oldEl)
        newSnapshots.push(newEl)
      }

      if (oldSnapshots.length > 0) {
        historyManager.send('update', { shapes: oldSnapshots, updates: newSnapshots })
      }

      // 应用后保持刷子模式，用户可以继续应用到其他图形
      return { document: { ...state.document, elements }, isDirty: true }
    }),

  cancelBrush: () => set({ brushData: null }),
}))

// 自动化钩子：暴露 store 供宿主脚本驱动视口（如缩略图回填时"适应整页"后再截图）。
// 生产环境同样存在但无副作用（仅多一个 window 属性）。
if (typeof window !== 'undefined') {
  ;(window as unknown as Record<string, unknown>).__doculumaDrawStore = useEditorStore
}
