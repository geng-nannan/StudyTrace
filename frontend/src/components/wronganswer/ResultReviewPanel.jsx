import { useState, useCallback, useMemo } from 'react'
import { useStore } from '../../store/useStore.js'
import { useToast } from '../ToastProvider.jsx'
import CuteIcon from '../CuteIcon.jsx'
import { useModalA11y } from '../../hooks/useModalA11y.js'

// 存 CuteIcon 名而非 emoji——与 components/review/ReviewQueueItem.jsx 的既有惯例一致。
const TYPE_ICONS = {
  choice: 'typeChoice',
  fill: 'typeFill',
  essay: 'typeEssay',
}

const TYPE_LABELS = {
  choice: '选择题',
  fill: '填空题',
  essay: '解答题',
}

/**
 * 「答题卡 + 原卷」模式下的对应关系展示。
 * 题号是这模式的唯一锚点：认不出题号时宁可显眼地标出来让人核对，
 * 也不能默默把某道题的答案贴到另一题上——错题本一旦错位就失去学习价值。
 */
const MATCH_LABELS = {
  matched: { text: '题号已对应', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  missing_answer: { text: '答题卡缺答', tone: 'bg-gray-100 text-gray-600 border-gray-200' },
  unmatched_number: { text: '题号没认出来', tone: 'bg-amber-50 text-amber-700 border-amber-200' },
  conflict: { text: '多条作答冲突', tone: 'bg-red-50 text-red-700 border-red-200' },
}

/** 需要人工留意的对应状态（用于「只看题号异常」筛选和计数） */
const MATCH_ISSUE_STATUSES = ['unmatched_number', 'conflict']

/**
 * 「待核对」判定。
 * isCorrect 有三态：true（确认做对）、false（确认做错）、null/undefined（还没判定）。
 * 「答题卡 + 原卷」模式下题目只从原卷读出，作答尚未与原卷绑定比分，
 * 因此整批都是待核对。把待核对当成做错，会凭空往错题本里塞一堆没错的题。
 */
const isPendingVerdict = (q) => q.isCorrect == null

/**
 * 三态归一：只认真正的布尔值，其余（null/undefined/''/字符串）一律回落到 null。
 * 契约 A01：null 绝不自动变成 false——「还没判定」和「判定为错」是两件事。
 */
function normalizeThreeState(value) {
  if (value === true) return true
  if (value === false) return false
  return null
}

/** 改动这四类字段会让原来那套判分失效（契约 §5.2 SC-07 / A10） */
const EDITABLE_GRADING_FIELDS = new Set(['questionText', 'options', 'studentAnswer', 'correctAnswer'])

/** 判定档位：三态 + 稳定 key，供分段控件渲染 */
const VERDICT_OPTIONS = [
  { key: 'pending', value: null, label: '待核对', tone: 'bg-sky-600 text-white' },
  { key: 'right', value: true, label: '答对', tone: 'bg-green-600 text-white' },
  { key: 'wrong', value: false, label: '答错', tone: 'bg-red-600 text-white' },
]

const VISIBILITY_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待核对' },
  { key: 'match_issue', label: '题号异常' },
  { key: 'wrong', label: '已判答错' },
]

/** 置信度取值：非数字一律视为「未知」，不拿默认值冒充（SC-06） */
const confidenceOf = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

function pct(value) {
  return `${Math.round(value * 100)}%`
}

function toneOfConfidence(value) {
  if (value >= 0.8) return 'bg-green-400'
  if (value >= 0.6) return 'bg-yellow-400'
  return 'bg-orange-400'
}

export default function ResultReviewPanel({ scanResult, onSave, onClose, extraFields }) {
  const toast = useToast()
  const saveScanBatch = useStore(s => s.saveScanBatch)
  // ST-P1-05：焦点圈定 / Esc / 关闭后焦点归还
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open: true, onClose })

  const [questions, setQuestions] = useState(() =>
    (scanResult?.questions || []).map(q => ({
      ...q,
      isCorrect: normalizeThreeState(q.isCorrect),
      // 契约 §5.2：默认不勾选。是否入库由人明确勾选，不由 AI 的判定代替。
      _selected: false,
      _editing: false,
    }))
  )
  const [filter, setFilter] = useState('all')
  // null | 'draft' | 'wrong_answer'：保存进行中时按钮禁用，防止重复提交
  const [savingIntent, setSavingIntent] = useState(null)

  const toggleQuestion = useCallback((index) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, _selected: !q._selected } : q
    ))
  }, [])

  const toggleEdit = useCallback((index) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, _editing: !q._editing } : q
    ))
  }, [])

  /**
   * 更新字段。改动题干/选项/学生作答/参考答案会让 AI 原来那套判分失去依据，
   * 因此同步把判分结果清空、判定回落到「待核对」、确认状态置 'edited'（A10）。
   * 这里**不能**保留旧分数：留着旧分数等于拿改过的题目冒充原来的评分。
   */
  const updateField = useCallback((index, field, value) => {
    setQuestions(prev => prev.map((q, i) => {
      if (i !== index) return q
      const next = { ...q, [field]: value }
      if (!EDITABLE_GRADING_FIELDS.has(field)) return next
      return {
        ...next,
        gradingStatus: 'invalidated',
        gradingFailed: false,
        score: null,
        scoreRate: null,
        verdict: null,
        scorePoints: [],
        isCorrect: null,
        confirmationStatus: 'edited',
      }
    }))
  }, [])

  const setVerdict = useCallback((index, value) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, isCorrect: normalizeThreeState(value) } : q
    ))
  }, [])

  /** 当前可见题的下标：筛选只影响「看得到什么」，不影响已保存的判定与勾选 */
  const visibleIndexes = useMemo(() => {
    return questions.reduce((acc, q, i) => {
      if (filter === 'pending' && !isPendingVerdict(q)) return acc
      if (filter === 'match_issue' && !MATCH_ISSUE_STATUSES.includes(q.matchStatus)) return acc
      if (filter === 'wrong' && q.isCorrect !== false) return acc
      acc.push(i)
      return acc
    }, [])
  }, [questions, filter])

  const visibleSet = useMemo(() => new Set(visibleIndexes), [visibleIndexes])

  /** 契约 §5.2：「全选」只选当前可见题，不会顺手把筛掉的题也勾上 */
  const selectAllVisible = useCallback(() => {
    setQuestions(prev => prev.map((q, i) =>
      visibleSet.has(i) ? { ...q, _selected: true } : q
    ))
  }, [visibleSet])

  const selectAllVisibleWrong = useCallback(() => {
    setQuestions(prev => prev.map((q, i) =>
      visibleSet.has(i) && q.isCorrect === false ? { ...q, _selected: true } : q
    ))
  }, [visibleSet])

  const clearSelection = useCallback(() => {
    setQuestions(prev => prev.map(q => (q._selected ? { ...q, _selected: false } : q)))
  }, [])

  const selectedCount = questions.filter(q => q._selected).length
  const confirmedWrongCount = questions.filter(q => q.isCorrect === false).length
  /** 已判定答错但没勾选：这部分如果不拦住，会被「加入已确认错题」静默漏掉 */
  const confirmedWrongUnselected = questions
    .filter(q => q.isCorrect === false && !q._selected)
    .length

  /**
   * 落库。契约 §5.2：
   * - intent 'draft' → 保存所有勾选项（含 isCorrect === null），进「待核对草稿」
   * - intent 'wrong_answer' → 只保存 isCorrect === false 且已勾选的题
   * ok === false 时不清空编辑、不关闭面板，保留重试入口。
   */
  const handleSave = useCallback(async (intent) => {
    if (savingIntent) return

    const selected = questions
      .map((q, index) => ({ q, index }))
      .filter(({ q }) => q._selected)
      .map(({ q, index }) => ({ q, index }))

    const picked = intent === 'wrong_answer'
      ? selected.filter(({ q }) => q.isCorrect === false)
      : selected

    if (picked.length === 0) {
      toast.info(intent === 'wrong_answer'
        ? '还没有已勾选且判定为「答错」的题'
        : '还没有勾选任何题目')
      return
    }

    const isPairedScan = scanResult?.mode === 'answer_sheet'
    const batchId = scanResult?.batchId || ''

    const items = picked.map(({ q, index }) => ({
      // 契约 §3：每道题必须有稳定 ID，否则整批拒绝
      id: q.questionId || (batchId ? `${batchId}-q-${index + 1}` : `manual-q-${index + 1}`),
      subject: scanResult?.subject || '',
      questionType: q.questionType,
      questionText: q.questionText,
      // 阅读材料（语文/英语阅读题原文）：与题干分开存，复习时先展示材料再作答
      passageText: q.passageText || '',
      options: q.options || [],
      studentAnswer: q.studentAnswer,
      correctionText: q.correctionText || '',
      correctAnswer: q.correctAnswer,
      isCorrect: normalizeThreeState(q.isCorrect),
      score: q.score,
      maxScore: q.maxScore,
      verdict: q.verdict,
      scoreRate: q.scoreRate,
      scorePoints: q.scorePoints || [],
      referencePoints: q.referencePoints || [],
      explanation: q.explanation,
      tags: q.tags || [],
      status: q.status,
      knowledgePointIds: q.knowledgePointIds,
      errorType: q.errorType,
      pageNumber: q.pageNumber,
      answerPageNumber: q.answerPageNumber,
      questionNumber: q.questionNumber,
      questionNumberRaw: q.questionNumberRaw,
      questionNumberNormalized: q.questionNumberNormalized,
      mainNumber: q.mainNumber,
      subQuestionPath: q.subQuestionPath,
      recognitionStatus: q.recognitionStatus ?? scanResult?.recognitionStatus,
      matchStatus: q.matchStatus,
      matchMethod: q.matchMethod,
      matchNote: q.matchNote,
      matchCandidates: q.matchCandidates || [],
      gradingStatus: q.gradingStatus,
      gradingFailed: q.gradingFailed,
      answerSource: q.answerSource,
      reviewed: q.reviewed,
      sourceBatchId: batchId,
      sourceType: isPairedScan ? 'answer_sheet' : (q.sourceType || 'scan'),
      // SC-06：题干置信度与作答置信度分开落库，绝不互相顶替
      originConfidence: confidenceOf(q.originConfidence) ?? confidenceOf(q.confidence),
      studentConfidence: confidenceOf(q.studentConfidence),
      studentNote: q.studentNote || '',
      // 手动录入等来源的特有字段（sourceName / errorType / knowledgePointIds / sourceType）
      ...(extraFields || {}),
    }))

    setSavingIntent(intent)
    try {
      const result = await saveScanBatch({ items, intent, batchId })
      if (!result || result.ok !== true) {
        // 失败时面板保持原样：编辑内容、勾选、判定全部留着，用户改完能直接重试
        toast.error(result?.error || '保存失败，请重试')
        return
      }
      const savedCount = Array.isArray(result.savedIds) ? result.savedIds.length : items.length
      toast.success(intent === 'draft'
        ? `已保存 ${savedCount} 道待核对草稿`
        : `已加入 ${savedCount} 道错题`)
      if (onSave) onSave(result)
    } catch (err) {
      console.error('保存扫描结果失败:', err)
      toast.error('保存失败，请重试')
    } finally {
      setSavingIntent(null)
    }
  }, [questions, scanResult, saveScanBatch, onSave, toast, extraFields, savingIntent])

  if (!scanResult) return null

  const { totalQuestions } = scanResult
  const pendingCount = questions.filter(isPendingVerdict).length
  const rightCount = questions.filter(q => q.isCorrect === true).length
  // 分档统计：解答题按得分率分 full / partial / weak，选择填空只有 full / weak
  const fullCount = questions.filter(q => q.verdict === 'full' || (q.verdict == null && q.isCorrect === true)).length
  const partialCount = questions.filter(q => q.verdict === 'partial').length
  const weakCount = questions.length - fullCount - partialCount

  // 答题卡 + 原卷模式：题目来自原卷、作答来自答题卡，按题号对应
  const isPairedScan = scanResult.mode === 'answer_sheet'
  const matchedCount = questions.filter(q => q.matchStatus === 'matched').length
  const missingAnswerCount = questions.filter(q => q.matchStatus === 'missing_answer').length
  const unmatchedNumberCount = questions.filter(q => q.matchStatus === 'unmatched_number').length
  const conflictCount = questions.filter(q => q.matchStatus === 'conflict').length
  const unmatchedAnswers = Array.isArray(scanResult.unmatchedAnswers) ? scanResult.unmatchedAnswers : []

  const busy = savingIntent !== null
  const draftDisabled = busy || selectedCount === 0
  const wrongDisabled = busy || confirmedWrongCount === 0 || confirmedWrongUnselected > 0
  // 语文/英语的阅读题常需要材料原文；这两个科目没识别到材料时主动提醒补录
  const subjectNeedsPassage = /语文|英语/.test(scanResult.subject || '')

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      onClick={onClose}
      onKeyDown={onOverlayKeyDown}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="result-review-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 id="result-review-title" className="text-lg font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="clipboard" size={19} />识别结果确认</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              共 {totalQuestions} 题，
              {isPairedScan ? (
                <>
                  <span className="text-emerald-600 font-medium">题号对应上 {matchedCount}</span>
                  {unmatchedNumberCount > 0 && (
                    <>，<span className="text-amber-600 font-medium">题号没认出来 {unmatchedNumberCount}</span></>
                  )}
                  {conflictCount > 0 && (
                    <>，<span className="text-red-600 font-medium">作答冲突 {conflictCount}</span></>
                  )}
                  {missingAnswerCount > 0 && (
                    <>，<span className="text-gray-500 font-medium">答题卡缺答 {missingAnswerCount}</span></>
                  )}
                  ，<span className="text-sky-700 font-medium">待核对 {pendingCount}</span>
                </>
              ) : (
                <>
                  <span className="text-green-600 font-medium">答对 {rightCount}</span>
                  {partialCount > 0 && (
                    <>，<span className="text-amber-600 font-medium">部分掌握 {partialCount}</span></>
                  )}
                  ，<span className="text-red-500 font-medium">未答到 {weakCount}</span>
                  ，<span className="text-sky-700 font-medium">待核对 {pendingCount}</span>
                </>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭识别结果确认"
            className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1 tap-target"
          >
            ✕
          </button>
        </div>

        {/* 答题卡 + 原卷：先讲清「哪来的题目、哪来的答案、对上了几道」 */}
        {isPairedScan && (
          <div className="px-6 py-2.5 bg-sky-50 border-b border-sky-100 text-xs text-sky-900 leading-relaxed">
            <p>
              <b>题目来自原卷、作答来自答题卡</b>，两边按<b>题号</b>对应：
              对应上 <b>{matchedCount}</b> 题
              {unmatchedNumberCount > 0 && <>，题号没认出来 <b className="text-amber-700">{unmatchedNumberCount}</b> 题</>}
              {conflictCount > 0 && <>，同一题号有多条作答 <b className="text-red-700">{conflictCount}</b> 题</>}
              {missingAnswerCount > 0 && <>，答题卡上没找到作答 <b>{missingAnswerCount}</b> 题</>}。
              {unmatchedAnswers.length > 0 && <>另有 <b className="text-amber-700">{unmatchedAnswers.length}</b> 条作答没找到对应的题目（见下方）。</>}
            </p>
            <p className="mt-0.5">
              请对照每题左上角的徽章核对：只要有一题错位，点 <b>✎ 编辑</b> 把「学生答案」改到正确的题上再保存。
            </p>
          </div>
        )}

        {/* 手写识别偏差提示：偏差集中在同义替换与漏字，不给出无法复现的准确率数字（SC-10） */}
        <div className="px-6 py-2 bg-amber-50 border-b border-amber-100 text-xs text-amber-800 leading-relaxed">
          AI 认手写字时偶尔会认错字，尤其是把答案换成意思相近的另一个词（例如把「救助」认成「帮助」）。
          保存前扫一眼每题的<b>「学生答案」</b>——如果和你纸上写的不一样，点 <b>✎ 编辑</b> 改过来就行
        </div>

        {/* 筛选：只改「看得到哪些题」，不改任何判定与勾选 */}
        <div className="px-6 py-2 border-b border-gray-100 flex items-center gap-2 flex-wrap">
          {VISIBILITY_FILTERS.map(f => {
            const count = f.key === 'all'
              ? questions.length
              : f.key === 'pending'
                ? pendingCount
                : f.key === 'match_issue'
                  ? questions.filter(q => MATCH_ISSUE_STATUSES.includes(q.matchStatus)).length
                  : confirmedWrongCount
            const on = filter === f.key
            return (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                  on
                    ? 'border-primary bg-primary/10 text-primary font-medium'
                    : 'border-gray-200 text-gray-500 hover:border-gray-300'
                }`}
              >
                {f.label} {count}
              </button>
            )
          })}
          <span className="text-xs text-gray-400 ml-auto">
            正在显示 {visibleIndexes.length} 题
          </span>
        </div>

        {/* Question list */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {visibleIndexes.map((idx) => {
            const q = questions[idx]
            return (
            <div
              key={q.questionId || idx}
              className={`border rounded-xl p-4 transition-all ${
                q._selected
                  ? q.isCorrect === true
                    ? 'border-green-300 bg-green-50/30'
                    : q.isCorrect === false
                      ? 'border-red-300 bg-red-50/30'
                      : 'border-sky-300 bg-sky-50/30'
                  : 'border-gray-200 bg-white'
              }`}
            >
              {/* Header row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-0 flex-wrap">
                  {/* Select checkbox */}
                  <label className="flex items-center gap-2 cursor-pointer flex-shrink-0">
                    <input
                      type="checkbox"
                      checked={q._selected}
                      onChange={() => toggleQuestion(idx)}
                      aria-label={`勾选第${idx + 1}题`}
                      data-testid={`select-question-${idx}`}
                      className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                    />
                  </label>

                  {/* 三态判定控件：默认「待核对」，null 不会被当成 false（A01） */}
                  <div
                    className="flex items-center rounded-lg border border-gray-200 overflow-hidden flex-shrink-0"
                    role="group"
                    aria-label={`第${idx + 1}题判定`}
                  >
                    {VERDICT_OPTIONS.map(opt => {
                      const on = normalizeThreeState(q.isCorrect) === opt.value
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setVerdict(idx, opt.value)}
                          className={`text-xs px-2 py-1 transition-colors ${
                            on ? opt.tone : 'bg-white text-gray-500 hover:bg-gray-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>

                  {/* 解答题评分徽章：只有 AI 真的给出评分才展示，评分失效/失败不冒充分数 */}
                  {q.questionType === 'essay' && q.maxScore > 0 && (
                    (q.gradingFailed || q.gradingStatus === 'invalidated' || q.score == null) ? (
                      <span
                        className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200 flex-shrink-0"
                        title={q.gradingStatus === 'invalidated'
                          ? '你改动过这道题的作答或题干，原来的评分已作废，请重新判定'
                          : 'AI 本次未给出评分，可手动判定'}
                      >
                        {q.gradingStatus === 'invalidated' ? '⟲ 评分已作废' : '⏳ 评分未完成'}
                      </span>
                    ) : (
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full flex-shrink-0 ${
                        q.verdict === 'full'
                          ? 'bg-green-100 text-green-700'
                          : q.verdict === 'partial'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-red-100 text-red-600'
                      }`}>
                        {q.score}/{q.maxScore} 分
                      </span>
                    )
                  )}
                  {q.questionType === 'essay' && !(q.maxScore > 0) && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700 flex-shrink-0">
                      ❓ 待核对
                    </span>
                  )}

                  {/* Type + index */}
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 flex-shrink-0 inline-flex items-center gap-1">
                    {TYPE_ICONS[q.questionType] && <CuteIcon name={TYPE_ICONS[q.questionType]} size={12} />}
                    {TYPE_LABELS[q.questionType] || `第${q.index || idx + 1}题`}
                  </span>

                  {/* 题号与对应状态：错位会让整本错题本失去价值，必须每题可见 */}
                  {q.matchStatus && q.matchStatus !== 'matched' && (
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-full border flex-shrink-0 ${
                        (MATCH_LABELS[q.matchStatus] || MATCH_LABELS.missing_answer).tone
                      }`}
                      title={q.matchNote || ''}
                    >
                      {(MATCH_LABELS[q.matchStatus] || MATCH_LABELS.missing_answer).text}
                    </span>
                  )}
                  {q.questionNumber && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 flex-shrink-0">
                      第{q.questionNumber}题{q.pageNumber ? ` · 原卷第${q.pageNumber}页` : ''}
                      {q.answerPageNumber ? ` · 答题卡第${q.answerPageNumber}页` : ''}
                    </span>
                  )}

                  {/* 解答题评档说明 */}
                  {q.questionType === 'essay' && q.verdict && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 flex-shrink-0">
                      {q.verdict === 'full' ? '要点齐全' : q.verdict === 'partial' ? '基本掌握·有缺漏' : '要点缺失较多'}
                    </span>
                  )}

                  {/* Edit toggle */}
                  <button
                    onClick={() => toggleEdit(idx)}
                    className={`text-xs px-2 py-1 rounded-lg transition-colors flex-shrink-0 ${
                      q._editing
                        ? 'bg-primary text-white'
                        : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {q._editing ? '完成' : '✎ 编辑'}
                  </button>
                </div>
              </div>

              {/* 题号对应没认出来 / 有多条作答：把候选摆出来让人自己挑，绝不替人猜 */}
              {isPairedScan && (q.matchStatus === 'unmatched_number' || q.matchStatus === 'conflict' || (q.matchCandidates || []).length > 0) && (
                <div className="mt-3 ml-10 text-xs rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 space-y-1.5">
                  <p className="text-amber-900">
                    <b>{q.matchStatus === 'conflict' ? '答题卡上这个题号有多条作答' : '这题的题号没能和答题卡对上'}</b>
                    {q.matchNote ? <> —— {q.matchNote}</> : null}
                  </p>
                  {(q.matchCandidates || []).length === 0 ? (
                    <p className="text-amber-700">没有可用的候选作答，请点 ✎ 编辑手动填写「学生答案」。</p>
                  ) : (
                    <ul className="space-y-1">
                      {(q.matchCandidates || []).map((c, ci) => (
                        <li key={ci} className="flex items-start gap-2 bg-white/70 rounded px-2 py-1">
                          <span className="text-amber-900 font-medium flex-shrink-0">
                            {c.questionNumber ? `题号 ${c.questionNumber}` : '题号未识别'}
                            {c.pageNumber ? ` · 第${c.pageNumber}张` : ''}
                          </span>
                          <span className="text-amber-800 flex-1 min-w-0 break-all">{c.studentAnswer || '（作答为空）'}</span>
                          <button
                            type="button"
                            onClick={() => updateField(idx, 'studentAnswer', c.studentAnswer || '')}
                            className="text-primary hover:underline flex-shrink-0"
                          >
                            用作本题作答
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Question content */}
              <div className="mt-3 ml-10 space-y-2">
                {/* 阅读材料：语文/英语阅读题的原文，复习时必须先看到材料 */}
                {q._editing ? (
                  <textarea
                    value={q.passageText || ''}
                    onChange={e => updateField(idx, 'passageText', e.target.value)}
                    rows={4}
                    className="w-full px-3 py-2 border border-amber-300 bg-amber-50/40 rounded-lg text-sm focus:ring-2
                      focus:ring-amber-200 focus:border-amber-400 outline-none resize-y"
                    placeholder="材料原文（选填）：语文/英语阅读题的短文、文言文原文贴在这里；同一段材料的多道题都要各填一份"
                  />
                ) : q.passageText ? (
                  <details className="rounded-lg border border-amber-200 bg-amber-50/60">
                    <summary className="cursor-pointer px-3 py-1.5 text-xs font-medium text-amber-900 select-none">
                      材料原文（{q.passageText.length} 字）· 点击展开
                    </summary>
                    <p className="px-3 pb-2 text-sm text-amber-900 whitespace-pre-wrap leading-6 max-h-56 overflow-y-auto">
                      {q.passageText}
                    </p>
                  </details>
                ) : subjectNeedsPassage ? (
                  <p className="text-xs text-amber-700">
                    未识别到材料原文。这道题若要读材料才能做，点 <b>✎ 编辑</b> 补上——否则以后复习时只有题目、没法作答。
                  </p>
                ) : null}

                {/* Question text */}
                {q._editing ? (
                  <textarea
                    value={q.questionText}
                    onChange={e => updateField(idx, 'questionText', e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2
                      focus:ring-primary/20 focus:border-primary outline-none resize-none"
                    placeholder="题目内容"
                  />
                ) : (
                  <p className="text-sm text-gray-800 font-medium">
                    {q.questionText || '(未识别到题目内容)'}
                  </p>
                )}

                {/* Options (for choice questions) */}
                {q.questionType === 'choice' && q.options && q.options.length > 0 && !q._editing && (
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt, oi) => (
                      <span key={oi} className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-600">
                        {opt}
                      </span>
                    ))}
                  </div>
                )}

                {/* Answer comparison */}
                <div className="flex gap-4 text-sm">
                  <div className="flex-1">
                    <span className="text-gray-400 text-xs">学生答案</span>
                    {q._editing ? (
                      <input
                        value={q.studentAnswer}
                        onChange={e => updateField(idx, 'studentAnswer', e.target.value)}
                        className="w-full mt-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                          focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                        placeholder="学生答案"
                      />
                    ) : (
                      <p className={`font-medium ${q.isCorrect === true ? 'text-green-600' : q.isCorrect === false ? 'text-red-600' : 'text-sky-700'}`}>
                        {q.studentAnswer || '(未识别)'}
                      </p>
                    )}
                  </div>
                  <div className="flex-1">
                    <span className="text-gray-400 text-xs">
                      正确答案
                      {q.answerSource === 'paper_printed' && (
                        <span className="ml-1 text-emerald-600">（印在卷子上）</span>
                      )}
                      {q.answerSource === 'user_provided' && (
                        <span className="ml-1 text-emerald-600">（你自己填的）</span>
                      )}
                      {q.answerSource === 'ai_derived' && (
                        <span className="ml-1 text-amber-600">（AI 推算，请核对）</span>
                      )}
                    </span>
                    {q._editing ? (
                      <input
                        value={q.correctAnswer}
                        onChange={e => updateField(idx, 'correctAnswer', e.target.value)}
                        className="w-full mt-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                          focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                        placeholder="正确答案"
                      />
                    ) : (
                      <p className="font-medium text-green-600">
                        {q.correctAnswer || '(未识别)'}
                      </p>
                    )}
                  </div>
                </div>

                {/* 参考答案不是卷子上印的：提醒人工确认，别默认它一定对 */}
                {q.answerSource === 'ai_derived' && (
                  <div className="text-xs px-3 py-2 rounded-lg bg-slate-50 text-slate-600 border border-slate-200">
                    这道题的参考答案不是卷子上印的，是 AI 自己算出来的。如与老师给的答案不一致，点 <b>✎ 编辑</b> 改过来。
                  </div>
                )}

                {/* AI 对「正确答案」本身的核验提示（手动录入核验路径） */}
                {q.answerVerified === false && q.answerNote && (
                  <div className="text-xs px-3 py-2 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    <span className="font-medium">⚠️ AI 对你填写的正确答案有疑问：</span>
                    <span className="ml-1">{q.answerNote}</span>
                  </div>
                )}

                {/* 红笔订正：与原始作答分开显示，不参与判分 */}
                {q.correctionText && (
                  <div className="text-xs px-3 py-2 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 leading-relaxed">
                    <span className="font-medium">✍️ 红笔订正（不算作你的作答）：</span>
                    <span className="ml-1 whitespace-pre-wrap">{q.correctionText}</span>
                  </div>
                )}

                {/* 解答题客观评分：得分点逐条判定（含学生原文依据） */}
                {q.questionType === 'essay' && (q.scorePoints || []).length > 0 && (
                  <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-gray-600">得分点核对</span>
                      <span className="text-xs text-gray-400">
                        {[
                          `答到 ${(q.scorePoints || []).filter(p => p.hit === 'hit').length}`,
                          `部分 ${(q.scorePoints || []).filter(p => p.hit === 'partial').length}`,
                          `未答到 ${(q.scorePoints || []).filter(p => p.hit === 'miss').length}`,
                        ].join(' · ')}
                      </span>
                    </div>
                    <ul className="space-y-1.5">
                      {(q.scorePoints || []).map((p, pi) => (
                        <li key={pi} className="text-xs leading-relaxed">
                          <span className="mr-1">
                            {p.hit === 'hit' ? '✅' : p.hit === 'partial' ? '◐' : '❌'}
                          </span>
                          <span className="text-gray-400">[{p.weight}分]</span>
                          <span className={`ml-1 ${p.hit === 'hit' ? 'text-gray-700' : 'text-gray-500'}`}>
                            {p.point}
                          </span>
                          {p.confident === false && (
                            <span className="ml-1 text-amber-500" title="AI 对此点的判定处于边界，建议对照原文核对">⚠️</span>
                          )}
                          {p.evidence && (
                            <div className="ml-5 mt-0.5 text-gray-400">
                              你的原句：{p.evidence}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-xs text-gray-400">
                      AI 按得分点客观评分，如与老师判分有出入，可点 ✎ 直接改「学生答案」或按实际得分处理
                    </p>
                  </div>
                )}

                {/* Explanation */}
                <div>
                  <span className="text-gray-400 text-xs">AI 解析</span>
                  {q._editing ? (
                    <textarea
                      value={q.explanation}
                      onChange={e => updateField(idx, 'explanation', e.target.value)}
                      rows={2}
                      className="w-full mt-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                        focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none"
                      placeholder="解析内容"
                    />
                  ) : (
                    <p className="text-sm text-gray-600 mt-1">
                      {q.explanation || '暂无解析'}
                    </p>
                  )}
                </div>

                {/* Tags */}
                <div className="flex flex-wrap gap-1">
                  {(q.tags || []).map((tag, ti) => (
                    <span
                      key={ti}
                      className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-600"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {/* 置信度：题干与作答分开显示（SC-06），互不掩盖 */}
                {(() => {
                  const originConf = confidenceOf(q.originConfidence) ?? confidenceOf(q.confidence)
                  const studentConf = confidenceOf(q.studentConfidence)
                  const studentRisky = studentConf !== null && studentConf < 0.6
                  const studentUnknown = studentConf === null
                  return (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-400 w-24 flex-shrink-0">题干置信度</span>
                        {originConf === null ? (
                          <span className="text-xs text-gray-400">未知</span>
                        ) : (
                          <>
                            <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${toneOfConfidence(originConf)}`}
                                style={{ width: pct(originConf) }}
                              />
                            </div>
                            <span className="text-xs text-gray-400 w-10 text-right">{pct(originConf)}</span>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-gray-400 w-24 flex-shrink-0">作答置信度</span>
                        {studentUnknown ? (
                          <span className="text-xs text-gray-400">未知（没拍到或没认出来）</span>
                        ) : (
                          <>
                            <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${toneOfConfidence(studentConf)}`}
                                style={{ width: pct(studentConf) }}
                              />
                            </div>
                            <span className="text-xs text-gray-400 w-10 text-right">{pct(studentConf)}</span>
                          </>
                        )}
                      </div>
                      {(studentRisky || q.studentNote) && (
                        <div className="text-xs px-3 py-2 rounded-lg bg-orange-50 text-orange-800 border border-orange-200">
                          <span className="font-medium">⚠️ 你的作答本身可能没认准：</span>
                          {studentRisky && <span className="ml-1">AI 对这段手写答案的把握不大。</span>}
                          {q.studentNote && <span className="ml-1">{q.studentNote}</span>}
                          <span className="ml-1">题干认得再准也救不了作答——请对照纸上原字核对「学生答案」。</span>
                        </div>
                      )}
                      {!studentRisky && !studentUnknown && !q.studentNote && (
                        <p className="text-xs text-gray-400">
                          题干认得的把握不影响作答：这里单独给的是「你的作答」的识别把握。
                        </p>
                      )}
                    </div>
                  )
                })()}
              </div>
            </div>
            )
          })}

          {questions.length === 0 && (
            <div className="text-center py-12 text-gray-400">
              <CuteIcon name="package" size={44} className="mx-auto mb-3 text-gray-300" />
              <p>未识别到任何题目</p>
              <p className="text-sm mt-1">请确保图片清晰，包含完整的题目内容</p>
            </div>
          )}

          {questions.length > 0 && visibleIndexes.length === 0 && (
            <div className="text-center py-12 text-gray-400">
              <p>当前筛选下没有题目</p>
              <button
                onClick={() => setFilter('all')}
                className="mt-2 text-sm text-primary hover:underline"
              >
                显示全部 {questions.length} 题
              </button>
            </div>
          )}
        </div>

        {/* 答题卡上认出来、却在原卷里找不到题号的作答：绝不静默丢弃 */}
        {isPairedScan && unmatchedAnswers.length > 0 && (
          <div className="px-6 py-3 bg-amber-50 border-t border-amber-200">
            <div className="flex items-start gap-2">
              <span className="text-lg leading-none">⚠️</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-amber-900">
                  答题卡上有 {unmatchedAnswers.length} 条作答没找到对应的题目
                </p>
                <p className="text-xs text-amber-700 mt-1">
                  多半是原卷没拍全（这一题不在你上传的那几页里）或题号没拍清楚。
                  这些作答不会入库，请核对后决定是否补拍原卷重扫。
                </p>
                <ul className="mt-2 space-y-1">
                  {unmatchedAnswers.map((a, i) => (
                    <li key={`${a.questionNumber || 'unknown'}-${i}`} className="text-xs text-amber-900 bg-white/70 rounded-lg px-2.5 py-1.5">
                      <b>答题卡{a.questionNumber ? `第 ${a.questionNumber} 题` : '（题号未识别）'}</b>
                      {a.pageNumber ? ` · 第${a.pageNumber}张` : ''}：
                      <span className="text-amber-800">{a.studentAnswer || '（作答为空）'}</span>
                      {a.reason && <span className="text-amber-600"> —— {a.reason}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={selectAllVisible}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              全选当前可见 ({visibleIndexes.length})
            </button>
            <button
              onClick={selectAllVisibleWrong}
              disabled={confirmedWrongCount === 0}
              className="text-xs text-gray-500 hover:text-gray-700 underline disabled:opacity-40 disabled:cursor-not-allowed"
            >
              选中已判答错 ({confirmedWrongCount})
            </button>
            <button
              onClick={clearSelection}
              disabled={selectedCount === 0}
              className="text-xs text-gray-500 hover:text-gray-700 underline disabled:opacity-40 disabled:cursor-not-allowed"
            >
              清空勾选
            </button>
            <span className="text-sm text-gray-400">
              已选 {selectedCount} 题
            </span>
          </div>
          <div className="flex gap-3 items-center">
            {/* 已判答错却没勾选：先拦下来，避免这几题被静默漏掉（契约 §5.2） */}
            {confirmedWrongUnselected > 0 && (
              <span className="text-xs text-red-600 max-w-[16rem] leading-snug">
                有 {confirmedWrongUnselected} 题已判定「答错」但没勾选，请先勾上或改回「待核对」
              </span>
            )}
            <button
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-xl transition-colors
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              暂不保存
            </button>
            <button
              onClick={() => handleSave('draft')}
              disabled={draftDisabled}
              className="px-5 py-2 text-sm font-medium rounded-xl transition-all
                bg-sky-600 text-white hover:bg-sky-700 shadow-sm
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {savingIntent === 'draft' ? '保存中...' : '保存待核对草稿'}
            </button>
            <button
              onClick={() => handleSave('wrong_answer')}
              disabled={wrongDisabled}
              className="px-5 py-2 text-sm font-medium rounded-xl transition-all
                bg-orange-500 text-white hover:bg-orange-600 shadow-sm
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {savingIntent === 'wrong_answer' ? '保存中...' : '加入已确认错题'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
