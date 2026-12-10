// @vitest-environment jsdom
// 持久化测试：save/load 往返、坏 JSON、缺字段、版本不匹配 + store saveDocument/loadDocument
import { describe, it, expect, beforeEach } from 'vitest'
import {
  saveDocumentToStorage,
  loadDocumentFromStorage,
  suppressDocumentPersistence,
  isDocumentPersistenceSuppressed,
  STORAGE_KEY,
} from '../persistence'
import { useEditorStore, historyManager } from '@/store/editorStore'
import { createEmptyDocument } from '@/types'
import { createLinkerInstance } from '../linker'

beforeEach(() => {
  localStorage.clear()
})

describe('saveDocumentToStorage / loadDocumentFromStorage', () => {
  it('往返：保存后读回同一文档', () => {
    const doc = createEmptyDocument('测试文档')
    const ok = saveDocumentToStorage(doc)
    expect(ok).toBe(true)
    const loaded = loadDocumentFromStorage()
    expect(loaded).not.toBeNull()
    expect(loaded!.page.title).toBe('测试文档')
    expect(Object.keys(loaded!.elements)).toEqual(Object.keys(doc.elements))
  })

  it('键缺失返回 null', () => {
    expect(loadDocumentFromStorage()).toBeNull()
  })

  it('坏 JSON 返回 null', () => {
    localStorage.setItem(STORAGE_KEY, '{not-valid-json')
    expect(loadDocumentFromStorage()).toBeNull()
  })

  it('版本不匹配返回 null', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 999, doc: createEmptyDocument() }))
    expect(loadDocumentFromStorage()).toBeNull()
  })

  it('doc 缺 elements 字段返回 null', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, doc: { page: {} } }))
    expect(loadDocumentFromStorage()).toBeNull()
  })

  it('doc 缺 page 字段返回 null', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, doc: { elements: {} } }))
    expect(loadDocumentFromStorage()).toBeNull()
  })

  it('存储内容非对象返回 null', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify('a-string'))
    expect(loadDocumentFromStorage()).toBeNull()
  })
})

describe('嵌入式会话（不落存储）', () => {
  it('抑制期间不写 localStorage，但仍视为保存成功', () => {
    const release = suppressDocumentPersistence()
    try {
      expect(isDocumentPersistenceSuppressed()).toBe(true)
      expect(saveDocumentToStorage(createEmptyDocument('嵌入式'))).toBe(true)
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    } finally {
      release()
    }
    expect(isDocumentPersistenceSuppressed()).toBe(false)
    expect(saveDocumentToStorage(createEmptyDocument('恢复写'))).toBe(true)
    expect(loadDocumentFromStorage()!.page.title).toBe('恢复写')
  })

  it('嵌套抑制按计数释放，重复释放幂等', () => {
    const outer = suppressDocumentPersistence()
    const inner = suppressDocumentPersistence()
    inner()
    inner()
    expect(isDocumentPersistenceSuppressed()).toBe(true)
    outer()
    expect(isDocumentPersistenceSuppressed()).toBe(false)
  })
})

describe('store saveDocument / loadDocument', () => {
  beforeEach(() => {
    historyManager.clear()
    useEditorStore.setState({
      document: createEmptyDocument(),
      selectedIds: new Set(),
      hoveredId: null,
      linkerDraft: null,
      textEdit: null,
      creatingShape: null,
      clipboard: null,
      currentTool: 'select',
      brushData: null,
      isDirty: false,
    })
  })

  it('saveDocument 成功后 isDirty=false 且可读回', () => {
    const doc = createEmptyDocument('待保存')
    useEditorStore.getState().setDocument(doc)
    useEditorStore.setState({ isDirty: true })
    const ok = useEditorStore.getState().saveDocument()
    expect(ok).toBe(true)
    expect(useEditorStore.getState().isDirty).toBe(false)
    expect(loadDocumentFromStorage()!.page.title).toBe('待保存')
  })

  it('loadDocument 清空历史栈并复位全部编辑态', () => {
    const st = useEditorStore.getState()
    // 制造脏状态：历史 + 选区 + 工具 + 剪贴板
    st.updatePage({ title: 'dirty' })
    st.setTool('text')
    useEditorStore.setState({ clipboard: { shapes: [], linkers: [], idMap: {} } })
    expect(historyManager.canUndo()).toBe(true)

    const fresh = createEmptyDocument('恢复')
    st.loadDocument(fresh)

    const s = useEditorStore.getState()
    expect(s.document.page.title).toBe('恢复')
    expect(historyManager.canUndo()).toBe(false)
    expect(s.selectedIds.size).toBe(0)
    expect(s.currentTool).toBe('select')
    expect(s.clipboard).toBeNull()
    expect(s.isDirty).toBe(false)
  })
})

describe('junction 持久化往返', () => {
  it('带 junction 端点的文档保存后完整读回', () => {
    const host = createLinkerInstance(
      { id: null, x: 0, y: 0, angle: 0 },
      { id: null, x: 100, y: 100, angle: 0 },
      1,
    )
    const dep = createLinkerInstance(
      { id: null, x: 500, y: 500, angle: 0 },
      { id: null, x: 10, y: 40, angle: 0 },
      2,
    )
    const doc = createEmptyDocument('junction')
    doc.elements = {
      [host.id]: { ...host, linkerType: 'broken', points: [{ x: 0, y: 40 }] },
      [dep.id]: { ...dep, to: { ...dep.to, junction: { linkerId: host.id, t: 0.25 } } },
    }
    expect(saveDocumentToStorage(doc)).toBe(true)
    const loaded = loadDocumentFromStorage()!
    const ld = loaded.elements[dep.id] as typeof dep
    expect(ld.to.junction).toEqual({ linkerId: host.id, t: 0.25 })
    // 端点仍为自由点（id null），坐标不变
    expect(ld.to.id).toBeNull()
    expect(ld.to.x).toBe(dep.to.x)
  })
})
