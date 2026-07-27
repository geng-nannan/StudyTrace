/**
 * Apple 风格按压反馈 —— 用 data-pressing 属性驱动，100% 不受 React 重新渲染影响
 *
 * 原理：
 *   pointerdown → el.setAttribute('data-pressing', 'true')
 *   pointerup / pointerleave / pointercancel → el.removeAttribute('data-pressing')
 *   CSS 用 [data-pressing="true"].apple-spring { ... !important }
 *
 * React 只会管理和 VDOM 中声明的属性。
 * data-pressing 不在 VDOM 中，所以 React 永远不会碰它 → 完美。
 *
 * 三档强度（由 className 或 data-apple-effect 属性决定）：
 *   spring → scale(0.88) + 0.4s 弹簧（主按钮）
 *   press  → scale(0.92)              （次级按钮）[默认]
 *   touch  → 仅 opacity:0.72          （卡片、导航）
 */

const TYPES = ['spring', 'press', 'touch']

function getEffectType(el) {
  // 1. 显式 data-apple-effect 属性
  const attr = el.getAttribute('data-apple-effect')
  if (attr && TYPES.includes(attr)) return attr

  // 2. 由 className 推断
  if (el.classList.contains('apple-spring')) return 'spring'
  if (el.classList.contains('apple-press'))  return 'press'
  if (el.classList.contains('apple-touch'))  return 'touch'

  // 3. 回退：<button> 和 role=button 默认用 press
  if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') return 'press'

  return null
}

/**
 * pointerdown 事件处理 —— 事件代理，捕获阶段执行
 */
function handlePointerDown(e) {
  // 只响应主按钮（左键 / 触摸）
  if (e.button && e.button !== 0) return
  // disabled 元素不触发
  if (e.target.disabled) return

  // 向上查找最近的带效果元素
  let el = e.target
  while (el && el !== document.body) {
    const type = getEffectType(el)
    if (type) {
      el.setAttribute('data-pressing', type)
      console.log('[AppleEffect] pressing:', el, 'type:', type)

      // 给该元素单独挂 pointerup / pointerleave / pointercancel
      const cleanup = () => {
        if (el.hasAttribute('data-pressing')) {
          console.log('[AppleEffect] release:', el)
          el.removeAttribute('data-pressing')
        }
      }
      el.addEventListener('pointerup',     cleanup, { once: true, passive: true })
      el.addEventListener('pointerleave',  cleanup, { once: true, passive: true })
      el.addEventListener('pointercancel',  cleanup, { once: true, passive: true })
      return
    }
    el = el.parentElement
  }
}

/**
 * document 级别 pointerup —— 兜底清理
 * （防止 pointerleave 也没触发的极端情况）
 */
function handlePointerUpGlobal() {
  document.querySelectorAll('[data-pressing]').forEach(el => {
    el.removeAttribute('data-pressing')
  })
}

export function initAppleEffect() {
  // capture: true → 捕获阶段就拦截，确保早于 React 合成事件
  document.addEventListener('pointerdown',   handlePointerDown,   { passive: true, capture: true })
  document.addEventListener('pointerup',     handlePointerUpGlobal, { passive: true, capture: true })
  document.addEventListener('pointercancel', handlePointerUpGlobal, { passive: true, capture: true })

  // 每 2 秒兜底扫描 —— 释放所有卡住的 pressing 状态
  setInterval(() => {
    document.querySelectorAll('[data-pressing]').forEach(el => {
      // 如果元素当前不在 :active 状态，就释放
      // （修复极少数 pointerup 被吞的情况）
      try {
        if (!el.matches(':active')) {
          el.removeAttribute('data-pressing')
        }
      } catch {
        el.removeAttribute('data-pressing')
      }
    })
  }, 2000)
}
