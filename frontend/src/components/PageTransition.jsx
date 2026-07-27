import { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * 页面切换动画包装器
 * 用法：用 <PageTransition> 包裹页面内容
 */
export default function PageTransition({ children, className = '' }) {
  const location = useLocation()
  const [displayedChildren, setDisplayedChildren] = useState(children)
  const [exiting, setExiting] = useState(false)
  const prevPathRef = useRef(location.pathname)

  useEffect(() => {
    if (location.pathname !== prevPathRef.current) {
      // 开始退出动画
      setExiting(true)
      const timer = setTimeout(() => {
        setDisplayedChildren(children)
        setExiting(false)
        prevPathRef.current = location.pathname
      }, 200) // 退出动画时长
      return () => clearTimeout(timer)
    } else {
      setDisplayedChildren(children)
    }
  }, [location.pathname, children])

  return (
    <div
      className={`page-enter ${exiting ? 'page-exit' : ''} ${className}`}
      style={{ animationFillMode: 'forwards' }}
    >
      {displayedChildren}
    </div>
  )
}
