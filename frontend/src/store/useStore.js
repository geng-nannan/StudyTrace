import { create } from 'zustand'
import { createNotesSlice } from './slices/notesSlice'
import { createFlashcardSlice } from './slices/flashcardSlice'
import { createWrongAnswerSlice } from './slices/wrongAnswerSlice'
import { createKnowledgeSlice } from './slices/knowledgeSlice'
import { createAiSlice } from './slices/aiSlice'
import { createAnalyticsSlice } from './slices/analyticsSlice'
import { createLearningSlice } from './slices/learningSlice'
import { createGamificationSlice } from './slices/gamificationSlice'
import { createAppSlice } from './slices/appSlice'
import { createExamPaperSlice } from './slices/examPaperSlice'
import { createPathSlice } from './slices/pathSlice'
import { createBktSlice } from './slices/bktSlice'
import { createAuthSlice } from './slices/authSlice'
import { createPlannerSlice } from './slices/plannerSlice'

const TRACKED_LOADERS = [
  ['loadNotesFromDB', 'notesLoadStatus'],
  ['loadFlashcardsFromDB', 'flashcardsLoadStatus'],
  ['loadWrongAnswersFromDB', 'wrongAnswersLoadStatus'],
  ['loadGraphFromDB', 'graphLoadStatus'],
  ['loadAnalyticsFromDB', 'analyticsLoadStatus'],
  ['loadExamPapersFromDB', 'examPapersLoadStatus'],
  ['loadLearningFromDB', 'learningLoadStatus'],
  ['loadGamificationFromDB', 'gamificationLoadStatus'],
  ['loadPlannerFromDB', 'plannerLoadStatus'],
  ['loadPathFromDB', 'pathLoadStatus'],
  ['loadBKTFromDB', 'bktLoadStatus'],
  ['loadDashboardSummaryFromDB', 'dashboardLoadStatus'],
]

export function createTrackedLoaders({ store, set, get }) {
  const inFlightLoads = new Map()
  const trackedLoaders = {}

  for (const [loaderName, statusKey] of TRACKED_LOADERS) {
    const originalLoader = store[loaderName]
    if (typeof originalLoader !== 'function') continue

    trackedLoaders[loaderName] = (...args) => {
      const status = get()[statusKey]
      if (status === 'loaded') return Promise.resolve({ success: true, source: 'cache' })
      if (inFlightLoads.has(loaderName)) return inFlightLoads.get(loaderName)

      set({ [statusKey]: 'loading' })
      const loadPromise = (async () => {
        try {
          // 迁移必须先完成
          const migration = await get().loadAllDataFromDB?.()
          if (migration && migration.success !== true) {
            set({ [statusKey]: 'error' })
            return { success: false, error: '数据迁移失败' }
          }
          const result = await originalLoader(...args)
          // 严格检查：只有 success:true 才能标记 loaded
          const isValid = result && typeof result === 'object' && result.success === true
          if (!isValid) {
            set({ [statusKey]: 'error' })
            const errMsg = !result ? 'loader 返回空结果'
              : result.success === false ? (result.error || 'loader 返回失败')
              : 'loader 返回不合规结果'
            return { success: false, error: errMsg }
          }
          const ALLOWED_SOURCES = new Set(['indexedDB', 'fallback', 'cache'])
          const source = ALLOWED_SOURCES.has(result.source) ? result.source : 'indexedDB'
          const fallback = loaderName === 'loadGraphFromDB' && source === 'fallback'
          set({
            [statusKey]: fallback ? 'fallback' : 'loaded',
            ...(loaderName === 'loadGraphFromDB' ? {
              graphLoadSource: source,
              graphLoadWarning: fallback ? (result.warning || '当前使用本地缓存，IndexedDB 数据可能更新。') : null,
            } : {}),
          })
          return { success: true, source }
        } catch (error) {
          console.warn(`[Store] ${loaderName} 失败:`, error)
          set({ [statusKey]: 'error' })
          return { success: false, error: error instanceof Error ? error.message : String(error) }
        } finally {
          inFlightLoads.delete(loaderName)
        }
      })()

      inFlightLoads.set(loaderName, loadPromise)
      return loadPromise
    }
  }

  return trackedLoaders
}

/** StudyTrace 全局 Store — 14 Slice 组合入口 */
const useStore = create((...a) => {
  const [set, get] = a
  const store = {
    ...createNotesSlice(...a),
    ...createFlashcardSlice(...a),
    ...createWrongAnswerSlice(...a),
    ...createKnowledgeSlice(...a),
    ...createAiSlice(...a),
    ...createAnalyticsSlice(...a),
    ...createLearningSlice(...a),
    ...createGamificationSlice(...a),
    ...createAppSlice(...a),
    ...createExamPaperSlice(...a),
    ...createPathSlice(...a),
    ...createBktSlice(...a),
    ...createAuthSlice(...a),
    ...createPlannerSlice(...a),
  }

  const trackedLoaders = createTrackedLoaders({ store, set, get })

  return {
    ...store,
    ...trackedLoaders,
  }
})

export default useStore
export { useStore }
