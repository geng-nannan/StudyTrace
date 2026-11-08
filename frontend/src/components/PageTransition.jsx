import { useState, useEffect, useRef, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function subscribeReducedMotion(callback) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const mql = window.matchMedia(REDUCED_MOTION_QUERY)
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', callback)
    return () => mql.removeEventListener('change', callback)
  }
  mql.addListener(callback)
  return () => mql.removeListener(callback)
}

function getReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(REDUCED_MOTION_QUERY).matches
}

/**
 * 是否要求减少动效（ST-P1-05）。
 * 用 useSyncExternalStore 订阅系统设置变化，用户中途改设置也能立刻生效。
 */
export function useReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false)
}

/**
 * 页面切换动画包装器
 * 用法：用 <PageTransition> 包裹页面内容
 *
 * 减少动效偏好开启时直接渲染新页面，不做退出/进入过渡（也省掉 200ms 的定时器等待）。
 */
export default function PageTransition({ children, className = '' }) {
  const location = useLocation()
  const reducedMotion = useReducedMotion()
  const [displayedChildren, setDisplayedChildren] = useState(children)
  const [exiting, setExiting] = useState(false)
  const prevPathRef = useRef(location.pathname)

  useEffect(() => {
    if (reducedMotion) {
      // 无动画：同步切到新内容
      setExiting(false)
      setDisplayedChildren(children)
      prevPathRef.current = location.pathname
      return undefined
    }
    if (location.pathname !== prevPathRef.current) {
      // 开始退出动画
      setExiting(true)
      const timer = setTimeout(() => {
        setDisplayedChildren(children)
        setExiting(false)
        prevPathRef.current = location.pathname
      }, 200) // 退出动画时长
      return () => clearTimeout(timer)
    }
    setDisplayedChildren(children)
    return undefined
  }, [location.pathname, children, reducedMotion])

  return (
    <div
      className={`${reducedMotion ? '' : 'page-enter'} ${exiting && !reducedMotion ? 'page-exit' : ''} ${className}`}
      style={reducedMotion ? undefined : { animationFillMode: 'forwards' }}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
    >
      {displayedChildren}
    </div>
  )
}
