// 图形主体 Canvas 2D 绘制（ElementRenderer 与创建预览共用）
import type Konva from 'konva'
import type { ElementInstance, LineStyle } from '@/types'
import { rgbToCSS } from '@/types'
import { executePathAction, getPathActions, parsePathSegment } from '@/core/utils/pathActions'

function applyLineDash(
  ctx: CanvasRenderingContext2D,
  style: LineStyle['lineStyle'] | undefined,
): void {
  if (style === 'dashed') ctx.setLineDash([8, 4])
  else if (style === 'dot') ctx.setLineDash([2, 3])
  else if (style === 'dotdash') ctx.setLineDash([2, 3, 8, 4])
  else ctx.setLineDash([])
}

/** 图片缓存：src → HTMLImageElement；加载完成后请求 Konva 重绘 */
const imageCache = new Map<string, HTMLImageElement>()
function cachedImage(src: string, shape: Konva.Shape): HTMLImageElement {
  const hit = imageCache.get(src)
  if (hit) return hit
  const img = new Image()
  img.onload = () => shape.getLayer()?.batchDraw()
  img.src = src
  imageCache.set(src, img)
  return img
}

/** 图片元素绘制：contain / cover / stretch 三种填充模式 */
function drawImage(
  ctx: CanvasRenderingContext2D,
  shape: Konva.Shape,
  element: ElementInstance,
): void {
  const src = element.imageSrc
  if (!src) return
  const img = cachedImage(src, shape)
  if (!img.complete || img.naturalWidth === 0) return
  const w = shape.width()
  const h = shape.height()
  const mode = element.imageMode ?? 'contain'
  if (mode === 'stretch') {
    ctx.drawImage(img, 0, 0, w, h)
    return
  }
  const ratio = img.naturalWidth / img.naturalHeight
  let dw = w
  let dh = h
  if (mode === 'contain') {
    if (ratio > w / h) dw = w
    else dh = h
    if (ratio > w / h) dh = w / ratio
    else dw = h * ratio
  } else {
    if (ratio > w / h) dh = h
    else dw = w
    if (ratio > w / h) dw = h * ratio
    else dh = w / ratio
  }
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
}

/**
 * 绘制图形主体：路径 + 填充 + 描边（虚线样式）
 * 尺寸从 Konva Shape 实时读取 —— resize 直操期间无需重建
 */
export function makeShapeSceneFunc(element: ElementInstance) {
  const { path } = element
  const fillStyle = element.fillStyle ?? { type: 'solid', color: '255,255,255' }
  const lineStyle = element.lineStyle ?? { lineWidth: 2, lineColor: '50,50,50', lineStyle: 'solid' }

  return (context: unknown, shape: Konva.Shape): void => {
    const ctx = context as unknown as CanvasRenderingContext2D

    // 阴影：shadowEnabled 开启时设置 shadow 属性，否则重置为透明
    const ss = element.shapeStyle
    if (ss.shadowEnabled) {
      ctx.shadowColor = ss.shadowColor ? rgbToCSS(ss.shadowColor) : 'rgba(0,0,0,0.5)'
      ctx.shadowBlur = ss.shadowBlur ?? 0
      ctx.shadowOffsetX = ss.shadowOffsetX ?? 0
      ctx.shadowOffsetY = ss.shadowOffsetY ?? 0
    } else {
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 0
    }

    const dims = { w: shape.width(), h: shape.height() }
    if (element.flipX || element.flipY) {
      ctx.save()
      ctx.translate(dims.w / 2, dims.h / 2)
      ctx.scale(element.flipX ? -1 : 1, element.flipY ? -1 : 1)
      ctx.translate(-dims.w / 2, -dims.h / 2)
    }
    if (path.length > 0) {
      for (const subPath of path) {
        const segment = parsePathSegment(subPath)
        const subFillStyle = segment.fillStyle
          ? { ...fillStyle, ...segment.fillStyle }
          : fillStyle
        const subLineStyle = { ...lineStyle, ...segment.lineStyle }

        ctx.beginPath()
        for (const action of getPathActions(subPath)) {
          executePathAction(ctx, action, dims)
        }
        if (subFillStyle.type === 'solid' && subFillStyle.color) {
          ctx.fillStyle = rgbToCSS(subFillStyle.color)
          ctx.fill(segment.fillRule === 'evenodd' ? 'evenodd' : 'nonzero')
        } else if (subFillStyle.type === 'gradient') {
          const grad = subFillStyle.gradientType === 'radial'
            ? ctx.createRadialGradient(dims.w / 2, dims.h / 2, 0, dims.w / 2, dims.h / 2, Math.max(dims.w, dims.h) / 2)
            : (() => {
                const rad = ((subFillStyle.angle ?? 0) * Math.PI) / 180
                const dx = (Math.cos(rad) * dims.w) / 2
                const dy = (Math.sin(rad) * dims.h) / 2
                return ctx.createLinearGradient(dims.w / 2 - dx, dims.h / 2 - dy, dims.w / 2 + dx, dims.h / 2 + dy)
              })()
          grad.addColorStop(0, rgbToCSS(subFillStyle.beginColor ?? '255,255,255'))
          grad.addColorStop(1, rgbToCSS(subFillStyle.endColor ?? '200,200,200'))
          ctx.fillStyle = grad
          ctx.fill(segment.fillRule === 'evenodd' ? 'evenodd' : 'nonzero')
        }
        if (subLineStyle.lineWidth && subLineStyle.lineWidth > 0) {
          ctx.strokeStyle = subLineStyle.lineColor ? rgbToCSS(subLineStyle.lineColor) : '#000'
          ctx.lineWidth = subLineStyle.lineWidth
          applyLineDash(ctx, subLineStyle.lineStyle)
          ctx.stroke()
          ctx.setLineDash([])
        }
      }
    }
    if (element.name === 'image') drawImage(ctx, shape, element)
    if (element.flipX || element.flipY) ctx.restore()
  }
}
