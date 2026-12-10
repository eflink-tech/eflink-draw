// ═══════════════════════════════════════════
// 基础类型
// ═══════════════════════════════════════════

/** RGB 颜色字符串，如 "255,255,255" */
export type RGBColor = string

/** 坐标/尺寸值：数字或表达式字符串（如 "w/2", "h*0.5"） */
export type Dimension = number | string

/** 路径动作 */
export type PathAction =
  | { action: 'move'; x: Dimension; y: Dimension }
  | { action: 'line'; x: Dimension; y: Dimension }
  | {
      action: 'curve'
      x1: Dimension; y1: Dimension
      x2: Dimension; y2: Dimension
      x: Dimension; y: Dimension
    }
  | {
      action: 'quadraticCurve'
      x1: Dimension; y1: Dimension
      x: Dimension; y: Dimension
    }
  | { action: 'close' }

/** 带独立样式的子路径（对齐旧系统 path[i].lineStyle / fillStyle） */
export interface StyledPathSegment {
  actions: PathAction[]
  lineStyle?: Partial<LineStyle>
  fillStyle?: Partial<FillStyle>
  /** 填充绕序：SVG fill-rule="evenodd"（镂空字形/图标内孔），默认 nonzero */
  fillRule?: 'nonzero' | 'evenodd'
}

/** 一条路径 = 纯动作数组，或带样式的对象 */
export type PathDefinition = PathAction[] | StyledPathSegment

// ═══════════════════════════════════════════
// 样式类型
// ═══════════════════════════════════════════

export interface FillStyle {
  type: 'solid' | 'gradient' | 'none'
  color?: RGBColor
  gradientType?: 'linear' | 'radial'
  beginColor?: RGBColor
  endColor?: RGBColor
  angle?: number
}

export interface LineStyle {
  lineWidth?: number
  lineColor?: RGBColor
  lineStyle?: 'solid' | 'dashed' | 'dot' | 'dotdash'
}

export type ArrowStyle =
  | 'none'
  | 'solidArrow'
  | 'dashedArrow'
  | 'normal'
  | 'solidDiamond'
  | 'dashedDiamond'
  | 'solidCircle'
  | 'dashedCircle'
  | 'cross'

export interface FontStyle {
  fontFamily?: string
  size?: number
  color?: RGBColor
  bold?: boolean
  italic?: boolean
  underline?: boolean
  textAlign?: 'left' | 'center' | 'right'
  vAlign?: 'top' | 'middle' | 'bottom'
  orientation?: 'horizontal' | 'vertical'
}

/** 默认字号（图形/连线共用；实例化时恒填充，兜底用于外部注入的缺字段文档） */
export const DEFAULT_FONT_SIZE = 13
export const DEFAULT_LINE_WIDTH = 1.5
export const TEXT_LINE_HEIGHT = 1.25

// ═══════════════════════════════════════════
// 图形结构类型
// ═══════════════════════════════════════════

export interface TextBlock {
  position: { x: Dimension; y: Dimension; w: Dimension; h: Dimension }
  text: string
  fontStyle?: Partial<FontStyle>
}

/** 图形文本内边距（世界坐标 px，负值 = 文本区外扩） */
export interface TextPadding {
  top: number
  right: number
  bottom: number
  left: number
}

export interface Anchor {
  x: Dimension
  y: Dimension
}

export interface DataAttribute {
  name: string
  type: 'number' | 'string' | 'link' | 'boolean'
  value: string | number | boolean
  category: string
  id?: string
}

export interface ShapeAttribute {
  container?: boolean
  visible?: boolean
  rotatable?: boolean
  linkable?: boolean
  collapsable?: boolean
  collapsed?: boolean
  markerOffset?: number
}

// ═══════════════════════════════════════════
// Schema 图形定义
// ═══════════════════════════════════════════

// 四角为缩放手柄方向；'t'/'r'/'b'/'l' 为四边中点（个别图形如泳道声明使用，
// 当前渲染器仅渲染四角手柄，边中点数据保留供后续扩展）
export type ResizeDirection = 'tl' | 'tr' | 'br' | 'bl' | 't' | 'r' | 'b' | 'l'

export interface ShapeDefinition {
  name: string
  title: string
  category: string
  group?: string
  groupName?: string | null
  attribute?: ShapeAttribute
  resizeDir?: ResizeDirection[]
  props?: { w?: number; h?: number }
  anchors?: Anchor[]
  textBlock?: TextBlock[]
  path: PathDefinition[]
  drawIcon?: (w: number, h: number) => PathDefinition[]
  lineStyle?: LineStyle
  fillStyle?: FillStyle
  fontStyle?: FontStyle
  /** 泳道图：泳道（列/行）数量 */
  laneCount?: number
  /** 泳道图：阶段分隔数量 */
  stageCount?: number
  shapeStyle?: {
    alpha?: number
    /** 阴影开关（false 时即使有 shadow* 字段也不渲染） */
    shadowEnabled?: boolean
    shadowColor?: RGBColor
    shadowBlur?: number
    shadowOffsetX?: number
    shadowOffsetY?: number
  }
  dataAttributes?: DataAttribute[]
}

// ═══════════════════════════════════════════
// 运行时元素实例
// ═══════════════════════════════════════════

/** 图层定义：元素通过 layerId 归属；图层顺序即数组顺序（前 = 底） */
export interface LayerRecord {
  id: string
  name: string
  visible: boolean
  locked: boolean
}

/** 多页文档中的一页（当前活动页始终同步在 DocumentData.page / elements 上） */
export interface PageRecord {
  id: string
  name: string
  page: PageConfig
  elements: Record<string, ElementInstance | LinkerInstance>
  layers: LayerRecord[]
}

export interface ElementInstance {
  id: string
  name: string
  title: string
  category: string
  /** 所属图层 id；缺省视为默认图层 */
  layerId?: string
  /** 图片元素的数据源（dataURL / blob URL / http URL）；name='image' 时有效 */
  imageSrc?: string
  /** 图片填充模式：contain 完整显示 / cover 裁切铺满 / stretch 拉伸 */
  imageMode?: 'contain' | 'cover' | 'stretch'
  /** 水平/垂直翻转（绘制时围绕元素中心） */
  flipX?: boolean
  flipY?: boolean
  /** 悬浮提示（导出 XML/HTML 时保留，画布 hover 展示） */
  tooltip?: string
  /** 标签（用于检索/分类，逗号分隔亦可） */
  tags?: string[]

  group: string
  groupName: string | null
  locked: boolean
  link: string
  children: string[]
  parent: string
  /**
   * 组合标识（⌘G/⇧⌘G）。同 groupId 的图形在"选择"时展开为整组。
   */
  groupId?: string
  resizeDir: ResizeDirection[]
  attribute: ShapeAttribute
  dataAttributes: DataAttribute[]
  props: {
    x: number
    y: number
    w: number
    h: number
    zindex: number
    angle: number  // 弧度
  }
  shapeStyle: {
    alpha: number
    /** 阴影开关（false 时即使有 shadow* 字段也不渲染） */
    shadowEnabled?: boolean
    shadowColor?: RGBColor
    shadowBlur?: number
    shadowOffsetX?: number
    shadowOffsetY?: number
  }
  lineStyle: LineStyle
  fillStyle: FillStyle
  path: PathDefinition[]
  fontStyle: FontStyle
  textBlock: TextBlock[]
  /**
   * 文本内边距：对每块 textBlock 的求值矩形再内缩（渲染/编辑/命中同一口径）。
   * undefined = 无内缩，完全沿用 schema 的 position 表达式。
   */
  textPadding?: TextPadding
  anchors: Anchor[]
  /** 泳道图：泳道（列/行）数量（path/textBlock 由其重建） */
  laneCount?: number
  /** 泳道图：阶段分隔数量 */
  stageCount?: number
  /** 泳道图：各泳道背景色（索引 i 对应第 i 个泳道；空洞/undefined = 该泳道无填充） */
  laneColors?: (RGBColor | undefined)[]
  /** 泳道图：各二级标题格（泳道头格）背景色，索引与 laneColors 对齐 */
  laneHeadColors?: (RGBColor | undefined)[]
  /** 泳道图：标题栏背景色（缺省 = 无填充） */
  titleColor?: RGBColor
  /**
   * 泳道图：泳道分隔线位置累积比率（N 泳道 = N-1 个值，范围 (0,1) 严格递增）。
   * 垂直泳道 = x 轴比率；水平泳道 = y 轴比率。
   * undefined / 空数组 = 等分（兼容旧数据）。
   */
  laneRatios?: number[]
  /** 代码块：代码语言标注（plaintext/js/ts/python/java/sql/json/html/css/markdown），仅标注不做语法高亮 */
  codeLanguage?: string
  /** 代码块：主题（light/dark），决定背景色与文字色 */
  codeTheme?: 'light' | 'dark'
}

/**
 * 连线端点持久附着到另一条连线（junction 交叉连接）
 * 仅当端点 id 为 null（非图形锚点附着）时有意义。
 * t 语义与 cursorPointAt 参数一致：line=lerp 参数 / broken=全路径累计
 * 长度比例 / curve=三次贝塞尔参数，解析时零换算直接 cursorPointAt(宿主, t)。
 */
export interface LinkerJunction {
  /** 宿主连线 id */
  linkerId: string
  /** 路径参数 ∈ [0,1] */
  t: number
}

/** 连线文字相对位置：t = 沿线弧长参数（0 起点 → 1 终点），normal = 该点法向偏移（世界坐标，切向 (dx,dy) 的 (dy,-dx) 方向为正） */
export interface LinkerTextOffset {
  t: number
  normal: number
}

export interface LinkerInstance {
  id: string
  name: 'linker'
  /** 所属图层 id；缺省视为默认图层 */
  layerId?: string
  /** 悬浮提示 */
  tooltip?: string
  /** 标签 */
  tags?: string[]
  /** id 为 null 表示自由端点（未吸附到图形锚点）；junction 表示附着在另一条连线上 */
  from: { id: string | null; x: number; y: number; angle: number; junction?: LinkerJunction }
  to: { id: string | null; x: number; y: number; angle: number; junction?: LinkerJunction }
  text: string
  /** 连线文字锚点（世界坐标）：线身双击处；缺省回落到线中点。一条连线仅此一个文字点 */
  textPos?: { x: number; y: number }
  /** 文字拖拽后的相对位置（与 textPos 互斥，优先级更高；沿线参数化，图形移动/路由重算后自动跟随） */
  textOffset?: LinkerTextOffset
  /** UML 时序消息：两端附着激活条（fromDir/toDir = 条缘 1 右 / -1 左）或生命线/销毁符中轴（0）。y = 消息高度（恒水平）；loopW/H = 自消息回环尺寸（from.id === to.id 时有效） */
  seq?: SeqMessageData
  /** 分段文字：seg = 段下标（pts[seg] → pts[seg+1]，1 起），每段直线可独立设置文字 */
  segTexts?: Array<{ seg: number; text: string; offset?: LinkerTextOffset }>
  fontStyle?: FontStyle
  linkerType: 'curve' | 'broken' | 'line'
  lineStyle: LineStyle & {
    beginArrowStyle?: ArrowStyle
    endArrowStyle?: ArrowStyle
  }
  points: Array<{ x: number; y: number }>
  /** 手动路由：线身被段拖拽调整过；图形移动时仅拉伸端段，不全量重算 */
  manualRoute?: boolean
  locked: boolean
  dataAttributes: DataAttribute[]
  group: string
  props: { zindex: number }
}

/** UML 时序消息参数 */
export interface SeqMessageData {
  /** 消息高度（世界坐标）；两端恒保持此 y（水平消息） */
  y: number
  /** 源端点位置：1 = 激活条右缘，-1 = 左缘，0 = 生命线/销毁符中轴 */
  fromDir: 1 | -1 | 0
  /** 目标端点位置（含义同 fromDir） */
  toDir: 1 | -1 | 0
  /** 自消息回环宽/高（世界 px，缺省 36/24）；from.id === to.id 时有效 */
  loopW?: number
  loopH?: number
}

/** 连线草稿（锚点拖拽创建连线期间的临时数据） */
export type LinkerDraft = Pick<
  LinkerInstance,
  'from' | 'to' | 'linkerType' | 'lineStyle' | 'points'
>

// ═══════════════════════════════════════════
// 文档结构
// ═══════════════════════════════════════════

export interface PageConfig {
  showGrid: boolean
  gridSize: number
  orientation: 'portrait' | 'landscape'
  height: number
  width: number
  backgroundColor: RGBColor | 'transparent'
  padding: number
  title?: string
}

export interface DocumentData {
  page: PageConfig
  elements: Record<string, ElementInstance | LinkerInstance>
  meta?: DocumentMeta
  /** 多页数据；旧文档缺省时视为单页（page + elements 即当前页） */
  pages?: PageRecord[]
  /** 当前激活页 id；与 pages 配套 */
  activePageId?: string
}

/** 新建默认图层（每页至少一层） */
export function createDefaultLayer(name = '图层 1'): LayerRecord {
  return { id: `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name, visible: true, locked: false }
}

/** 由当前 page/elements 生成页记录 */
export function createPageRecord(page: PageConfig, elements: DocumentData['elements'], name?: string, layers?: LayerRecord[]): PageRecord {
  return {
    id: `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: name ?? page.title ?? DEFAULT_PAGE_TITLE,
    page: JSON.parse(JSON.stringify(page)) as PageConfig,
    elements: JSON.parse(JSON.stringify(elements)) as DocumentData['elements'],
    layers: layers?.length ? JSON.parse(JSON.stringify(layers)) as LayerRecord[] : [createDefaultLayer()],
  }
}

/**
 * 文档元信息。iconGroups 记录用到的网络拓扑图标品类，打开文档时定向预载面板；
 * 元素自带 path 快照，渲染不依赖它，缺失只影响面板显示。
 */
export interface DocumentMeta {
  iconGroups?: string[]
  [key: string]: unknown
}

// ═══════════════════════════════════════════
// 工具类型
// ═══════════════════════════════════════════

/** 判断元素是否为连线 */
export function isLinker(el: ElementInstance | LinkerInstance): el is LinkerInstance {
  return el.name === 'linker'
}

/** 纯文本图形（无填充/描边，属性面板仅文本与度量） */
export function isTextOnlyShape(el: ElementInstance): boolean {
  return el.name === 'text' || el.name === 'freetext'
}

/** RGB 字符串转 CSS rgb() */
export function rgbToCSS(rgb: RGBColor): string {
  return `rgb(${rgb})`
}

/** 创建默认的 PageConfig */
/** 新建文档的默认页面标题（中文原文）；界面按 locale 用 draw.untitled 文案替换展示 */
export const DEFAULT_PAGE_TITLE = '未命名图表'

export function createDefaultPageConfig(overrides?: Partial<PageConfig>): PageConfig {
  return {
    showGrid: true,
    gridSize: 10,
    orientation: 'landscape',
    height: 1200,
    width: 1600,
    backgroundColor: '255,255,255',
    padding: 0,
    title: DEFAULT_PAGE_TITLE,
    ...overrides,
  }
}

/** 创建空的 DocumentData */
export function createEmptyDocument(name?: string): DocumentData {
  return {
    page: createDefaultPageConfig({ title: name }),
    elements: {},
  }
}
