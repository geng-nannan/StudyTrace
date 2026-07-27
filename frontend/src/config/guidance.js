/**
 * guidance — 引导版本与里程碑定义
 *
 * 每次引导流程更新时递增 GUIDANCE_VERSION 可以让已有用户
 * 重新看到必要的引导，同时保留已完成的里程碑。
 */

export const GUIDANCE_VERSION = 1

/** 里程碑列表 — 用户首次完成关键动作时触发 */
export const MILESTONES = {
  FIRST_CAPTURE: 'first_capture',
  FIRST_NOTE: 'first_note',
  FIRST_KNOWLEDGE_LINK: 'first_knowledge_link',
  FIRST_REVIEW: 'first_review',
  FIRST_WRONG_ANSWER_CORRECTION: 'first_wrong_answer_correction',
}

/** 页面引导 — 每个核心页面可独立关闭 */
export const PAGE_GUIDES = {
  DASHBOARD: 'dashboard',
  NOTES: 'notes',
  REVIEW: 'review',
  WRONG_ANSWERS: 'wrong_answers',
  KNOWLEDGE_STRUCTURE: 'knowledge_structure',
  ANALYTICS: 'analytics',
}
