import { describe, it, expect } from 'vitest'
import { shapeRegistry } from '@/core/schema/registry'
import '@/core/schema/shapes'
import type { ElementInstance } from '@/types'
import { evalTextBlockRect, hitTextBlock } from '../textEdit'

/** rectangle：96×54，默认文本块 {x:10, y:0, w:'w-20', h:'h'} → 局部 (10,0)-(86,54) */
function makeElement(): ElementInstance {
  const el = shapeRegistry.createElement('rectangle', 100, 100)
  if (!el) throw new Error('rectangle 未注册')
  return el
}

describe('evalTextBlockRect', () => {
  it('求值表达式 position', () => {
    const el = makeElement()
    const r = evalTextBlockRect(el.textBlock[0]!, el.props.w, el.props.h)
    expect(r).toEqual({ x: 10, y: 0, w: 76, h: 54 })
  })

  it('evalTextBlockRect 对多块 textBlock 各自求值', () => {
    const tb1 = { position: { x: 0, y: 0, w: 'w', h: 'h/3' }, text: '上' }
    const tb2 = { position: { x: 0, y: 'h/3', w: 'w', h: 'h/3' }, text: '中' }
    const tb3 = { position: { x: 0, y: '2*h/3', w: 'w', h: 'h/3' }, text: '下' }
    expect(evalTextBlockRect(tb1, 100, 90)).toEqual({ x: 0, y: 0, w: 100, h: 30 })
    expect(evalTextBlockRect(tb2, 100, 90)).toEqual({ x: 0, y: 30, w: 100, h: 30 })
    expect(evalTextBlockRect(tb3, 100, 90)).toEqual({ x: 0, y: 60, w: 100, h: 30 })
  })
})

describe('evalTextBlockRect 内部边距', () => {
  /** rectangle 块基准 (10,0)-(86,54)：w=76 h=54 */
  const block = () => makeElement().textBlock[0]!

  it('缺省/全 0 边距保持 schema 原矩形', () => {
    expect(evalTextBlockRect(block(), 96, 54, { top: 0, right: 0, bottom: 0, left: 0 })).toEqual({
      x: 10,
      y: 0,
      w: 76,
      h: 54,
    })
  })

  it('四边内缩：起点右移下移，宽高各减两侧之和', () => {
    expect(evalTextBlockRect(block(), 96, 54, { top: 6, right: 4, bottom: 8, left: 12 })).toEqual({
      x: 22,
      y: 6,
      w: 60,
      h: 40,
    })
  })

  it('负边距外扩：起点外移、宽高放大（文字允许压到描边）', () => {
    expect(evalTextBlockRect(block(), 96, 54, { top: -5, right: -5, bottom: -5, left: -5 })).toEqual({
      x: 5,
      y: -5,
      w: 86,
      h: 64,
    })
  })

  it('边距之和超过块尺寸：按比例收敛到 0，不出现负宽高', () => {
    const r = evalTextBlockRect(block(), 96, 54, { top: 0, right: 50, bottom: 60, left: 50 })
    expect(r).toEqual({ x: 48, y: 0, w: 0, h: 0 })
  })
})

describe('hitTextBlock 内部边距', () => {
  it('内缩后块外区域仍命中（多块兜底最近块 / 单块返回 0）', () => {
    const base = makeElement()
    const el: ElementInstance = { ...base, textPadding: { top: 20, right: 20, bottom: 20, left: 20 } }
    expect(hitTextBlock(el, 150, 135)).toBe(0)
  })

  it('多块 + 边距：块间隙按内缩后的中心就近归属', () => {
    const base = makeElement()
    const el: ElementInstance = {
      ...base,
      textPadding: { top: 0, right: 10, bottom: 0, left: 0 },
      textBlock: [
        { position: { x: 0, y: 0, w: 50, h: 70 }, text: '' },
        { position: { x: 50, y: 0, w: 50, h: 70 }, text: '' },
      ],
    }
    // 右边距 10 → 块 0 为 x∈[0,40]（中心 20）、块 1 为 x∈[50,90]（中心 70）
    expect(hitTextBlock(el, 100 + 55, 135)).toBe(1)
    // 间隙点 x=48：距块 1 中心更近 → 就近归块 1
    expect(hitTextBlock(el, 100 + 48, 135)).toBe(1)
    expect(hitTextBlock(el, 100 + 25, 135)).toBe(0)
  })
})

describe('hitTextBlock', () => {
  it('命中块内点返回 0', () => {
    const el = makeElement()
    // 图形中心 (150,135)
    expect(hitTextBlock(el, 150, 135)).toBe(0)
  })

  it('图形内但块外（左边距 5 < 块 x=10）兜底返回 0', () => {
    const el = makeElement()
    expect(hitTextBlock(el, 105, 135)).toBe(0)
  })

  it('含旋转反算：旋转 90° 后世界正下方 20px 命中', () => {
    const el = makeElement()
    const rotated = { ...el, props: { ...el.props, angle: Math.PI / 2 } }
    // 旋转 90°：世界 (150,155) → 局部 (70,35)，仍在块 (10..90, 0..70) 内
    expect(hitTextBlock(rotated, 150, 155)).toBe(0)
  })

  it('无 textBlock 返回 -1（不进入编辑）', () => {
    const el = { ...makeElement(), textBlock: [] }
    expect(hitTextBlock(el, 150, 135)).toBe(-1)
  })

  it('多 textBlock 区分下标：右半区命中第 1 块', () => {
    const el = {
      ...makeElement(),
      textBlock: [
        { position: { x: 0, y: 0, w: 50, h: 70 }, text: '' },
        { position: { x: 50, y: 0, w: 50, h: 70 }, text: '' },
      ],
    }
    // 左半区 (120,135) → 局部 (20,35) 命中块 0
    expect(hitTextBlock(el, 120, 135)).toBe(0)
    // 右半区 (180,135) → 局部 (80,35) 命中块 1（若实现硬编码 0 或忽略遍历，此断言失败）
    expect(hitTextBlock(el, 180, 135)).toBe(1)
  })

  it('choreographyTask 三块分区命中（旧系统顺序：0=中段）', () => {
    const el = shapeRegistry.createElement('choreographyTask', 100, 100)!
    // 图形 120×120，中心 (160,160)
    expect(hitTextBlock(el, 160, 110)).toBe(1) // 上参与者 y≈0..25
    expect(hitTextBlock(el, 160, 160)).toBe(0) // 中段 y≈30..90
    expect(hitTextBlock(el, 160, 205)).toBe(2) // 下参与者 y≈95..120
  })

  it('choreographyTask 分隔线间隙命中最近块（非硬编码块 0）', () => {
    const el = shapeRegistry.createElement('choreographyTask', 100, 100)!
    // y=27 落在顶块(0..25)与中段(30..90)间隙，应偏向顶块
    expect(hitTextBlock(el, 160, 127)).toBe(1)
    // y=92 落在中段与底块(95..120)间隙，应偏向底块
    expect(hitTextBlock(el, 160, 192)).toBe(2)
  })

  it('旋转反算锁定：旋转 180° 后左右块互换命中', () => {
    const base = makeElement()
    const el = {
      ...base,
      props: { ...base.props, angle: Math.PI },
      textBlock: [
        { position: { x: 0, y: 0, w: 50, h: 70 }, text: '' },
        { position: { x: 50, y: 0, w: 50, h: 70 }, text: '' },
      ],
    }
    // 旋转 180°：世界 (120,135) → 局部 (80,35) 命中块 1（若忽略旋转直接平移，会得局部 (20,35) 命中块 0，断言失败）
    expect(hitTextBlock(el, 120, 135)).toBe(1)
    // 世界 (180,135) → 局部 (20,35) 命中块 0
    expect(hitTextBlock(el, 180, 135)).toBe(0)
  })
})
