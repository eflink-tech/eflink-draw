// 图片插入：文件选择 / 拖拽 / 粘贴统一入口，生成 name='image' 的图形元素。
import { useEditorStore } from '@/store/editorStore'
import { shapeRegistry } from '@/core/schema/registry'
import { effectivePageSize } from '@/core/editor/grid'

/** 把图片文件读为 dataURL */
function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

/** 获取图片自然尺寸 */
function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 200 })
    img.onerror = () => resolve({ w: 320, h: 200 })
    img.src = src
  })
}

/**
 * 插入图片到当前画布。
 * cx/cy 省略时放在页面中央；无穷大尺寸缩到 480px 以内。
 */
export async function insertImageFile(file: File, cx?: number, cy?: number): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null
  try {
    const src = await readAsDataUrl(file)
    const size = await imageSize(src)
    const st = useEditorStore.getState()
    const page = effectivePageSize(st.document.page)
    const k = Math.min(1, 480 / Math.max(size.w, size.h))
    const w = Math.max(24, Math.round(size.w * k))
    const h = Math.max(24, Math.round(size.h * k))
    const centerX = cx ?? page.width / 2
    const centerY = cy ?? page.height / 2
    const el = shapeRegistry.createElement('rectangle', centerX - w / 2, centerY - h / 2)!
    el.name = 'image'
    el.title = '图片'
    el.imageSrc = src
    el.imageMode = 'contain'
    el.layerId = st.layers[0]?.id
    el.props = { ...el.props, w, h, zindex: Math.max(0, ...Object.values(st.document.elements).map((e) => e.props.zindex)) + 1 }
    el.textBlock = []
    el.path = [[
      { action: 'move', x: 0, y: 0 },
      { action: 'line', x: 'w', y: 0 },
      { action: 'line', x: 'w', y: 'h' },
      { action: 'line', x: 0, y: 'h' },
      { action: 'close' },
    ]]
    el.fillStyle = { type: 'none' }
    el.lineStyle = { ...el.lineStyle, lineWidth: 0 }
    st.addElement(el)
    st.selectIds([el.id], 'replace')
    return el.id
  } catch {
    return null
  }
}
