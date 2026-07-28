/**
 * useGuidance — 引导状态管理 hook
 *
 * 使用 localStorage 持久化引导进度，不保存任何学习内容。
 * 版本不匹配时保留已完成里程碑，重新显示必要的新引导。
 * 跨实例通过自定义事件同步状态，确保 HelpMenu 与页面间的行为一致。
 */
import { useState, useCallback, useEffect, useRef } from 'react'
import { GUIDANCE_VERSION } from '../config/guidance.js'

const STORAGE_KEY = 'studytrace-guidance-v1'
const SYNC_EVENT = 'studytrace:guidance-sync'

// ─── Default State ────────────────────────────────────────────

function defaultState() {
  return {
    version: GUIDANCE_VERSION,
    welcomeDismissed: false,
    completedMilestones: [],
    dismissedPageGuides: [],
    lastPrimaryAction: null,
  }
}

// ─── Persistence ──────────────────────────────────────────────

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* localStorage may be full or unavailable */
  }
}

function mergeState(saved) {
  if (!saved) return defaultState()
  // Version mismatch: keep milestones but show new page guides
  if (saved.version !== GUIDANCE_VERSION) {
    return {
      ...defaultState(),
      completedMilestones: saved.completedMilestones || [],
      welcomeDismissed: saved.welcomeDismissed,
    }
  }
  return {
    ...defaultState(),
    ...saved,
  }
}

// ─── Hook ─────────────────────────────────────────────────────

export default function useGuidance() {
  const [state, setState] = useState(() => mergeState(loadState()))
  const syncRef = useRef(false)

  // Persist on every change
  useEffect(() => {
    saveState(state)
    // Broadcast change to other instances (skip broadcast when receiving a sync event)
    if (!syncRef.current) {
      try {
        window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: state }))
      } catch { /* ignore */ }
    }
  }, [state])

  // Listen for state changes from other hook instances
  useEffect(() => {
    const handleSync = (e) => {
      if (!e.detail) return
      syncRef.current = true
      setState(e.detail)
      syncRef.current = false
    }
    window.addEventListener(SYNC_EVENT, handleSync)
    return () => window.removeEventListener(SYNC_EVENT, handleSync)
  }, [])

  /** 标记里程碑为已完成 */
  const completeMilestone = useCallback((id) => {
    setState((prev) => {
      if (prev.completedMilestones.includes(id)) return prev
      return {
        ...prev,
        completedMilestones: [...prev.completedMilestones, id],
        lastPrimaryAction: id,
      }
    })
  }, [])

  /** 检查里程碑是否已完成 */
  const isMilestoneComplete = useCallback(
    (id) => state.completedMilestones.includes(id),
    [state.completedMilestones]
  )

  /** 关闭欢迎引导 */
  const dismissWelcome = useCallback(() => {
    setState((prev) => ({ ...prev, welcomeDismissed: true }))
  }, [])

  /** 关闭指定页面的引导提示 */
  const dismissPageGuide = useCallback((page) => {
    setState((prev) => {
      if (prev.dismissedPageGuides.includes(page)) return prev
      return {
        ...prev,
        dismissedPageGuides: [...prev.dismissedPageGuides, page],
      }
    })
  }, [])

  /** 检查指定页面是否应显示引导 */
  const shouldShowPageGuide = useCallback(
    (page) => !state.dismissedPageGuides.includes(page),
    [state.dismissedPageGuides]
  )

  /** 重新显示当前页面指引 —— 从 dismissedPageGuides 中移除 */
  const reopenPageGuide = useCallback((page) => {
    setState((prev) => {
      if (!prev.dismissedPageGuides.includes(page)) return prev
      return {
        ...prev,
        dismissedPageGuides: prev.dismissedPageGuides.filter(p => p !== page),
      }
    })
  }, [])

  /** 重置所有引导状态 */
  const resetGuidance = useCallback(() => {
    setState(defaultState())
  }, [])

  return {
    welcomeDismissed: state.welcomeDismissed,
    completedMilestones: state.completedMilestones,
    dismissedPageGuides: state.dismissedPageGuides,
    lastPrimaryAction: state.lastPrimaryAction,
    completeMilestone,
    isMilestoneComplete,
    dismissWelcome,
    dismissPageGuide,
    shouldShowPageGuide,
    reopenPageGuide,
    resetGuidance,
  }
}
