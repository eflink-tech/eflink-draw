// 对齐吸附检测测试
import { describe, it, expect } from 'vitest'
import { snapLine, snapLinkerLine, snapResizeRect, type Rect } from '../alignment'
import { shapeRegistry } from '@/core/schema/registry'
import '@/core/schema/shapes'
import type { ElementInstance } from '@/types'

// 固定 120×60：测试吸附数学本身，与 schema 默认尺寸解耦
function rect(x: number, y: number): ElementInstance {
  const el = shapeRegistry.createElement('rectangle', x, y)
  if (!el) throw new Error('rectangle schema missing')
  return { ...el, props: { ...el.props, w: 120, h: 60 } }
}

describe('snapLine', () => {
  it('中线对中线吸附并修正 y', () => {
    const other = rect(300, 100) // h=60，中线 130
    const t: Rect = { x: 50, y: 129, w: 100, h: 60 } // 中线 159 → 距 130 差 29？不对
    // 重新计算：中线 = 129+30 = 159。构造真正接近的情况：
    const t2: Rect = { x: 50, y: 100.5, w: 100, h: 60 } // 中线 130.5，距 130 为 0.5
    const res = snapLine(t2, ['t'], [other])
    expect(res.h).toEqual({ type: 'middle', y: 130 })
    expect(t2.y).toBe(100)
    expect(res.v).toBeNull()
    // 未使用的 t 仅避免 lint
    void t
  })

  it('顶边对顶边吸附', () => {
    const other = rect(300, 200)
    // 高度取 20 使中线（211）远离对方中线（230），只触发顶边对顶边
    const t: Rect = { x: 50, y: 201, w: 100, h: 20 }
    const res = snapLine(t, ['t'], [other])
    expect(res.h).toEqual({ type: 'top', y: 200 })
    expect(t.y).toBe(200)
  })

  it('对方底边对我的顶边（交叉吸附）', () => {
    const other = rect(300, 140) // 底边 200
    const t: Rect = { x: 50, y: 199, w: 100, h: 60 } // 顶边 199，距 200 为 1
    const res = snapLine(t, ['t'], [other])
    expect(res.h).toEqual({ type: 'top', y: 200 })
    expect(t.y).toBe(200)
  })

  it('垂直方向左边对左边吸附', () => {
    const other = rect(400, 100)
    const t: Rect = { x: 401, y: 50, w: 100, h: 60 }
    const res = snapLine(t, ['t'], [other])
    expect(res.v).toEqual({ type: 'left', x: 400 })
    expect(t.x).toBe(400)
  })

  it('超出 2px 阈值不吸附', () => {
    const other = rect(300, 100)
    const t: Rect = { x: 50, y: 103.5, w: 100, h: 60 } // 中线 133.5，距 130 为 3.5
    const res = snapLine(t, ['t'], [other])
    expect(res.h).toBeNull()
    expect(t.y).toBe(103.5)
  })

  it('排除的元素不参与吸附', () => {
    const other = rect(300, 100)
    const t: Rect = { x: 50, y: 100.5, w: 100, h: 60 }
    const res = snapLine(t, [other.id], [other])
    expect(res.h).toBeNull()
  })
})

// 关键语义：移动时顶/中/底（左/中/右）对齐线同时显示，吸附修正仍只用优先级最高的一条
describe('snapLine 多条参考线', () => {
  it('等高同位置图形：顶/中/底三条水平线同时命中', () => {
    const other = rect(300, 100) // 顶 100 / 中 130 / 底 160
    const t: Rect = { x: 50, y: 101, w: 120, h: 60 } // 顶 101 / 中 131 / 底 161，均在 2px 带内
    const res = snapLine(t, ['t'], [other])
    expect(res.h).toEqual({ type: 'middle', y: 130 })
    expect(res.hLines).toEqual([100, 130, 160])
  })

  it('不同图形命中同一位置时去重，且按升序返回', () => {
    const a = rect(300, 100)
    const b = rect(500, 100.4) // 顶 100.4 / 中 130.4 / 底 160.4，与 a 的三线重合在带内
    const t: Rect = { x: 50, y: 100, w: 120, h: 60 }
    const res = snapLine(t, ['t'], [a, b])
    expect(res.hLines).toEqual([100, 130, 160])
  })

  it('水平方向同样收集左/中/右三条垂直线', () => {
    const other = rect(300, 100) // 左 300 / 中 360 / 右 420
    const t: Rect = { x: 300, y: 500, w: 120, h: 60 }
    const res = snapLine(t, ['t'], [other])
    expect(res.v).toEqual({ type: 'center', x: 360 })
    expect(res.vLines).toEqual([300, 360, 420])
  })

  it('无命中时参考线为空数组', () => {
    const other = rect(300, 100)
    const t: Rect = { x: 50, y: 500, w: 100, h: 60 }
    const res = snapLine(t, ['t'], [other])
    expect(res.hLines).toEqual([])
    expect(res.vLines).toEqual([])
  })
})

describe('snapLinkerLine', () => {
  it('自由端靠近图形边时吸附', () => {
    const other = rect(300, 100) // 左边 300，顶边 100
    expect(snapLinkerLine(301, 300, [other])).toEqual({ v: 300, h: null })
    expect(snapLinkerLine(500, 99, [other])).toEqual({ v: null, h: 100 })
  })

  it('距离过远不吸附', () => {
    const other = rect(300, 100)
    expect(snapLinkerLine(310, 300, [other])).toEqual({ v: null, h: null })
  })

  it('linkable === false 的图形不参与边吸附', () => {
    const other = rect(300, 100)
    other.attribute.linkable = false
    // 301 距左边 300 仅 1px，本应吸附；但 linkable:false 应跳过
    expect(snapLinkerLine(301, 300, [other])).toEqual({ v: null, h: null })
    expect(snapLinkerLine(500, 99, [other])).toEqual({ v: null, h: null })
  })
})

// resize（拖手柄）时的边吸附：对侧边是锚点，只修正在移动的那条边；线与实际吸附一一对应
describe('snapResizeRect', () => {
  it('br 手柄：右边吸到对方右边，左边与上下位置不动', () => {
    const other = rect(300, 100) // 左 300 / 中 360 / 右 420，顶 100 / 中 130 / 底 160
    const r = snapResizeRect({ x: 200, y: 500, w: 219, h: 60 }, 'br', ['t'], [other])
    expect(r.snap.v).toEqual({ type: 'right', x: 420 })
    expect(r.snap.vLines).toEqual([420])
    expect(r.snap.h).toBeNull()
    expect(r.snap.hLines).toEqual([])
    expect(r.rect).toEqual({ x: 200, y: 500, w: 220, h: 60 })
  })

  it('br 手柄：两条轴同时命中时给出两条线', () => {
    const other = rect(300, 100)
    // 目标：右边 419→420、底边 161→160（左上角为锚点不动）
    const r = snapResizeRect({ x: 200, y: 100, w: 219, h: 61 }, 'br', ['t'], [other])
    expect(r.snap.v).toEqual({ type: 'right', x: 420 })
    expect(r.snap.h).toEqual({ type: 'bottom', y: 160 })
    expect(r.snap.vLines).toEqual([420])
    expect(r.snap.hLines).toEqual([160])
    expect(r.rect).toEqual({ x: 200, y: 100, w: 220, h: 60 })
  })

  it('tl 手柄：左上角吸边，右下角（锚点）保持不动', () => {
    const other = rect(300, 100)
    const r = snapResizeRect({ x: 301, y: 101.5, w: 100, h: 60 }, 'tl', ['t'], [other])
    expect(r.snap.v).toEqual({ type: 'left', x: 300 })
    expect(r.snap.h).toEqual({ type: 'top', y: 100 })
    expect(r.rect.x).toBe(300)
    expect(r.rect.y).toBe(100)
    expect(r.rect.x + r.rect.w).toBe(401) // 右边不动
    expect(r.rect.y + r.rect.h).toBe(161.5) // 底边不动
  })

  it('mr 手柄只动右边：不吸左边也不改 x', () => {
    const other = rect(300, 100)
    const r = snapResizeRect({ x: 200, y: 500, w: 221, h: 60 }, 'mr', ['t'], [other])
    expect(r.rect.x).toBe(200)
    expect(r.rect.w).toBe(220)
    expect(r.snap.h).toBeNull()
  })

  it('移动边吸到对方中线', () => {
    const other = rect(300, 100) // 中线 360
    const r = snapResizeRect({ x: 200, y: 500, w: 159.2, h: 60 }, 'mr', ['t'], [other])
    expect(r.snap.v).toEqual({ type: 'right', x: 360 })
    expect(r.rect.w).toBe(160)
  })

  it('候选线取最近的一条', () => {
    const a = rect(300, 100) // 右 420
    const b = rect(418, 500) // 左 418，距目标边 419 更近
    const r = snapResizeRect({ x: 200, y: 700, w: 219, h: 60 }, 'br', ['t'], [a, b])
    expect(r.snap.v).toEqual({ type: 'right', x: 418 })
    expect(r.rect.w).toBe(218)
  })

  it('超出 2px 阈值既不吸附也不画线', () => {
    const other = rect(300, 100)
    const r = snapResizeRect({ x: 200, y: 500, w: 215, h: 60 }, 'br', ['t'], [other])
    expect(r.snap.v).toBeNull()
    expect(r.snap.vLines).toEqual([])
    expect(r.rect).toEqual({ x: 200, y: 500, w: 215, h: 60 })
  })

  it('吸附后尺寸不小于 minSize（防吸过头翻边），且此时不画线', () => {
    const other = rect(300, 100) // 左 300
    const r = snapResizeRect({ x: 301, y: 500, w: 1, h: 60 }, 'ml', ['t'], [other])
    expect(r.snap.v).toBeNull()
    expect(r.snap.vLines).toEqual([])
    expect(r.rect).toEqual({ x: 301, y: 500, w: 1, h: 60 })
  })

  it('固定边对齐只保留锚点语义：既不修正也不画线', () => {
    const other = rect(300, 100) // 顶 100
    // br 手柄：右/底在动；顶边固定在 100 与对方重合，底边 400 不在带内
    const r = snapResizeRect({ x: 250, y: 100, w: 100, h: 300 }, 'br', ['t'], [other])
    expect(r.snap.h).toBeNull()
    expect(r.snap.hLines).toEqual([])
    expect(r.rect).toEqual({ x: 250, y: 100, w: 100, h: 300 })
  })

  it('排除自身与被选图形', () => {
    const other = rect(300, 100)
    const r = snapResizeRect({ x: 200, y: 500, w: 219, h: 60 }, 'br', ['t', other.id], [other])
    expect(r.snap.v).toBeNull()
    expect(r.snap.vLines).toEqual([])
  })

  it('多条线重合时去重升序', () => {
    const a = rect(300, 100) // 右 420
    const b = rect(300, 900) // 中 360 / 左 300 / 右 420
    const r = snapResizeRect({ x: 200, y: 500, w: 219, h: 60 }, 'br', ['t'], [a, b])
    expect(r.snap.vLines).toEqual([420])
  })
})
