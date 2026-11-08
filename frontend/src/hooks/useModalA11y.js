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

function getFocusable(container) {
  if (!container) return []
  // 注意：不能用 offsetParent 判断可见性——jsdom 里恒为 null，真实环境里
  // fixed/absolute 定位的元素 offsetParent 也可能是 null。
  return Array.from(container.querySelectorAll(FOCUSABLE))
    .filter(el => el.getAttribute('aria-hidden') !== 'true')
    .filter(el => !el.hasAttribute('disabled'))
}

/**
 * @param {Object}   options
 * @param {boolean}  options.open      - 弹窗是否打开
 * @param {Function} [options.onClose] - Esc 时调用
 * @param {Object}   [options.initialFocusRef] - 打开后优先聚焦的元素
 * @returns {{ containerRef: import('react').MutableRefObject<any>,
 *             onOverlayKeyDown: (event: any) => void }}
 */
export function useModalA11y({ open, onClose, initialFocusRef } = {}) {
  const containerRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const initialRef = useRef(initialFocusRef)
  initialRef.current = initialFocusRef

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

    return () => {
      document.body.style.overflow = previousOverflow
      // 关闭后焦点回到触发点（若触发元素还在文档里）
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus()
      }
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
