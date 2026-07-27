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
import { createFlowSlice } from './slices/flowSlice'
import { createBktSlice } from './slices/bktSlice'
import { createAuthSlice } from './slices/authSlice'
import { createPlannerSlice } from './slices/plannerSlice'

/** StudyTrace 全局 Store — 15 Slice 组合入口 */
const useStore = create((...a) => ({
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
  ...createFlowSlice(...a),
  ...createBktSlice(...a),
  ...createAuthSlice(...a),
  ...createPlannerSlice(...a),
}))

export default useStore
export { useStore }
