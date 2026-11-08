/**
 * ST-P1-05：可访问的模态框 hook。
 *
 * 提供三件 ConfirmedDialog 已经在做、但其它弹窗都缺的事：
 *  1. 打开时把焦点移入弹窗，并禁止背景滚动。
 *  2. Tab / Shift+Tab 在弹窗内循环（焦点圈定）。
 *  3. Esc 关闭；关闭后把焦点还给触发元素。
 *
 * 只接管键盘与焦点，不渲染 DOM —— 弹窗可以继续用现有 class 与结构，
 * 只需把 `role` / `aria-modal` / `aria-labelledby` 加上并把 overlay 的 props 展开。
 */
import { useEffect, useRef } from 'react'

/** 可获得焦点的元素选择器 */
const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/**
 * 元素是否真的参与 Tab 序列。
 *
 * ST-REL-07 真实浏览器验收抓到的缺陷：面板里有一个 `<input type="file">`
 * 用 display:none 隐藏（只靠按钮.click() 触发选文件）。它被算成了「最后一个
 * 可聚焦元素」，于是 Tab 从「搜索全部内容」跳到它之后，焦点圈定的边界判定失效，
 * 再按一次 Tab 就跑到面板背后的底部导航上——焦点逃逸。
 *
 * 不能用 offsetParent 判断：jsdom 里恒为 null，且 fixed 定位元素的 offsetParent
 * 也可能是 null。这里直接用 computedStyle 的 display/visibility 判定，
 * 两条环境都成立。
 */
function isTabReachable(el) {
  if (!el || !el.isConnected) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  if (el.hasAttribute('disabled')) return false
  if (el.closest('[inert]')) return false
  // type=hidden 与本就不参与 Tab 的 file 控件：file 只有在 visible 时才算
  const style = typeof window !== 'undefined' && window.getComputedStyle
    ? window.getComputedStyle(el)
    : null
  if (style) {
    if (style.display === 'none') return false
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return false
    if (style.opacity === '0') return false
  }
  return true
}

function getFocusable(container) {
  if (!container) return []
  return Array.from(container.querySelectorAll(FOCUSABLE)).filter(isTabReachable)
}

/** 原生可聚焦元素（不含 tabindex=-1，也不含带 disabled 的表单控件） */
const NATIVELY_FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'iframe',
  'summary',
  '[contenteditable]',
].join(',')

/**
 * 判断一个曾经拥有焦点的元素现在还能不能接住焦点归还。
 *
 * 为什么需要它：hook 原先只校验 `instanceof HTMLElement && isConnected`，
 * 于是 document.body（以及 tabindex=-1、display:none、disabled、inert 的元素）
 * 都会通过校验——body.focus() 相当于把焦点丢掉，键盘用户下一次 Tab
 * 从文档开头重新开始，屏幕阅读器也不再停在任何有意义的位置。
 */
export function isRestorableFocusTarget(el) {
  if (!(el instanceof HTMLElement) || !el.isConnected) return false
  // 文档根不是可落脚的焦点位置
  if (el === document.body || el === document.documentElement) return false
  if (el.hasAttribute('disabled')) return false
  if (el.getAttribute('inert') !== null) return false
  // tabindex 显式给出时以它为准：-1 表示只能被脚本聚焦、不在 Tab 序列里
  const tabindexAttr = el.getAttribute('tabindex')
  if (tabindexAttr !== null) {
    const parsed = Number.parseInt(tabindexAttr, 10)
    if (!Number.isFinite(parsed) || parsed < 0) return false
    return true
  }
  return el.matches(NATIVELY_FOCUSABLE)
}

/**
 * @param {Object}   options
 * @param {boolean}  options.open      - 弹窗是否打开
 * @param {Function} [options.onClose] - Esc 时调用
 * @param {Object}   [options.initialFocusRef] - 打开后优先聚焦的元素
 * @param {Object}   [options.fallbackFocusRef] - 关闭时原触发元素不可用时回落的元素（例如触发按钮/首个可聚焦元素）
 * @returns {{ containerRef: import('react').MutableRefObject<any>,
 *             onOverlayKeyDown: (event: any) => void }}
 */
export function useModalA11y({ open, onClose, initialFocusRef, fallbackFocusRef } = {}) {
  const containerRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const initialRef = useRef(initialFocusRef)
  initialRef.current = initialFocusRef
  const fallbackRef = useRef(fallbackFocusRef)
  fallbackRef.current = fallbackFocusRef

  useEffect(() => {
    if (!open) return undefined

    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // 有显式初始焦点就聚焦它，否则聚焦弹窗内第一个可聚焦元素
    const preferred = initialRef.current?.current
    const focusables = getFocusable(containerRef.current)
    const target = preferred || focusables[0] || containerRef.current
    target?.focus?.()

    // 关闭时依次尝试：原触发元素 → 调用方指定的回落目标 → 文档里第一个可聚焦元素。
    // 任何一次成功就返回；全都不行时保持现状（绝不 body.focus()）。
    const restoreFocus = () => {
      const candidates = [
        previousFocus,
        fallbackRef.current?.current,
        ...getFocusable(document.body),
      ]
      for (const candidate of candidates) {
        if (!isRestorableFocusTarget(candidate)) continue
        candidate.focus()
        if (document.activeElement === candidate) return
      }
    }

    return () => {
      document.body.style.overflow = previousOverflow
      restoreFocus()
    }
  }, [open])

  const onOverlayKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCloseRef.current?.()
      return
    }
    if (event.key !== 'Tab') return

    const focusables = getFocusable(containerRef.current)
    if (focusables.length === 0) {
      event.preventDefault()
      containerRef.current?.focus?.()
      return
    }
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    const active = document.activeElement

    if (event.shiftKey && (active === first || !containerRef.current?.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return { containerRef, onOverlayKeyDown }
}

export default useModalA11y
