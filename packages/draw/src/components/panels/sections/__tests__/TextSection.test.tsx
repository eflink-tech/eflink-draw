// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TextSection } from '../TextSection'
import { useEditorStore } from '@/store/editorStore'
import { shapeRegistry } from '@/core/schema/registry'
import '@/core/schema/shapes'
import type { ElementInstance } from '@/types'

function makeSelected(): ElementInstance {
  const el = shapeRegistry.createElement('rectangle', 0, 0)!
  useEditorStore.getState().setDocument({
    page: useEditorStore.getState().document.page,
    elements: { [el.id]: el },
  })
  useEditorStore.getState().selectIds([el.id], 'replace')
  return el
}

describe('TextSection 字体家族', () => {
  it('切换字体 → patchFont 写入 fontFamily', () => {
    const el = makeSelected()
    const updateSpy = vi.spyOn(useEditorStore.getState(), 'updateElement')
    const { container } = render(<TextSection first={el} />)
    const fontSelect = container.querySelector('select')!
    fireEvent.change(fontSelect, { target: { value: 'kai' } })
    expect(updateSpy).toHaveBeenCalledWith(el.id, expect.objectContaining({
      fontStyle: expect.objectContaining({ fontFamily: 'kai' }),
    }))
    updateSpy.mockRestore()
  })
})

describe('TextSection 文本方向', () => {
  it('点击竖排 → patchFont 写入 orientation=vertical', () => {
    const el = makeSelected()
    const updateSpy = vi.spyOn(useEditorStore.getState(), 'updateElement')
    const { getAllByRole } = render(<TextSection first={el} />)
    const shuBtn = getAllByRole('button', { name: '竖' })[0]!
    fireEvent.click(shuBtn)
    expect(updateSpy).toHaveBeenCalledWith(el.id, expect.objectContaining({
      fontStyle: expect.objectContaining({ orientation: 'vertical' }),
    }))
    updateSpy.mockRestore()
  })
})

describe('TextSection 内部边距', () => {
  const padInput = (container: HTMLElement, tip: string): HTMLInputElement =>
    container.querySelector(`input[title="${tip}"]`) as HTMLInputElement
  /** elements 映射含连线联合类型 → 断言图形字段时收窄 */
  const shapeOf = (id: string): ElementInstance =>
    useEditorStore.getState().document.elements[id] as ElementInstance

  it('输入上边距 → 写入 textPadding（其余边补 0）', () => {
    const el = makeSelected()
    const { container } = render(<TextSection first={el} />)
    fireEvent.change(padInput(container, '上边距'), { target: { value: '8' } })
    expect(shapeOf(el.id).textPadding).toEqual({
      top: 8,
      right: 0,
      bottom: 0,
      left: 0,
    })
  })

  it('四边归零 → 清除 textPadding 字段（不留冗余数据）', () => {
    const base = makeSelected()
    useEditorStore.getState().updateElement(base.id, {
      textPadding: { top: 10, right: 0, bottom: 0, left: 0 },
    })
    const el = shapeOf(base.id)
    const { container } = render(<TextSection first={el} />)
    fireEvent.change(padInput(container, '上边距'), { target: { value: '0' } })
    expect(shapeOf(base.id).textPadding).toBeUndefined()
  })

  it('已有左/右边距时改上边距保留其余边', () => {
    const base = makeSelected()
    useEditorStore.getState().updateElement(base.id, {
      textPadding: { top: 0, right: 6, bottom: 4, left: 2 },
    })
    const el = shapeOf(base.id)
    const { container } = render(<TextSection first={el} />)
    fireEvent.change(padInput(container, '上边距'), { target: { value: '12' } })
    expect(shapeOf(base.id).textPadding).toEqual({
      top: 12,
      right: 6,
      bottom: 4,
      left: 2,
    })
    expect(padInput(container, '右边距').value).toBe('6')
  })
})
