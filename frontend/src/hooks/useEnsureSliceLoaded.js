/**
 * useEnsureSliceLoaded — 按需加载 slice 数据
 *
 * 组件挂载后按顺序触发所需的 Store loader。
 * 每个 loader 的并发去重与状态管理由 useStore 组合层负责。
 */
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'

/**
 * @param {readonly string[]} loaderNames
 */
export default function useEnsureSliceLoaded(loaderNames) {
  const [attempt, setAttempt] = useState(0)
  const [loadState, setLoadState] = useState(() => loaderNames.length ? { status: 'loading', error: null } : { status: 'ready', error: null })

  useEffect(() => {
    let active = true

    const loadSequentially = async () => {
      setLoadState({ status: 'loading', error: null })
      for (const loaderName of loaderNames) {
        if (!active) return
        if (loaderName === 'loadDashboardSummaryFromDB') {
          useStore.setState({ dashboardLoadStatus: 'idle' })
        }
        const loader = useStore.getState()[loaderName]
        if (typeof loader === 'function') {
          const result = await loader()
          if (result?.success === false) {
            setLoadState({ status: 'error', error: result.error || `${loaderName} 加载失败` })
            return
          }
        }
      }
      if (active) setLoadState({ status: 'ready', error: null })
    }

    loadSequentially().catch(error => {
      if (active) setLoadState({ status: 'error', error: error?.message || '页面数据加载失败' })
    })
    return () => {
      active = false
    }
  }, [loaderNames, attempt])

  return {
    ...loadState,
    retry: () => setAttempt(value => value + 1),
  }
}
