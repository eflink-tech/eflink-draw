// 新增导入导出与多页/图层能力的回归测试
import { describe, expect, it, beforeEach } from 'vitest'
import { createEmptyDocument } from '@/types'
import { exportSvg, exportXml } from '../exporters'
import { parseDrawioXml, parseMermaid, parseSql, parseCsv } from '../importers'
import { useEditorStore } from '@/store/editorStore'

describe('导入导出转换器', () => {
  it('Mermaid 文本生成图形与连线', () => {
    const doc = parseMermaid('flowchart TD\nA[开始] --> B{判断}\nB -->|是| C[结束]')
    expect(Object.values(doc.elements).length).toBeGreaterThanOrEqual(3)
    expect(Object.values(doc.elements).some((el) => el.name === 'linker')).toBe(true)
  })

  it('SQL DDL 生成表与外键连线', () => {
    const doc = parseSql('CREATE TABLE a (id INT, b_id INT); CREATE TABLE b (id INT, FOREIGN KEY (b_id) REFERENCES a(id));')
    expect(Object.values(doc.elements).some((el) => el.name === 'linker')).toBe(true)
  })

  it('CSV 生成表格单元格', () => {
    const doc = parseCsv('姓名,年龄\n张三,18\n李四,20')
    expect(Object.keys(doc.elements).length).toBe(6)
  })

  it('draw.io XML 导出后可再导入（多页保留）', () => {
    const doc = createEmptyDocument('测试图')
    doc.pages = [
      { id: 'p1', name: '第一页', page: doc.page, elements: doc.elements, layers: [] },
    ]
    const xml = exportXml(doc, [])
    const parsed = parseDrawioXml(xml)
    expect(parsed.pages?.length).toBe(1)
    expect(parsed.pages![0]!.name).toBe('第一页')
  })

  it('SVG 导出包含图形与文本', () => {
    const mermaid = parseMermaid('flowchart TD\nA[开始] --> B[结束]')
    const svg = exportSvg(mermaid, [], { fullPage: false })
    expect(svg).toContain('<svg')
    expect(svg).toContain('开始')
    expect(svg).toContain('<path')
  })
})

describe('多页与图层 store', () => {
  beforeEach(() => {
    useEditorStore.getState().newDocument()
  })

  it('新增/切换页面保留各自内容', () => {
    const st = useEditorStore.getState()
    st.updatePage({ title: '首页' })
    st.addPage()
    const second = useEditorStore.getState().activePageId
    expect(useEditorStore.getState().pages.length).toBe(2)
    useEditorStore.getState().switchPage(useEditorStore.getState().pages[0]!.id)
    expect(useEditorStore.getState().document.page.title).toBe('首页')
    useEditorStore.getState().switchPage(second)
    expect(useEditorStore.getState().document.elements).toEqual({})
  })

  it('图层显隐与锁定不修改源元素', () => {
    const st = useEditorStore.getState()
    st.addLayer()
    const layerId = useEditorStore.getState().layers[1]!.id
    useEditorStore.getState().toggleLayerVisible(layerId)
    expect(useEditorStore.getState().layers[1]!.visible).toBe(false)
    useEditorStore.getState().toggleLayerLock(layerId)
    expect(useEditorStore.getState().layers[1]!.locked).toBe(true)
  })
})
