import { useState, useCallback } from 'react'
import { useStore } from '../../store/useStore.js'
import { useToast } from '../ToastProvider.jsx'
import CuteIcon from '../CuteIcon.jsx'

const TYPE_LABELS = {
  choice: '📝 选择题',
  fill: '✏️ 填空题',
  essay: '📖 解答题',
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
}

/**
 * 「待核对」判定。
 * isCorrect 有三态：true（确认做对）、false（确认做错）、null/undefined（还没判定）。
 * 「答题卡 + 原卷」模式下题目只从原卷读出，作答尚未与原卷绑定比分，
 * 因此整批都是待核对。把待核对当成做错，会凭空往错题本里塞一堆没错的题。
 */
const isPendingVerdict = (q) => q.isCorrect == null


export default function ResultReviewPanel({ scanResult, onSave, onClose, extraFields }) {
  const toast = useToast()
  const addWrongAnswer = useStore(s => s.addWrongAnswer)

  const [questions, setQuestions] = useState(() =>
    (scanResult?.questions || []).map(q => ({
      ...q,
      _selected: !q.isCorrect, // 默认选中错误题目（待核对的也先选中，让人过一遍）
      _editing: false,
    }))
  )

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

  const updateField = useCallback((index, field, value) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, [field]: value } : q
    ))
  }, [])

  const selectAll = useCallback(() => {
    setQuestions(prev => prev.map(q => ({ ...q, _selected: true })))
  }, [])

  const selectWrongOnly = useCallback(() => {
    // 只选「已确认做错」的：待核对（isCorrect === null）不含在内
    setQuestions(prev => prev.map(q => ({ ...q, _selected: q.isCorrect === false })))
  }, [])

  const handleSave = useCallback((mode) => {
    // 保存集合必须服从用户勾选：先取选中项，再按按钮语义（全部 / 仅错误）过滤
    const selected = questions.filter(q => q._selected)
    const toSave = mode === 'all'
      ? selected
      : selected.filter(q => q.isCorrect === false)

    if (toSave.length === 0) {
      toast.info('没有需要保存的题目')
      return
    }

    const savedRecords = []
    toSave.forEach((q) => {
      try {
        const record = addWrongAnswer({
          subject: scanResult.subject || '',
          questionType: q.questionType,
          questionText: q.questionText,
          options: q.options || [],
          studentAnswer: q.studentAnswer,
          correctionText: q.correctionText || '',
          correctAnswer: q.correctAnswer,
          // 配对模式这里恒为 null（AI 只看得到题目，没有判分）；
          // addWrongAnswer 内部 `?? false` 兜底，语义是「用户勾选确认、要进错题本复习」，
          // 不代表 AI 判定这道题做错了
          isCorrect: q.isCorrect,
          score: q.score,
          maxScore: q.maxScore,
          verdict: q.verdict,
          scorePoints: q.scorePoints || [],
          explanation: q.explanation,
          tags: q.tags || [],
          confidence: q.confidence ?? 1.0,
          sourceBatchId: scanResult.batchId || '',
          reviewed: q.reviewed ?? true,
          // 答题卡 + 原卷模式：把题号与来源页码一起落库，日后回看能对回纸质试卷
          ...(isPairedScan ? {
            questionNumber: q.questionNumber || null,
            pageNumber: q.pageNumber || null,
            sourceType: 'answer_sheet',
          } : {}),
          // 手动录入等来源的特有字段（sourceName / errorType / knowledgePointIds / sourceType）
          ...(extraFields || {}),
        })
        savedRecords.push(record)
      } catch (err) {
        console.error('保存错题失败:', err)
      }
    })

    toast.success(`已保存 ${savedRecords.length} 道错题`)
    if (onSave) onSave(savedRecords)
  }, [questions, scanResult, addWrongAnswer, onSave, toast, extraFields])

  if (!scanResult) return null

  const { totalQuestions, questions: rawQuestions } = scanResult
  const selectedCount = questions.filter(q => q._selected).length
  // 分档统计：解答题按得分率分 full / partial / weak，选择填空只有 full / weak
  const fullCount = questions.filter(q => q.verdict === 'full' || (q.verdict == null && q.isCorrect)).length
  const partialCount = questions.filter(q => q.verdict === 'partial').length
  const weakCount = questions.length - fullCount - partialCount

  // 答题卡 + 原卷模式：题目来自原卷、作答来自答题卡，按题号对应
  const isPairedScan = scanResult.mode === 'answer_sheet'
  const matchedCount = questions.filter(q => q.matchStatus === 'matched').length
  const missingAnswerCount = questions.filter(q => q.matchStatus === 'missing_answer').length
  const unmatchedNumberCount = questions.filter(q => q.matchStatus === 'unmatched_number').length
  const unmatchedAnswers = Array.isArray(scanResult.unmatchedAnswers) ? scanResult.unmatchedAnswers : []

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-lg font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="clipboard" size={19} />识别结果确认</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              共 {totalQuestions} 题，
              {isPairedScan ? (
                <>
                  <span className="text-emerald-600 font-medium">题号对应上 {matchedCount}</span>
                  {unmatchedNumberCount > 0 && (
                    <>，<span className="text-amber-600 font-medium">题号没认出来 {unmatchedNumberCount}</span></>
                  )}
                  {missingAnswerCount > 0 && (
                    <>，<span className="text-gray-500 font-medium">答题卡缺答 {missingAnswerCount}</span></>
                  )}
                </>
              ) : (
                <>
                  <span className="text-green-600 font-medium">答对 {fullCount}</span>
                  {partialCount > 0 && (
                    <>，<span className="text-amber-600 font-medium">部分掌握 {partialCount}</span></>
                  )}
                  ，<span className="text-red-500 font-medium">未答到 {weakCount}</span>
                </>
              )}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1"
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
              {missingAnswerCount > 0 && <>，答题卡上没找到作答 <b>{missingAnswerCount}</b> 题</>}。
              {unmatchedAnswers.length > 0 && <>另有 <b className="text-amber-700">{unmatchedAnswers.length}</b> 条作答没找到对应的题目（见下方）。</>}
            </p>
            <p className="mt-0.5">
              请对照每题左上角的徽章核对：只要有一题错位，点 <b>✎ 编辑</b> 把「学生答案」改到正确的题上再保存。
            </p>
          </div>
        )}

        {/* 手写识别偏差提示：实测逐字准确率约 95%，偏差集中在同义替换与漏字 */}
        <div className="px-6 py-2 bg-amber-50 border-b border-amber-100 text-xs text-amber-800 leading-relaxed">
          AI 认手写字时偶尔会认错字（实测约 95% 准确，例如把「救助」认成「帮助」）。
          保存前扫一眼每题的<b>「学生答案」</b>——如果和你纸上写的不一样，点 <b>✎ 编辑</b> 改过来就行
        </div>

        {/* Question list */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {questions.map((q, idx) => (
            <div
              key={idx}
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
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  {/* Select checkbox */}
                  <label className="flex items-center gap-2 cursor-pointer flex-shrink-0">
                    <input
                      type="checkbox"
                      checked={q._selected}
                      onChange={() => toggleQuestion(idx)}
                      className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                    />
                  </label>

                  {/* Status badge：待核对 > 解答题客观得分 > 对错 */}
                  {isPendingVerdict(q) ? (
                    <span
                      className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-700 flex-shrink-0"
                      title={isPairedScan
                        ? '题目来自原卷、作答来自答题卡，两边已按题号对应；对错请在复核时确认'
                        : 'AI 未给出判定，请人工确认'}
                    >
                      ❓ 待核对
                    </span>
                  ) : q.questionType === 'essay' && q.maxScore ? (
                    (q.gradingFailed || q.score == null) ? (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200 flex-shrink-0"
                        title="AI 本次未给出评分，可手动判定">
                        ⏳ 评分未完成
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
                  ) : (
                    <span className="text-lg flex-shrink-0">
                      {q.isCorrect ? '✅' : '❌'}
                    </span>
                  )}

                  {/* Type + index */}
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 flex-shrink-0">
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
                    </span>
                  )}

                  {/* Low confidence warning */}
                  {(q.confidence ?? 1) < 0.6 && (
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-orange-100 text-orange-600 flex-shrink-0">
                      ⚠️ AI 判断可能不准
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

              {/* Question content */}
              <div className="mt-3 ml-10 space-y-2">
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
                    <span className="text-gray-400 text-xs">正确答案</span>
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

                {/* Confidence */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        (q.confidence ?? 1) >= 0.8 ? 'bg-green-400' :
                        (q.confidence ?? 1) >= 0.6 ? 'bg-yellow-400' :
                        'bg-orange-400'
                      }`}
                      style={{ width: `${((q.confidence ?? 1) * 100).toFixed(0)}%` }}
                    />
                  </div>
                  <span className="text-xs text-gray-400">
                    置信度 {((q.confidence ?? 1) * 100).toFixed(0)}%
                  </span>
                </div>
              </div>
            </div>
          ))}

          {questions.length === 0 && (
            <div className="text-center py-12 text-gray-400">
              <CuteIcon name="package" size={44} className="mx-auto mb-3 text-gray-300" />
              <p>未识别到任何题目</p>
              <p className="text-sm mt-1">请确保图片清晰，包含完整的题目内容</p>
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
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={selectAll}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              全选 ({questions.length})
            </button>
            <button
              onClick={selectWrongOnly}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              仅选错误 ({questions.filter(q => q.isCorrect === false).length})
            </button>
            <span className="text-sm text-gray-400">
              已选 {selectedCount} 题
            </span>
          </div>
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-xl transition-colors"
            >
              取消
            </button>
            <button
              onClick={() => handleSave('wrong')}
              disabled={questions.filter(q => q.isCorrect === false && q._selected).length === 0}
              className="px-5 py-2 text-sm font-medium rounded-xl transition-all
                bg-orange-500 text-white hover:bg-orange-600 shadow-sm
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              仅加入错误题目
            </button>
            <button
              onClick={() => handleSave('all')}
              disabled={selectedCount === 0}
              className="px-5 py-2 text-sm font-medium rounded-xl transition-all
                bg-primary text-white hover:bg-primary/90 shadow-sm
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              全部加入错题库
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
