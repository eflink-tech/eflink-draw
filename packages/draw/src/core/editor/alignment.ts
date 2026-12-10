// 对齐吸附检测
// 机制：2px 阈值（世界坐标），被拖动包围盒的 6 条线与其他图形的 6 条线比较，
// 反向遍历（后绘制的优先）。除「实际吸附用的那一条」（h/v，保持先中后边的优先级）外，
// 还收集全部命中阈值的参考线（hLines/vLines），移动时顶边/中线/底边对齐线一并显示。
import type { ElementInstance } from '@/types'

/** 矩形（世界坐标） */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface SnapResult {
  /** 垂直吸附线（x 位置）：用于修正拖动位置的那一条 */
  v: { type: 'left' | 'center' | 'right'; x: number } | null
  /** 水平吸附线（y 位置）：用于修正拖动位置的那一条 */
  h: { type: 'top' | 'middle' | 'bottom'; y: number } | null
  /** 全部命中阈值的水平参考线 y（升序、已去重，含 h） */
  hLines: number[]
  /** 全部命中阈值的垂直参考线 x（升序、已去重，含 v） */
  vLines: number[]
}

const SNAP_THRESHOLD = 2

/** 两条线是否在阈值带内重合 */
const near = (a: number, b: number, f: number): boolean => a >= b - f && a <= b + f

/** 升序去重：同一位置的多条线（不同图形贡献）只画一次 */
function sortUniq(vals: number[]): number[] {
  const out: number[] = []
  for (const n of [...vals].sort((a, b) => a - b)) {
    const last = out[out.length - 1] ?? Infinity
    if (Math.abs(n - last) > 0.5) out.push(n)
  }
  return out
}

/**
 * 对齐吸附检测
 *
 * @param t          被拖动图形（选中集）的包围盒，**会被原地修正**为吸附后位置
 * @param excludedIds 排除的元素 ID（选中集自身 + 其关联元素）
 * @param elements    画布上的图形（按 zindex 升序，内部反向遍历）
 */
export function snapLine(
  t: Rect,
  excludedIds: string[],
  elements: ElementInstance[],
): SnapResult {
  const s = t.y
  const I = t.y + t.h / 2
  const k = t.y + t.h
  const g = t.x
  const D = t.x + t.w / 2
  const B = t.x + t.w
  const f = SNAP_THRESHOLD
  const m: SnapResult = { v: null, h: null, hLines: [], vLines: [] }
  const hLines: number[] = []
  const vLines: number[] = []

  for (let x = elements.length - 1; x >= 0; x--) {
    const d = elements[x]
    if (excludedIds.indexOf(d.id) >= 0 || d.parent) continue

    const v = d.props
    // 对方图形的三条水平线 + 三条垂直线（参考线收集用原始包围盒，位置修正不影响其余图形判定）
    const c = v.y
    const b = v.y + v.h / 2
    const l = v.y + v.h
    const H = v.x
    const G = v.x + v.w / 2
    const w = v.x + v.w
    if (near(b, I, f)) hLines.push(b)
    if (near(c, s, f)) hLines.push(c)
    if (near(l, k, f)) hLines.push(l)
    if (near(l, s, f)) hLines.push(l)
    if (near(c, k, f)) hLines.push(c)

    if (near(G, D, f)) vLines.push(G)
    if (near(H, g, f)) vLines.push(H)
    if (near(w, B, f)) vLines.push(w)
    if (near(w, g, f)) vLines.push(w)
    if (near(H, B, f)) vLines.push(H)

    if (m.h == null) {
      if (near(b, I, f)) {
        // 中线对中线
        m.h = { type: 'middle', y: b }
        t.y = b - t.h / 2
      } else if (near(c, s, f)) {
        // 顶边对顶边
        m.h = { type: 'top', y: c }
        t.y = c
      } else if (near(l, k, f)) {
        // 底边对底边
        m.h = { type: 'bottom', y: l }
        t.y = l - t.h
      } else if (near(l, s, f)) {
        // 对方底边对我的顶边（交叉）
        m.h = { type: 'top', y: l }
        t.y = l
      } else if (near(c, k, f)) {
        // 对方顶边对我的底边（交叉）
        m.h = { type: 'bottom', y: c }
        t.y = c - t.h
      }
    }
    if (m.v == null) {
      if (near(G, D, f)) {
        // 中线对中线
        m.v = { type: 'center', x: G }
        t.x = G - t.w / 2
      } else if (near(H, g, f)) {
        // 左边对左边
        m.v = { type: 'left', x: H }
        t.x = H
      } else if (near(w, B, f)) {
        // 右边对右边
        m.v = { type: 'right', x: w }
        t.x = w - t.w
      } else if (near(w, g, f)) {
        // 对方右边对我的左边（交叉）
        m.v = { type: 'left', x: w }
        t.x = w
      } else if (near(H, B, f)) {
        // 对方左边对我的右边（交叉）
        m.v = { type: 'right', x: H }
        t.x = H - t.w
      }
    }
  }
  m.hLines = sortUniq(hLines)
  m.vLines = sortUniq(vLines)
  return m
}

/** resize 手柄正在移动的边：手柄方向串含 l/r/t/b 即该边在动（对侧边锚定不动） */
function movingEdgesOf(dir: string): {
  left: boolean
  right: boolean
  top: boolean
  bottom: boolean
} {
  return {
    left: dir.includes('l'),
    right: dir.includes('r'),
    top: dir.includes('t'),
    bottom: dir.includes('b'),
  }
}

/** 阈值内最近的候选线（谁近吸谁；等距取先出现的） */
function nearestLine(target: number, cands: number[], f: number): number | null {
  let best: number | null = null
  let bestDist = Infinity
  for (const c of cands) {
    const d = Math.abs(c - target)
    if (d <= f && d < bestDist) {
      best = c
      bestDist = d
    }
  }
  return best
}

/**
 * resize（拖手柄调整尺寸）时的边吸附 + 参考线
 *
 * 与移动吸附的差别：resize 时对侧边是锚点，不能整体平移，所以只把**正在移动的那条边**
 * 修正到候选线上（宽高随之变化，锚点不动）。
 * 参考线也只收集这条移动边命中的位置——一条线对应一次真实吸附，不会出现"有线却不吸"。
 * 八个手柄都不会同时动左右（或上下），故两条轴互不干扰。
 *
 * @param rect        live 矩形（computeResizeRect 的结果，已按 minSize 夹过）
 * @param dir         手柄方向（tl/tr/br/bl/tm/bm/ml/mr）
 * @param excludedIds 排除元素（选中集自身）
 * @param minSize     吸附后不得小于此尺寸（与 resizeOps 同值，防止吸过头翻边）
 */
export function snapResizeRect(
  rect: Rect,
  dir: string,
  excludedIds: string[],
  elements: ElementInstance[],
  minSize = 20,
): { rect: Rect; snap: SnapResult } {
  const f = SNAP_THRESHOLD
  const e = movingEdgesOf(dir)
  const out: Rect = { ...rect }
  const snap: SnapResult = { v: null, h: null, hLines: [], vLines: [] }
  // 正在移动的边（另一条竖边/横边是锚点，不参与）
  const vTarget = e.left ? rect.x : e.right ? rect.x + rect.w : null
  const hTarget = e.top ? rect.y : e.bottom ? rect.y + rect.h : null
  const vHit: number[] = []
  const hHit: number[] = []

  for (let i = elements.length - 1; i >= 0; i--) {
    const d = elements[i]
    if (excludedIds.indexOf(d.id) >= 0 || d.parent) continue
    const p = d.props
    if (vTarget != null) {
      for (const c of [p.x, p.x + p.w / 2, p.x + p.w]) if (near(c, vTarget, f)) vHit.push(c)
    }
    if (hTarget != null) {
      for (const c of [p.y, p.y + p.h / 2, p.y + p.h]) if (near(c, hTarget, f)) hHit.push(c)
    }
  }

  if (vTarget != null && vHit.length > 0) {
    const c = nearestLine(vTarget, vHit, f)
    if (c != null) {
      // 左边在动 → 右下角保持不动；右边在动 → 左下角保持不动
      const w = e.left ? rect.w + rect.x - c : c - rect.x
      if (w >= minSize) {
        if (e.left) out.x = c
        out.w = w
        snap.v = { type: e.left ? 'left' : 'right', x: c }
        snap.vLines = sortUniq(vHit)
      }
    }
  }
  if (hTarget != null && hHit.length > 0) {
    const c = nearestLine(hTarget, hHit, f)
    if (c != null) {
      const h = e.top ? rect.h + rect.y - c : c - rect.y
      if (h >= minSize) {
        if (e.top) out.y = c
        out.h = h
        snap.h = { type: e.top ? 'top' : 'bottom', y: c }
        snap.hLines = sortUniq(hHit)
      }
    }
  }
  return { rect: out, snap }
}

/**
 * 连线自由端点吸附（移植自 snapLinkerLine）
 * 自由端靠近其他图形的边（2px）时吸附
 */export function snapLinkerLine(
  o: number,
  p: number,
  elements: ElementInstance[],
): { v: number | null; h: number | null } {
  const q = { v: null as number | null, h: null as number | null }
  const k = 2
  for (let h = elements.length - 1; h >= 0; h--) {
    const l = elements[h]
    if (l.parent) continue
    // linkable === false 的图形不参与连线吸附（braces/parentheses 等装饰性图形）
    if (l.attribute?.linkable === false) continue
    const f = l.props
    if (q.h == null) {
      const d = f.y
      const j = f.y + f.h
      if (d >= p - k && d <= p + k) q.h = d
      else if (j >= p - k && j <= p + k) q.h = j
    }
    if (q.v == null) {
      const e = f.x
      const n = f.x + f.w
      if (e >= o - k && e <= o + k) q.v = e
      else if (n >= o - k && n <= o + k) q.v = n
    }
    if (q.h != null && q.v != null) break
  }
  return q
}
