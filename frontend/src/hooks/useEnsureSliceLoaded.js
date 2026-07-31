/**
 * useEnsureSliceLoaded — 按需加载 slice 数据
 *
 * 组件挂载后按顺序触发所需的 Store loader。
 * 每个 loader 的并发去重与状态管理由 useStore 组合层负责。
 */
import { useEffect } from 'react'
import { useStore } from '../store/useStore.js'

/**
 * @param {readonly string[]} loaderNames
 */
export default function useEnsureSliceLoaded(loaderNames) {
  useEffect(() => {
    let active = true

    const loadSequentially = async () => {
      for (const loaderName of loaderNames) {
        if (!active) return
        const loader = useStore.getState()[loaderName]
        if (typeof loader === 'function') {
          await loader()
        }
      }
    }

    loadSequentially()
    return () => {
      active = false
    }
  }, [loaderNames])
}
