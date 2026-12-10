// 文字编辑定位与命中
// textBlock position 表达式求值 + 内部边距内缩 + 双击点反旋命中（pointInRect）。
import type { ElementInstance, TextBlock, TextPadding } from '@/types'
import { evaluateExpression } from '@/core/utils/expression'
import { worldToLocalPoint } from './interaction'

/** textBlock 块矩形（相对图形左上角；w/h 为图形实际尺寸时的求值结果） */
export interface BlockRect {
  x: number
  y: number
  w: number
  h: number
}

/** 两侧内缩：和不超过块尺寸，超出时按比例收敛（避免负宽高）；负值外扩原样保留 */
function insetPair(start: number, end: number, size: number): [number, number] {
  const sum = start + end
  if (sum <= 0 || sum <= size) return [start, end]
  const k = size / sum
  return [start * k, end * k]
}

/** 按图形内部边距内缩块矩形（pad 缺省 = 原样返回） */
export function insetBlockRect(r: BlockRect, pad?: Partial<TextPadding>): BlockRect {
  const l = pad?.left ?? 0
  const rr = pad?.right ?? 0
  const t = pad?.top ?? 0
  const b = pad?.bottom ?? 0
  if (!l && !rr && !t && !b) return r
  const [pl, pr] = insetPair(l, rr, r.w)
  const [pt, pb] = insetPair(t, b, r.h)
  return {
    x: r.x + pl,
    y: r.y + pt,
    w: Math.max(0, r.w - pl - pr),
    h: Math.max(0, r.h - pt - pb),
  }
}

/** 求值 textBlock 的 position 表达式，并按图形内部边距内缩 */
export function evalTextBlockRect(
  tb: TextBlock,
  w: number,
  h: number,
  pad?: Partial<TextPadding>,
): BlockRect {
  return insetBlockRect(
    {
      x: evaluateExpression(tb.position.x, { w, h }),
      y: evaluateExpression(tb.position.y, { w, h }),
      w: evaluateExpression(tb.position.w, { w, h }),
      h: evaluateExpression(tb.position.h, { w, h }),
    },
    pad,
  )
}

function pointInBlockRect(local: { x: number; y: number }, r: BlockRect): boolean {
  return local.x >= r.x && local.x <= r.x + r.w && local.y >= r.y && local.y <= r.y + r.h
}

/** 多块图形：分隔线间隙等未精确命中时，选距块中心最近的块 */
function nearestTextBlockIndex(el: ElementInstance, local: { x: number; y: number }): number {
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < el.textBlock!.length; i++) {
    const r = evalTextBlockRect(el.textBlock![i]!, el.props.w, el.props.h, el.textPadding)
    const cx = r.x + r.w / 2
    const cy = r.y + r.h / 2
    const dist = (local.x - cx) ** 2 + (local.y - cy) ** 2
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

/**
 * 命中双击点的 textBlock 下标（worldToLocalPoint 含绕中心旋转反算）
 * - 单块图形未命中块矩形时返回 0（块几乎铺满全域，双击边缘也应进入编辑）
 * - 多块图形未精确命中时返回最近块（避免编排任务等总是落到块 0）
 * - 无 textBlock 返回 -1（不进入编辑）
 */
export function hitTextBlock(el: ElementInstance, wx: number, wy: number): number {
  if (!el.textBlock || el.textBlock.length === 0) return -1
  const local = worldToLocalPoint(el, wx, wy)
  if (!local) return -1
  for (let i = 0; i < el.textBlock.length; i++) {
    const r = evalTextBlockRect(el.textBlock[i]!, el.props.w, el.props.h, el.textPadding)
    if (pointInBlockRect(local, r)) return i
  }
  if (el.textBlock.length > 1) return nearestTextBlockIndex(el, local)
  return 0
}
