/**
 * scoring — 分值与评分档位的单一来源（前端）
 *
 * 背景：默认分值 `|| 10` 曾在 examPaperSlice 出现 8 次；评分分档在
 * WrongAnswerDetail（0.85 / 0.6）、ExamCard（0.8 / 0.6）、ExamResult（0.8）、
 * achievements（0.8）各写一套，语义相同、取值不同，改一处不影响另一处。
 *
 * 与后端 backend/src/utils/grading.js 对齐的口径：
 * - FULL 0.85 / PARTIAL 0.6 来自后端 `FULL_THRESHOLD` / `PARTIAL_THRESHOLD`，
 *   是「AI 评分判定」的唯一标准，前端只读不设。
 * - EXCELLENT 0.8 是前端展示档（>= 80% 显示绿色），与后端判定无关。
 *   两者不同是既有产品行为，本次只做收敛、不改取值。
 */

/** 题目未声明 points 时的默认满分（前端既有口径，与后端 DEFAULT_ESSAY_MAX=4 不同） */
export const DEFAULT_QUESTION_POINTS = 10

export const SCORE_BANDS = Object.freeze({
  /** 判定为满分（对齐后端 FULL_THRESHOLD） */
  FULL: 0.85,
  /** 判定为部分正确（对齐后端 PARTIAL_THRESHOLD） */
  PARTIAL: 0.6,
  /** 展示层「优秀」档，>= 该值显示绿色 */
  EXCELLENT: 0.8,
})

/**
 * 按得分率给出判定档位。
 * @param {number} ratio 得分率，通常为 score / maxScore
 * @returns {'full'|'partial'|'weak'}
 */
export function verdictOf(ratio) {
  if (ratio >= SCORE_BANDS.FULL) return 'full'
  if (ratio >= SCORE_BANDS.PARTIAL) return 'partial'
  return 'weak'
}

/**
 * 展示层档位，用于配色。
 * @param {number} ratio 得分率
 * @returns {'excellent'|'pass'|'fail'}
 */
export function displayBandOf(ratio) {
  if (ratio >= SCORE_BANDS.EXCELLENT) return 'excellent'
  if (ratio >= SCORE_BANDS.PARTIAL) return 'pass'
  return 'fail'
}
