// 自动保存：文档变脏后防抖落盘，并按间隔滚动留存版本快照。
// 不直接改 store 的 isDirty（由 saveDocument 统一清除），仅监听变化。
import { useEditorStore } from '@/store/editorStore'
import { appendSnapshot, isDocumentPersistenceSuppressed } from './persistence'

const DEBOUNCE_MS = 1500
const SNAPSHOT_INTERVAL_MS = 60_000

let timer: ReturnType<typeof setTimeout> | null = null
let lastSnapshotAt = 0
let unsubscribe: (() => void) | null = null

/** 启动自动保存；返回释放函数（幂等） */
export function startAutoSave(): () => void {
  if (unsubscribe) return () => stopAutoSave()
  unsubscribe = useEditorStore.subscribe((state, prev) => {
    if (!state.isDirty || isDocumentPersistenceSuppressed()) return
    if (
      state.document === prev.document &&
      state.pages === prev.pages &&
      state.layers === prev.layers &&
      state.activePageId === prev.activePageId
    ) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      // 二次确认：防抖期间用户可能已手动保存
      if (!useEditorStore.getState().isDirty) return
      const ok = useEditorStore.getState().saveDocument()
      if (!ok) return
      const now = Date.now()
      if (now - lastSnapshotAt >= SNAPSHOT_INTERVAL_MS) {
        lastSnapshotAt = now
        appendSnapshot(useEditorStore.getState().document, 'auto')
      }
    }, DEBOUNCE_MS)
  })
  return () => stopAutoSave()
}

/** 停止自动保存并冲刷未落盘的改动 */
export function stopAutoSave(): void {
  if (timer) {
    clearTimeout(timer)
    timer = null
    if (useEditorStore.getState().isDirty) useEditorStore.getState().saveDocument()
  }
  unsubscribe?.()
  unsubscribe = null
}
