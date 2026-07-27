import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'

export default function ThemeProvider({ children }) {
  const theme = useStore(s => s.theme)
  const themeFollowSystem = useStore(s => s.themeFollowSystem)
  const fontSize = useStore(s => s.fontSize)

  // 应用深色/浅色主题
  useEffect(() => {
    const root = document.documentElement

    const applyTheme = (isDark) => {
      if (isDark) {
        root.classList.add('dark')
      } else {
        root.classList.remove('dark')
      }
    }

    if (themeFollowSystem) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      applyTheme(mq.matches)
      const handler = (e) => applyTheme(e.matches)
      mq.addEventListener('change', handler)
      return () => mq.removeEventListener('change', handler)
    } else {
      applyTheme(theme === 'dark')
    }
  }, [theme, themeFollowSystem])

  // 应用字体大小
  useEffect(() => {
    const root = document.documentElement
    // 移除旧的字体 class
    root.classList.remove('font-size-sm', 'font-size-md', 'font-size-lg')
    // 添加新的
    root.classList.add(`font-size-${fontSize}`)
  }, [fontSize])

  return children
}
