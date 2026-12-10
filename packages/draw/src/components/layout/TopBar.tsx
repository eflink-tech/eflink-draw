// src/components/layout/TopBar.tsx
import { useState, useRef, useEffect } from 'react'
import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical,
  AlignCenter, AlignHorizontalSpaceAround, AlignHorizontalSpaceBetween,
  AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceBetween,
  ArrowDownToLine, ArrowLeftRight, ArrowUpDown, ArrowUpToLine,
  Bold, BringToFront, ClipboardPaste, Copy, CopyPlus, Download, Expand,
  FilePlus2, Group, History, Image, ImagePlus, Italic, Keyboard, LayoutTemplate, Link2, Network, Search,
  Circle, LayoutGrid, Lock, Maximize, MessageCircle, MousePointerSquareDashed, PanelLeft, Pencil,
  Paintbrush as FormatBrush, Redo2, Scissors, SendToBack, Share2, Shapes, SlidersHorizontal, Scaling,
  Sparkles, Spline, Trash2, Type, Undo2, Ungroup, Unlock, Upload, Underline, ZoomIn, ZoomOut,
} from 'lucide-react'
import { OfficeHeader, useI18n, type OfficeHeaderBrand, type OfficeMenu } from '@eflink-tech/office-kit'
import { displayDocTitle } from '@/i18n'
import { IconButton } from '@/components/common/IconButton'
import { Tooltip } from '@/components/common/Tooltip'
import { ColorPicker } from '@/components/common/ColorPicker'
import { LineStyleDropdown } from '@/components/common/LineStyleDropdown'
import { LineTypeDropdown } from '@/components/common/LineTypeDropdown'
import { ArrowStyleDropdown } from '@/components/common/ArrowStyleDropdown'
import { useUIStore } from '@/store/uiStore'
import { useEditorStore } from '@/store/editorStore'
import { applyFontPatch } from '@/core/editor/styleOps'
import { isLinker, type ArrowStyle, type ElementInstance, type LinkerInstance } from '@/types'
import { PromptDialog } from '@/components/common/PromptDialog'
import { TemplatePickerDialog } from '@/components/templates/TemplatePickerDialog'
import { ExportImage } from '@/components/export/ExportImage'
import { HotkeyDialog } from '@/components/common/HotkeyDialog'
import { insertImageFile } from '@/core/editor/imageInsert'
import { ImportDialog } from '@/components/io/ImportDialog'
import { ExportDialog } from '@/components/io/ExportDialog'
import { VersionHistoryDialog } from '@/components/io/VersionHistoryDialog'
import { appendSnapshot } from '@/core/editor/persistence'
import { applyUserAutoLayout as applyAutoLayout } from '@/core/editor/userAutoLayout'
import { FindReplaceDialog } from '@/components/io/FindReplaceDialog'
import { ReplaceShapeDialog } from '@/components/io/ReplaceShapeDialog'
import { applyLayerAction } from '@/core/editor/layerAction'
import { getLinkerPoints } from '@/core/editor/linker'
import { makeStoreRectGetter } from '@/core/editor/interaction'
import logoUrl from '@/assets/draw-doculuma-logo.png'
import { getEditorBackHref } from '@/core/editor/chrome'
import { ShareDialog } from './ShareDialog'
import { getDrawShareHandler } from '@/core/share/shareBridge'
import type { DocumentData } from '@/types'

/** Mac 平台判定（快捷键显示用；行为层兼容见 Canvas.tsx 的 metaKey） */
const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/** 修饰键快捷键显示：Mac → ⌘Z / ⇧⌘]，其余 → Ctrl+Z / Ctrl+Shift+] */
function shortcutText(key: string, shift = false): string {
  return IS_MAC ? `${shift ? '⇧' : ''}⌘${key}` : `${shift ? 'Shift+' : ''}Ctrl+${key}`
}

/** 层级快捷键：⌘]/⌘[ 置顶置底；⌥]/⌥[ 上移下移（Mac 兼容） */
function layerShortcutText(key: string, step = false): string {
  if (step) {
    return IS_MAC ? `⌥${key}` : `Alt+${key}`
  }
  return IS_MAC ? `⌘${key}` : `Ctrl+${key}`
}

/** 下拉菜单项 */
interface MenuItem {
  label: string
  shortcut?: string
  onClick: () => void
  disabled?: boolean
  icon?: React.ReactNode
}

/** 填充颜色按钮（油漆桶图标，截图效果） */
function FillColorButton({
  value,
  onSelect,
  disabled = false,
}: {
  value: string | null
  onSelect: (rgb: string | null) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  const { t } = useI18n()

  return (
    <Tooltip text={t('draw.toolbar.fillColor')} disabled={disabled}>
      <div className="relative inline-block">
      <button
        ref={btnRef}
        disabled={disabled}
        /* open 时红框+浅红底，标明是哪个按钮拉下的面板 */
        className={`inline-flex items-center border rounded transition-colors cursor-pointer disabled:opacity-50 ${
          open ? 'border-[#833] bg-[#fde8e8]' : 'border-[#ccc] bg-white hover:border-[#833]'
        }`}
        style={{ width: 42, height: 24 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {/* 左侧油漆桶图标 */}
        <div className="flex-1 h-full flex items-center justify-center px-[2px]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            {/* 桶身 */}
            <path
              d="M4 7L5.5 13H11.5L13 7H4Z"
              fill={value ? `rgb(${value})` : 'transparent'}
              stroke="#555"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            {/* 桶口 */}
            <line x1="3.5" y1="7" x2="13.5" y2="7" stroke="#555" strokeWidth="1.2" />
            {/* 提手 */}
            <path
              d="M6 7V4.5C6 3.5 7 2.5 8 2.5C9 2.5 10 3.5 10 4.5V7"
              stroke="#555"
              strokeWidth="1.2"
              fill="none"
              strokeLinecap="round"
            />
            {/* 滴落的颜料 */}
            <circle cx="8" cy="14.5" r="1" fill={value ? `rgb(${value})` : '#555'} />
          </svg>
        </div>
        {/* 右侧下拉箭头 */}
        <div className="flex items-center justify-center w-[16px] h-full border-l border-[#ddd] bg-[#f0f0f0]">
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M2 3L4 5.5L6 3" stroke="#666" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>
      {open && (
        <ColorPicker
          value={value}
          onSelect={(rgb) => {
            onSelect(rgb)
            setOpen(false)
          }}
          onLiveSelect={onSelect}
          transparent={true}
          anchorRef={btnRef}
          onClose={() => setOpen(false)}
        />
      )}
      </div>
    </Tooltip>
  )
}

/** 文本颜色按钮（带下划线A） */
function TextColorButton({
  value,
  onSelect,
  disabled = false,
}: {
  value: string | null
  onSelect: (rgb: string | null) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const { t } = useI18n()

  return (
    <Tooltip text={t('draw.toolbar.textColor')} disabled={disabled}>
      <div className="relative inline-block">
      <button
        ref={btnRef}
        disabled={disabled}
        /* open 时红框+浅红底，标明是哪个按钮拉下的面板 */
        className={`inline-flex items-center border rounded transition-colors cursor-pointer disabled:opacity-50 ${
          open ? 'border-[#833] bg-[#fde8e8]' : 'border-[#ccc] bg-white hover:border-[#833]'
        }`}
        style={{ width: 42, height: 24 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {/* 左侧带下划线A图标 */}
        <div className="flex-1 h-full flex items-center justify-center px-[2px]">
          <svg width="16" height="16" viewBox="0 0 16 16">
            <text
              x="8"
              y="11"
              textAnchor="middle"
              fontSize="12"
              fontFamily="Arial"
              fill="#333"
              fontWeight="bold"
            >
              A
            </text>
            <line
              x1="2"
              y1="14"
              x2="14"
              y2="14"
              stroke={value ? `rgb(${value})` : '#333'}
              strokeWidth="2"
            />
          </svg>
        </div>
        {/* 右侧下拉箭头 */}
        <div className="flex items-center justify-center w-[16px] h-full border-l border-[#ddd] bg-[#f0f0f0]">
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M2 3L4 5.5L6 3" stroke="#666" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>
      {open && (
        <ColorPicker
          value={value}
          onSelect={(rgb) => {
            onSelect(rgb)
            setOpen(false)
          }}
          onLiveSelect={onSelect}
          transparent={false}
          anchorRef={btnRef}
          onClose={() => setOpen(false)}
        />
      )}
      </div>
    </Tooltip>
  )
}

/** 线条颜色按钮（边框线条图标） */
function LineColorButton({
  value,
  onSelect,
  disabled = false,
}: {
  value: string | null
  onSelect: (rgb: string | null) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const { t } = useI18n()

  return (
    <Tooltip text={t('draw.toolbar.lineColor')} disabled={disabled}>
      <div className="relative inline-block">
      <button
        ref={btnRef}
        disabled={disabled}
        /* open 时红框+浅红底，标明是哪个按钮拉下的面板 */
        className={`inline-flex items-center border rounded transition-colors cursor-pointer disabled:opacity-50 ${
          open ? 'border-[#833] bg-[#fde8e8]' : 'border-[#ccc] bg-white hover:border-[#833]'
        }`}
        style={{ width: 42, height: 24 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {/* 左侧线条图标（矩形边框） */}
        <div className="flex-1 h-full flex items-center justify-center px-[2px]">
          <svg width="16" height="16" viewBox="0 0 16 16">
            <rect
              x="3"
              y="3"
              width="10"
              height="10"
              fill="transparent"
              stroke={value ? `rgb(${value})` : '#666'}
              strokeWidth="1.5"
            />
          </svg>
        </div>
        {/* 右侧下拉箭头 */}
        <div className="flex items-center justify-center w-[16px] h-full border-l border-[#ddd] bg-[#f0f0f0]">
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M2 3L4 5.5L6 3" stroke="#666" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>
      {open && (
        <ColorPicker
          value={value}
          onSelect={(rgb) => {
            onSelect(rgb)
            setOpen(false)
          }}
          onLiveSelect={onSelect}
          transparent={false}
          anchorRef={btnRef}
          onClose={() => setOpen(false)}
        />
      )}
      </div>
    </Tooltip>
  )
}

/** 层级下拉组件（分体式按钮，参考颜色填充按钮效果） */
function LayerDropdown({ items, disabled = false }: {
  items: MenuItem[]
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  // ref 挂在包裹 div 上（同 LineStyleDropdown）：菜单项点击不被外部关闭吞掉
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const { t } = useI18n()

  return (
    <Tooltip text={t('draw.toolbar.layerOrder')} disabled={disabled}>
    <div className="relative inline-block" ref={rootRef}>
      <button
        disabled={disabled}
        /* open 时红框+浅红底，标明是哪个按钮拉下的面板 */
        className={`inline-flex items-center border rounded transition-colors cursor-pointer disabled:opacity-50 ${
          open ? 'border-[#833] bg-[#fde8e8]' : 'border-[#ccc] bg-white hover:border-[#833]'
        }`}
        style={{ width: 42, height: 24 }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {/* 左侧层叠方块图标 */}
        <div className="flex-1 h-full flex items-center justify-center px-[2px]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M8 3L3 6L8 9L13 6L8 3Z" fill="#333" />
            <path d="M3 8L8 11L13 8" stroke="#999" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M3 10L8 13L13 10" stroke="#ccc" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {/* 右侧下拉箭头 */}
        <div className="flex items-center justify-center w-[16px] h-full border-l border-[#ddd] bg-[#f0f0f0]">
          <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
            <path d="M2 3L4 5.5L6 3" stroke="#666" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </button>
      {/* w-max：宽度随内容撑开，配合 whitespace-nowrap 防止标签竖排 */}
      {open && (
        <div className="absolute top-full left-0 mt-1 py-1.5 bg-white border border-gray-200 rounded-lg shadow-lg z-50 w-max min-w-[160px]">
          {items.map((item, i) => (
            <button
              key={i}
              className="w-full px-4 py-2 text-left text-sm text-[#333] hover:bg-gray-50 flex items-center justify-between gap-4 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
              disabled={item.disabled}
              onClick={() => { item.onClick(); setOpen(false) }}
            >
              <span className="flex items-center gap-2.5">
                {item.icon && <span className="flex-shrink-0">{item.icon}</span>}
                {item.label}
              </span>
              {item.shortcut && (
                <span className="text-xs text-[#999] flex-shrink-0">{item.shortcut}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
    </Tooltip>
  )
}

export function TopBar({ branding }: { branding?: OfficeHeaderBrand | false } = {}) {
  const { t } = useI18n();
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const elements = useEditorStore((s) => s.document.elements)
  const brushData = useEditorStore((s) => s.brushData)
  const currentTool = useEditorStore((s) => s.currentTool)
  const page = useEditorStore((s) => s.document.page)

  // 分享弹窗（doc 为点击"分享"时刻的画板快照，弹窗期间编辑不影响本次分享内容）
  const [shareOpen, setShareOpen] = useState(false)
  const [shareDoc, setShareDoc] = useState<DocumentData | null>(null)
  const closeShare = useRef(() => setShareOpen(false)).current
  const openShare = () => {
    const doc = useEditorStore.getState().document
    if (!doc) return
    setShareDoc(doc)
    setShareOpen(true)
  }

  // 获取第一个选中图形（不含连线，用于填充/字体等图形专属属性）
  const firstSelected: ElementInstance | null = (() => {
    if (selectedIds.size === 0) return null
    const firstId = [...selectedIds][0]!
    const el = elements[firstId]
    if (!el || isLinker(el)) return null
    return el
  })()

  // 获取第一个选中元素（含连线，用于线条颜色/样式等共用属性）
  const firstSelectedAny: ElementInstance | LinkerInstance | null = (() => {
    if (selectedIds.size === 0) return null
    const firstId = [...selectedIds][0]!
    return elements[firstId] ?? null
  })()

  // 获取第一个选中连线（线型/箭头工具栏专用）
  const firstSelectedLinker: LinkerInstance | null = (() => {
    if (selectedIds.size === 0) return null
    const firstId = [...selectedIds][0]!
    const el = elements[firstId]
    if (!el || !isLinker(el)) return null
    return el
  })()

  const linkerToolbarDisabled = firstSelectedLinker == null

  // 撤销/重做
  const canUndo = useEditorStore((s) => s.canUndo)
  const canRedo = useEditorStore((s) => s.canRedo)

  const handleUndo = () => useEditorStore.getState().undo()
  const handleRedo = () => useEditorStore.getState().redo()

  // 格式刷
  const handleBrush = () => {
    const st = useEditorStore.getState()
    if (st.brushData) {
      st.cancelBrush()
    } else {
      st.startBrush()
    }
  }

  // B/I/U 切换字体样式（与 ⌘B/⌘I/⌘U 快捷键同一 store action，作用于全部选中）
  const handleFontToggle = (key: 'bold' | 'italic' | 'underline') => {
    useEditorStore.getState().toggleFontStyle(key)
  }

  // 填充颜色（格式为 "r,g,b"）
  const handleFillChange = (rgb: string | null) => {
    if (!rgb) return
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el || isLinker(el)) continue
      st.updateElement(id, {
        fillStyle: { ...el.fillStyle, color: rgb },
      })
    }
  }

  // 文本颜色（格式为 "r,g,b"）
  const handleTextColor = (rgb: string | null) => {
    if (!rgb) return
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el) continue
      if (isLinker(el)) {
        st.updateLinker(id, {
          fontStyle: { ...el.fontStyle, color: rgb },
        })
      } else {
        // 泳道族当前文字目标 → 块级样式；其余 → 图形级
        st.updateElement(id, applyFontPatch(el, { color: rgb }))
      }
    }
  }

  // 线条颜色
  const handleLineColor = (rgb: string | null) => {
    if (!rgb) return
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el) continue
      if (isLinker(el)) {
        st.updateLinker(id, {
          lineStyle: { ...el.lineStyle, lineColor: rgb },
        })
      } else {
        st.updateElement(id, {
          lineStyle: { ...el.lineStyle, lineColor: rgb },
        })
      }
    }
  }

  // 线型（实线/虚线等）
  const handleLineType = (lineStyle: 'solid' | 'dashed' | 'dot' | 'dotdash') => {
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el) continue
      if (isLinker(el)) {
        st.updateLinker(id, {
          lineStyle: { ...el.lineStyle, lineStyle },
        })
      } else {
        st.updateElement(id, {
          lineStyle: { ...el.lineStyle, lineStyle },
        })
      }
    }
  }

  // 连线类型（折线/曲线/直线）
  const handleLinkerType = (linkerType: LinkerInstance['linkerType']) => {
    const st = useEditorStore.getState()
    const getRect = makeStoreRectGetter()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el || !isLinker(el)) continue
      const next = { ...el, linkerType }
      st.updateLinker(id, {
        linkerType,
        points: getLinkerPoints(next, getRect),
      })
    }
  }

  // 起/止箭头
  const handleBeginArrow = (style: ArrowStyle) => {
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el || !isLinker(el)) continue
      st.updateLinker(id, {
        lineStyle: { ...el.lineStyle, beginArrowStyle: style },
      })
    }
  }
  const handleEndArrow = (style: ArrowStyle) => {
    const st = useEditorStore.getState()
    for (const id of st.selectedIds) {
      const el = st.document.elements[id]
      if (!el || !isLinker(el)) continue
      st.updateLinker(id, {
        lineStyle: { ...el.lineStyle, endArrowStyle: style },
      })
    }
  }

  const ARROW_STYLE_ITEMS = [
    { value: 'none' as const, onClick: () => handleBeginArrow('none') },
    { value: 'solidArrow' as const, onClick: () => handleBeginArrow('solidArrow') },
    { value: 'dashedArrow' as const, onClick: () => handleBeginArrow('dashedArrow') },
    { value: 'normal' as const, onClick: () => handleBeginArrow('normal') },
    { value: 'solidDiamond' as const, onClick: () => handleBeginArrow('solidDiamond') },
    { value: 'dashedDiamond' as const, onClick: () => handleBeginArrow('dashedDiamond') },
    { value: 'solidCircle' as const, onClick: () => handleBeginArrow('solidCircle') },
    { value: 'dashedCircle' as const, onClick: () => handleBeginArrow('dashedCircle') },
    { value: 'cross' as const, onClick: () => handleBeginArrow('cross') },
  ]
  const END_ARROW_STYLE_ITEMS = ARROW_STYLE_ITEMS.map((item) => ({
    ...item,
    onClick: () => handleEndArrow(item.value),
  }))

  // 层级调整（与右键菜单共用 applyLayerAction）
  const handleLayer = (action: 'front' | 'back' | 'forward' | 'backward') => {
    applyLayerAction(action)
  }

  // 锁定
  const handleLock = () => {
    useEditorStore.getState().lockShapes([...selectedIds])
  }

  // 解锁
  const handleUnlock = () => {
    useEditorStore.getState().unlockShapes([...selectedIds])
  }

  // 判断当前是否全部锁定
  const allLocked = selectedIds.size > 0 && [...selectedIds].every((id) => elements[id]?.locked)
  // 判断当前是否全部未锁定
  const allUnlocked = selectedIds.size > 0 && [...selectedIds].every((id) => !elements[id]?.locked)

  // 当前填充颜色
  const currentFillColor = firstSelected?.fillStyle?.color ?? null
  // 当前文本颜色
  const currentTextColor = firstSelected?.fontStyle?.color ?? null
  // 当前线条颜色（图形与连线共用，需取含连线的首个选中）
  const currentLineColor = firstSelectedAny?.lineStyle?.lineColor ?? null
  // 当前线型（图形与连线共用，需取含连线的首个选中）
  const currentLineStyle = firstSelectedAny?.lineStyle?.lineStyle ?? 'solid'
  const currentLinkerType = firstSelectedLinker?.linkerType ?? 'broken'
  const currentBeginArrow = firstSelectedLinker?.lineStyle.beginArrowStyle ?? 'none'
  const currentEndArrow = firstSelectedLinker?.lineStyle.endArrowStyle ?? 'solidArrow'

  const [renameOpen, setRenameOpen] = useState(false)
  const [hotkeyOpen, setHotkeyOpen] = useState(false)
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [replaceShapeOpen, setReplaceShapeOpen] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)

  // ⌘F 由画布快捷键广播，统一在此打开查找弹窗
  useEffect(() => {
    const onFind = () => setFindOpen(true)
    window.addEventListener('doculuma:draw:find', onFind)
    return () => window.removeEventListener('doculuma:draw:find', onFind)
  }, [])
  const uiVisible = useUIStore((s) => s.leftPanelVisible)
  const uiVisibleRight = useUIStore((s) => s.rightPanelVisible)
  // 视图菜单「显示 AI 助手」勾选态仍在使用（开关入口已移至右侧竖排工具栏）
  const aiPanelVisible = useUIStore((s) => s.aiPanelVisible)
  const scale = useEditorStore((s) => s.viewport.scale)
  const zoom = (v: number) => useEditorStore.getState().updateViewport({ scale: v })
  const zoomStep = (d: 'in' | 'out') => {
    const st = useEditorStore.getState()
    const next = Math.round((Math.max(0.25, Math.min(4, st.viewport.scale + (d === 'in' ? 0.05 : -0.05))) * 20)) / 20
    st.updateViewport({ scale: next })
  }

  /** 参与排列的对齐/分布/匹配的图形数（非连线、非锁定） */
  const arrangeEligible = [...selectedIds].filter((id) => {
    const el = elements[id]
    return el != null && !isLinker(el) && !el.locked
  }).length
  const canArrange = selectedIds.size > 0

  const menus: OfficeMenu[] = [
    {
      key: 'file',
      label: t('draw.menu.file'),
      items: [
        [{ key: 'rename', label: t('draw.file.rename'), icon: <Pencil size={16} />, onSelect: () => setRenameOpen(true) }],
        [
          {
            key: 'new',
            label: t('draw.file.new'),
            icon: <FilePlus2 size={16} />,
            onSelect: () => {
              if (window.confirm(t('draw.file.newConfirm'))) useEditorStore.getState().newDocument()
            },
          },
          { key: 'template', label: t('draw.file.fromTemplate'), icon: <LayoutTemplate size={16} />, onSelect: () => setTemplatePickerOpen(true) },
          {
            key: 'import',
            label: t('draw.file.importDialog'),
            icon: <Upload size={16} />,
            onSelect: () => setImportOpen(true),
          },
          {
            key: 'download',
            label: t('draw.file.download'),
            icon: <Download size={16} />,
            onSelect: () => setExportOpen(true),
          },
        ],
        [
          { key: 'export', label: t('draw.file.exportDialog'), icon: <Image size={16} />, onSelect: () => setExportOpen(true) },
          {
            key: 'saveVersion', label: t('draw.file.saveVersion'), icon: <Download size={16} />,
            onSelect: () => {
              const s = useEditorStore.getState()
              s.saveDocument()
              appendSnapshot(s.document, 'manual')
            },
          },
          { key: 'history', label: t('draw.file.history'), icon: <History size={16} />, onSelect: () => setHistoryOpen(true) },
        ],
      ],
    },
    {
      key: 'edit',
      label: t('draw.menu.edit'),
      items: [
        [
          { key: 'undo', label: t('action.undo'), icon: <Undo2 size={16} />, shortcut: shortcutText('Z'), disabled: !canUndo(), onSelect: handleUndo },
          { key: 'redo', label: t('action.redo'), icon: <Redo2 size={16} />, shortcut: shortcutText('Z', true), disabled: !canRedo(), onSelect: handleRedo },
        ],
        [
          { key: 'cut', label: t('action.cut'), icon: <Scissors size={16} />, shortcut: shortcutText('X'), disabled: selectedIds.size === 0, onSelect: () => { const st = useEditorStore.getState(); st.copySelectedElements(); st.deleteElements([...st.selectedIds]) } },
          { key: 'copy', label: t('action.copy'), icon: <Copy size={16} />, shortcut: shortcutText('C'), disabled: selectedIds.size === 0, onSelect: () => useEditorStore.getState().copySelectedElements() },
          { key: 'paste', label: t('action.paste'), icon: <ClipboardPaste size={16} />, shortcut: shortcutText('V'), disabled: !useEditorStore.getState().clipboard, onSelect: () => useEditorStore.getState().pasteElements() },
          { key: 'duplicate', label: t('draw.edit.duplicate'), icon: <CopyPlus size={16} />, shortcut: shortcutText('D'), disabled: selectedIds.size === 0, onSelect: () => { useEditorStore.getState().copySelectedElements(); useEditorStore.getState().pasteElements() } },
          { key: 'brush', label: t('draw.edit.formatBrush'), icon: <FormatBrush size={16} />, shortcut: shortcutText('B', true), disabled: selectedIds.size === 0, onSelect: handleBrush },
        ],
        [
          { key: 'selectAll', label: t('action.selectAll'), icon: <MousePointerSquareDashed size={16} />, shortcut: shortcutText('A'), onSelect: () => useEditorStore.getState().selectIds(Object.keys(useEditorStore.getState().document.elements), 'replace') },
          { key: 'delete', label: t('action.delete'), icon: <Trash2 size={16} />, shortcut: '⌦', disabled: selectedIds.size === 0, onSelect: () => useEditorStore.getState().deleteElements([...useEditorStore.getState().selectedIds]) },
        ],
        [{ key: 'find', label: t('draw.action.findReplace'), icon: <Search size={16} />, shortcut: shortcutText('F'), onSelect: () => setFindOpen(true) }],
      ],
    },
    {
      key: 'view',
      label: t('draw.menu.view'),
      items: [
        [
          { key: 'zoomIn', label: t('action.zoomIn'), icon: <ZoomIn size={16} />, shortcut: shortcutText('+'), onSelect: () => zoomStep('in') },
          { key: 'zoomOut', label: t('action.zoomOut'), icon: <ZoomOut size={16} />, shortcut: shortcutText('-'), onSelect: () => zoomStep('out') },
        ],
        [0.5, 0.75, 1, 1.5, 2].map((v) => ({
          key: `zoom${v}`,
          label: `${Math.round(v * 100)}%`,
          checked: scale === v,
          onSelect: () => zoom(v),
        })),
        [{ key: 'zoomReset', label: t('action.zoomReset'), icon: <Maximize size={16} />, shortcut: shortcutText('0'), onSelect: () => zoom(1) }],
        [
          { key: 'shapes', label: t('draw.view.showShapes'), icon: <PanelLeft size={16} />, checked: uiVisible, onSelect: () => useUIStore.getState().toggleLeftPanel() },
          { key: 'properties', label: t('draw.view.showProperties'), icon: <SlidersHorizontal size={16} />, checked: uiVisibleRight, onSelect: () => useUIStore.getState().toggleRightPanel() },
          { key: 'ai', label: t('draw.view.showAi'), icon: <Sparkles size={16} />, checked: aiPanelVisible, onSelect: () => useUIStore.getState().toggleAiPanel() },
        ],
      ],
    },
    {
      key: 'insert',
      label: t('draw.menu.insert'),
      items: [
        [
          { key: 'text', label: t('draw.insert.text'), icon: <Type size={16} />, shortcut: 'T', onSelect: () => { const s = useEditorStore.getState(); s.setTool(s.currentTool === 'text' ? 'select' : 'text') } },
          { key: 'linker', label: t('draw.insert.linker'), icon: <Spline size={16} />, shortcut: 'L', onSelect: () => { const s = useEditorStore.getState(); s.setTool(s.currentTool === 'linker' ? 'select' : 'linker') } },
          { key: 'image', label: t('draw.action.insertImage'), icon: <ImagePlus size={16} />, shortcut: 'I', onSelect: () => imageInputRef.current?.click() },
          {
            key: 'freehand', label: t('draw.action.freehand'), icon: <Pencil size={16} />, shortcut: 'P',
            onSelect: () => {
              const s = useEditorStore.getState()
              s.setTool(s.currentTool === 'freehand' ? 'select' : 'freehand')
            },
          },
        ],
      ],
    },
    {
      key: 'arrange',
      label: t('draw.menu.arrange'),
      items: [
        [
          {
            key: 'front',
            label: t('draw.arrange.front'),
            shortcut: layerShortcutText(']'),
            disabled: !canArrange,
            icon: <BringToFront size={16} />,
            onSelect: () => handleLayer('front'),
          },
          {
            key: 'back',
            label: t('draw.arrange.back'),
            shortcut: layerShortcutText('['),
            disabled: !canArrange,
            icon: <SendToBack size={16} />,
            onSelect: () => handleLayer('back'),
          },
          { key: 'forward', label: t('draw.arrange.forward'), icon: <ArrowUpToLine size={16} />, shortcut: layerShortcutText(']', true), disabled: !canArrange, onSelect: () => handleLayer('forward') },
          { key: 'backward', label: t('draw.arrange.backward'), icon: <ArrowDownToLine size={16} />, shortcut: layerShortcutText('[', true), disabled: !canArrange, onSelect: () => handleLayer('backward') },
        ],
        [
          {
            key: 'align',
            label: t('draw.arrange.align'),
            icon: <AlignCenter size={16} />,
            children: [
              [
                { key: 'alignLeft', label: t('draw.align.left'), icon: <AlignStartHorizontal size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().alignShapes([...selectedIds], 'left') },
                { key: 'alignCenter', label: t('draw.align.centerH'), icon: <AlignCenterHorizontal size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().alignShapes([...selectedIds], 'center') },
                { key: 'alignRight', label: t('draw.align.right'), icon: <AlignEndHorizontal size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().alignShapes([...selectedIds], 'right') },
              ],
              [
                { key: 'alignTop', label: t('draw.align.top'), icon: <AlignStartVertical size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().alignShapes([...selectedIds], 'top') },
                { key: 'alignMiddle', label: t('draw.align.middle'), icon: <AlignCenterVertical size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().alignShapes([...selectedIds], 'middle') },
                { key: 'alignBottom', label: t('draw.align.bottom'), icon: <AlignEndVertical size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().alignShapes([...selectedIds], 'bottom') },
              ],
            ],
          },
          {
            key: 'distribute',
            label: t('draw.arrange.distribute'),
            icon: <AlignHorizontalSpaceAround size={16} />,
            children: [
              [
                { key: 'distH', label: t('draw.distribute.horizontal'), icon: <AlignHorizontalSpaceBetween size={16} />, disabled: arrangeEligible < 3, onSelect: () => useEditorStore.getState().distributeShapes([...selectedIds], 'horizontal') },
                { key: 'distV', label: t('draw.distribute.vertical'), icon: <AlignVerticalSpaceBetween size={16} />, disabled: arrangeEligible < 3, onSelect: () => useEditorStore.getState().distributeShapes([...selectedIds], 'vertical') },
              ],
            ],
          },
          {
            key: 'autoLayout',
            label: t('draw.action.autoLayout'),
            icon: <Network size={16} />,
            children: [[
              { key: 'layoutLayer', label: t('draw.layout.layer'), icon: <Network size={16} />, onSelect: () => applyAutoLayout('layer') },
              { key: 'layoutGrid', label: t('draw.layout.grid'), icon: <LayoutGrid size={16} />, onSelect: () => applyAutoLayout('grid') },
              { key: 'layoutCircle', label: t('draw.layout.circle'), icon: <Circle size={16} />, onSelect: () => applyAutoLayout('circle') },
            ]],
          },
          {
            key: 'matchSize',
            label: t('draw.arrange.matchSize'),
            icon: <Scaling size={16} />,
            children: [
              [
                { key: 'matchW', label: t('draw.matchSize.width'), icon: <ArrowLeftRight size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().matchSize([...selectedIds], { w: true }) },
                { key: 'matchH', label: t('draw.matchSize.height'), icon: <ArrowUpDown size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().matchSize([...selectedIds], { h: true }) },
                { key: 'matchBoth', label: t('draw.matchSize.both'), icon: <Expand size={16} />, disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().matchSize([...selectedIds], { w: true, h: true }) },
              ],
            ],
          },
        ],
        [
          { key: 'lock', label: t('draw.arrange.lock'), icon: <Lock size={16} />, shortcut: shortcutText('L'), disabled: !canArrange, onSelect: handleLock },
          { key: 'unlock', label: t('draw.arrange.unlock'), icon: <Unlock size={16} />, shortcut: shortcutText('L', true), disabled: !canArrange, onSelect: handleUnlock },
          { key: 'replaceShape', label: t('draw.action.replaceShape'), icon: <Shapes size={16} />, disabled: firstSelected == null, onSelect: () => setReplaceShapeOpen(true) },
        ],
        [
          { key: 'group', label: t('draw.arrange.group'), icon: <Group size={16} />, shortcut: shortcutText('G'), disabled: arrangeEligible < 2, onSelect: () => useEditorStore.getState().groupSelected() },
          { key: 'ungroup', label: t('draw.arrange.ungroup'), icon: <Ungroup size={16} />, shortcut: shortcutText('G', true), disabled: !canArrange, onSelect: () => useEditorStore.getState().ungroupSelected() },
        ],
      ],
    },
    {
      key: 'help',
      label: t('draw.menu.help'),
      items: [[{ key: 'shortcuts', label: t('action.shortcuts'), icon: <Keyboard size={16} />, onSelect: () => setHotkeyOpen(true) }]],
    },
  ]

  const actions = (
    <>
      {/* AI 助手入口（五端统一：顶栏 actions 区最左，图标+文字胶囊） */}
      <button
        type="button"
        onClick={() => useUIStore.getState().toggleAiPanel()}
        title={t('draw.panel.ai')}
        aria-label={t('draw.panel.ai')}
        aria-pressed={aiPanelVisible}
        data-testid="ai-toggle"
        className={`flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs transition-colors ${
          aiPanelVisible
            ? 'bg-[#e6f2ff] text-[#007bff]'
            : 'text-[#4c5158] hover:bg-black/[0.06] hover:text-[#1f2329]'
        }`}
      >
        <Sparkles size={13} />
        {t('draw.panel.ai')}
      </button>
      {getDrawShareHandler() !== null && (
        <>
          <button
            type="button"
            onClick={openShare}
            title={t('draw.share.title')}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[#666] transition-colors hover:bg-[#ececec] hover:text-[#333]"
          >
            <Share2 size={13} />
            {t('shell.share')}
          </button>
          <button
            type="button"
            onClick={() => window.open('/contact', '_blank')}
            title={t('shell.feedback')}
            className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-[#666] transition-colors hover:bg-[#ececec] hover:text-[#333]"
          >
            <MessageCircle size={13} />
            {t('shell.feedback')}
          </button>
        </>
      )}
    </>
  )

  return (
    <div className="flex flex-col border-b border-[#e0e0e0] bg-[#f8f8f8] select-none">
      <OfficeHeader
        brand={branding === false ? false : (branding ?? { logo: logoUrl, name: t('draw.brand') })}
        backHref={getEditorBackHref()}
        menus={menus}
        actions={actions}
      />

      {/* 工具栏 */}
      <div className="flex items-center h-9 px-4 gap-0.5">
        {/* 历史组 */}
        <div className="flex items-center gap-0.5">
          <IconButton
            icon={<Undo2 size={16} />}
            title={`${t('action.undo')} (${shortcutText('Z')})`}
            onClick={handleUndo}
            disabled={!canUndo()}
          />
          <IconButton
            icon={<Redo2 size={16} />}
            title={`${t('action.redo')} (${shortcutText('Z', true)} / ${shortcutText('Y')})`}
            onClick={handleRedo}
            disabled={!canRedo()}
          />
        </div>

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 格式刷 */}
        <IconButton
          icon={<FormatBrush size={16} />}
          title={t('draw.edit.formatBrush')}
          active={!!brushData}
          onClick={handleBrush}
          // 激活后必须始终可点关闭：应用样式时选区可能已被清空
          disabled={!brushData && (selectedIds.size === 0 || firstSelected == null)}
        />

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 文字样式 */}
        <div className="flex items-center gap-0.5">
          <IconButton
            icon={<Bold size={16} />}
            title={`${t('draw.toolbar.bold')} (${shortcutText('B')})`}
            active={!!firstSelected?.fontStyle?.bold}
            onClick={() => handleFontToggle('bold')}
            disabled={selectedIds.size === 0}
          />
          <IconButton
            icon={<Italic size={16} />}
            title={`${t('draw.toolbar.italic')} (${shortcutText('I')})`}
            active={!!firstSelected?.fontStyle?.italic}
            onClick={() => handleFontToggle('italic')}
            disabled={selectedIds.size === 0}
          />
          <IconButton
            icon={<Underline size={16} />}
            title={`${t('draw.toolbar.underline')} (${shortcutText('U')})`}
            active={!!firstSelected?.fontStyle?.underline}
            onClick={() => handleFontToggle('underline')}
            disabled={selectedIds.size === 0}
          />
        </div>

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 线条样式 */}
        <LineStyleDropdown
          currentStyle={currentLineStyle}
          items={[
            { value: 'solid', onClick: () => handleLineType('solid') },
            { value: 'dashed', onClick: () => handleLineType('dashed') },
            { value: 'dot', onClick: () => handleLineType('dot') },
            { value: 'dotdash', onClick: () => handleLineType('dotdash') },
          ]}
        />

        <div className="flex items-center gap-0.5">
          <Tooltip text={t('draw.toolbar.linkerType')} disabled={linkerToolbarDisabled}>
            <LineTypeDropdown
              currentType={currentLinkerType}
              disabled={linkerToolbarDisabled}
              items={[
                { value: 'broken', onClick: () => handleLinkerType('broken') },
                { value: 'curve', onClick: () => handleLinkerType('curve') },
                { value: 'line', onClick: () => handleLinkerType('line') },
              ]}
            />
          </Tooltip>
          <Tooltip text={t('draw.toolbar.startPoint')} disabled={linkerToolbarDisabled}>
            <ArrowStyleDropdown
              currentStyle={currentBeginArrow}
              direction="backward"
              disabled={linkerToolbarDisabled}
              items={ARROW_STYLE_ITEMS}
            />
          </Tooltip>
          <Tooltip text={t('draw.toolbar.endPoint')} disabled={linkerToolbarDisabled}>
            <ArrowStyleDropdown
              currentStyle={currentEndArrow}
              disabled={linkerToolbarDisabled}
              items={END_ARROW_STYLE_ITEMS}
            />
          </Tooltip>
        </div>

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 填充颜色 */}
        <FillColorButton
          value={currentFillColor}
          onSelect={handleFillChange}
          disabled={selectedIds.size === 0 || firstSelected == null}
        />

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 文本/线条颜色 */}
        <div className="flex items-center gap-1">
          <TextColorButton
            value={currentTextColor}
            onSelect={handleTextColor}
            disabled={selectedIds.size === 0}
          />
          <LineColorButton
            value={currentLineColor}
            onSelect={handleLineColor}
            disabled={selectedIds.size === 0}
          />
        </div>

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 层级下拉（分体式按钮） */}
        <LayerDropdown
          disabled={selectedIds.size === 0}
          items={[
            {
              label: t('draw.arrange.front'),
              shortcut: layerShortcutText(']'),
              onClick: () => handleLayer('front'),
              disabled: selectedIds.size === 0,
              icon: <BringToFront size={16} />,
            },
            {
              label: t('draw.arrange.back'),
              shortcut: layerShortcutText('['),
              onClick: () => handleLayer('back'),
              disabled: selectedIds.size === 0,
              icon: <SendToBack size={16} />,
            },
            {
              label: t('draw.arrange.forward'),
              shortcut: layerShortcutText(']', true),
              onClick: () => handleLayer('forward'),
              disabled: selectedIds.size === 0,
              icon: <ArrowUpToLine size={16} />,
            },
            {
              label: t('draw.arrange.backward'),
              shortcut: layerShortcutText('[', true),
              onClick: () => handleLayer('backward'),
              disabled: selectedIds.size === 0,
              icon: <ArrowDownToLine size={16} />,
            },
          ]}
        />

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 锁定 */}
        <IconButton
          icon={<Lock size={16} />}
          title={t('draw.arrange.lock')}
          onClick={handleLock}
          disabled={selectedIds.size === 0 || allLocked}
        />
        {/* 解锁 */}
        <IconButton
          icon={<Unlock size={16} />}
          title={t('draw.arrange.unlock')}
          onClick={handleUnlock}
          disabled={selectedIds.size === 0 || allUnlocked}
        />

        <div className="w-px h-5 bg-[#ddd] mx-1" />

        {/* 连线工具（切换式：再点一次回选择工具，等价快捷键 L） */}
        <IconButton
          icon={<Link2 size={16} />}
          title={t('draw.toolbar.linkerTool')}
          active={currentTool === 'linker'}
          onClick={() =>
            useEditorStore
              .getState()
              .setTool(currentTool === 'linker' ? 'select' : 'linker')
          }
        />
      </div>

      {/* 重命名浮层 */}
      {renameOpen && (
        <PromptDialog
          title={t('draw.dialog.renameFile')}
          defaultValue={displayDocTitle(page.title, t)}
          onSubmit={(v) => {
            useEditorStore.getState().updatePage({ title: v })
            setRenameOpen(false)
          }}
          onCancel={() => setRenameOpen(false)}
        />
      )}
      {/* 图片文件选择（插入/拖拽/粘贴共用同一落库入口） */}
      <input ref={imageInputRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void insertImageFile(f); e.target.value = '' }} />
      {/* 离屏导出（监听 doculuma:draw:export） */}
      <ExportImage />
      {hotkeyOpen && <HotkeyDialog onClose={() => setHotkeyOpen(false)} />}
      {templatePickerOpen && <TemplatePickerDialog onClose={() => setTemplatePickerOpen(false)} />}
      <ShareDialog open={shareOpen} doc={shareDoc} onClose={closeShare} />
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
      {exportOpen && <ExportDialog onClose={() => setExportOpen(false)} />}
      {historyOpen && <VersionHistoryDialog onClose={() => setHistoryOpen(false)} />}
      {findOpen && <FindReplaceDialog onClose={() => setFindOpen(false)} />}
      {replaceShapeOpen && <ReplaceShapeDialog onClose={() => setReplaceShapeOpen(false)} />}
    </div>
  )
}
