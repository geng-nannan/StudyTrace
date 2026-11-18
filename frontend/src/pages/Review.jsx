/**
 * Review — 单任务复习页面
 *
 * 使用 sessionStorage 保存在整个复习过程中的固定队列快照，
 * 不受 store 实时变化影响，完成后或过期自动清除。
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { buildReviewQueue } from '../services/reviewQueue.js'
import { createSession, completeItem, restoreSession, saveSession, clearSession, isSessionComplete } from '../services/reviewSession.js'
import { isObjectiveQuestion, gradeObjectiveAnswer } from '../domain/reviewGrading.js'
import { canEnterWrongAnswerReview } from '../domain/wrongAnswerStatus.js'
import useGuidance from '../hooks/useGuidance.js'
import WhyRecommended from '../components/guidance/WhyRecommended.jsx'
import PageGuide from '../components/guidance/PageGuide.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import CuteIcon from '../components/CuteIcon.jsx'

// ─── Component ─────────────────────────────────────────────────

/**
 * 这道题是否「需要阅读材料」。
 * 语文/英语整科都按需要处理；其他科目只在题干出现明确的阅读类措辞时才提示补录，
 * 避免每道数学选择题都跳一句「补录原文」。
 */
function needsPassage(record) {
  if (!record) return false
  const subject = record.subject || ''
  if (/语文|英语/.test(subject)) return true
  return /阅读下面|阅读材料|阅读语段|文言文|语段|根据短文|读下面的文/.test(record.questionText || '')
}

export default function Review() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { shouldShowPageGuide, dismissPageGuide } = useGuidance()

  // Store data
  const flashcards = useStore((s) => s.flashcards)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const bktParams = useStore((s) => s.bktParams)
  const graphNodes = useStore((s) => s.graphNodes)
  const studyTasks = useStore((s) => s.studyTasks || [])
  const exams = useStore((s) => s.exams)
  const processReview = useStore((s) => s.processReview)
  const submitWrongAnswerReview = useStore((s) => s.submitWrongAnswerReview)
  // ST-P0-04b：知识点复习没有真实作答结果，必须由用户显式自评才写 BKT
  const recordConfirmedAnswer = useStore((s) => s.recordConfirmedAnswer)
  const updateWrongAnswer = useStore((s) => s.updateWrongAnswer)

  // URL params
  const urlType = searchParams.get('type')
  const urlId = searchParams.get('id')
  const urlSessionId = searchParams.get('sessionId')
  const urlReturnFrom = searchParams.get('returnFrom')
  const urlItemId = searchParams.get('itemId')

  // Build live queue (for initial snapshot only)
  // 图谱节点发起的知识点复习：type=weakKnowledge/staleKnowledge 时启用知识点任务
  const isKnowledgeReview = urlType === 'weakKnowledge' || urlType === 'staleKnowledge'
  const queueItems = useMemo(() => buildReviewQueue({
    flashcards, wrongAnswers, bktParams, graphNodes,
    plannerTasks: studyTasks, exams,
    includeKnowledge: isKnowledgeReview,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, studyTasks, exams, isKnowledgeReview])

  // Resolve queue respecting URL params（禁止回退到全部 queueItems）
  const resolvedQueue = useMemo(() => {
    if (urlType && urlId) {
      const matched = queueItems.filter(i => i.sourceType === urlType && i.sourceId === urlId)
      return matched // 找不到也返回空数组，不降级
    }
    if (urlType) {
      return queueItems.filter(i => i.sourceType === urlType)
    }
    return queueItems
  }, [queueItems, urlType, urlId])

  // ── Session state ──
  const [session, setSession] = useState(null)
  const [resumedFromPrevious, setResumedFromPrevious] = useState(false)

  const [showAnswer, setShowAnswer] = useState(false)
  const [flashAnswer, setFlashAnswer] = useState('')   // 闪卡自答内容：评分后仍可回看，别让它白填
  const [waDataLoading, setWaDataLoading] = useState(true)
  const [waDataError, setWaDataError] = useState(null)
  const initializedRef = useRef(false)

  // 挂载时从 DB 加载全部到期错题（分页外的第51条等），按 ID 合并进 Store
  const loadDueWrongAnswersFromDB = useStore((s) => s.loadDueWrongAnswersFromDB)
  useEffect(() => {
    let cancelled = false
    if (typeof loadDueWrongAnswersFromDB !== 'function') {
      setWaDataLoading(false)
      return
    }
    setWaDataLoading(true)
    setWaDataError(null)
    loadDueWrongAnswersFromDB().then(() => {
      if (cancelled) return
      // 合并进 store（由 slice 内部完成）
      setWaDataLoading(false)
    }).catch(err => {
      if (cancelled) return
      setWaDataError(err?.message || '加载到期错题失败')
      setWaDataLoading(false)
    })
    return () => { cancelled = true }
  }, [loadDueWrongAnswersFromDB])
  useEffect(() => {
    if (initializedRef.current) return
    if (waDataLoading || waDataError) return
    const state = useStore.getState()
    const validSourceIds = new Set()
    ;(state.flashcards || []).forEach(card => validSourceIds.add(`flashcard:${card.id}`))
    ;(state.wrongAnswers || []).forEach(wrongAnswer => {
      if (canEnterWrongAnswerReview(wrongAnswer)) validSourceIds.add(`wrongAnswer:${wrongAnswer.id}`)
    })
    // 知识点会话的有效性只看「节点是否仍存在」——不看 mastery 是否低于阈值。
    // 否则用户复习到一半掌握度升过线，刷新后这一项就被判为失效、进度被新会话覆盖。
    const liveNodeIds = new Set((state.graphNodes || []).map(node => String(node.id)))
    ;['weakKnowledge', 'staleKnowledge'].forEach(nodeType => {
      liveNodeIds.forEach(nodeId => validSourceIds.add(`${nodeType}:${nodeId}`))
    })
    const existing = restoreSession(validSourceIds)

    const startFresh = () => {
      if (resolvedQueue.length === 0) return
      const newSession = createSession(resolvedQueue)
      saveSession(newSession)
      setSession(newSession)
    }

    // URL 明确指定了会话：只认那一个，不做别的判断
    if (urlSessionId) {
      initializedRef.current = true
      if (existing && existing.sessionId === urlSessionId) { setSession(existing); return }
      startFresh()
      return
    }

    initializedRef.current = true

    // 未完成的旧会话优先续做——中途退出、切去别的页面再回来，不该从第 1 题重来。
    // 但从「专项入口」（带 type/id）进来时，类型对不上就另开一轮，别把用户按在原地。
    if (existing && existing.items.length > 0 && !isSessionComplete(existing)) {
      const typeCompatible = !urlType
        || existing.items.some(i => i.sourceType === urlType && (!urlId || i.sourceId === urlId))
      if (typeCompatible) {
        setSession(existing)
        setResumedFromPrevious(true)
        return
      }
    }

    startFresh()
  }, [resolvedQueue, urlSessionId, urlType, urlId, waDataLoading, waDataError])

  // Persist session on changes
  useEffect(() => {
    if (session) saveSession(session)
  }, [session])

  // ── Derived state ──
  const currentItem = useMemo(() => {
    if (!session) return null
    return session.items.find(i => i.id === session.currentItemId) || null
  }, [session])

  const completedCount = session?.completedIds?.length || 0
  const totalCount = session?.items?.length || 0
  const remainingCount = totalCount - completedCount
  const sessionComplete = isSessionComplete(session)

  // After returning from wrong-answer retest, advance to next item
  useEffect(() => {
    if (!urlReturnFrom || !session || !urlSessionId) return
    if (urlReturnFrom === 'wrong-answer' && urlSessionId === session.sessionId) {
      // Complete the item specified by urlItemId (must belong to this session)
      if (urlItemId) {
        setSession(prev => completeItem(prev, urlItemId))
      }
      // Clean URL params
      setSearchParams({}, { replace: true })
    }
  }, [urlReturnFrom, urlSessionId, urlItemId, session, setSearchParams])

  // ── Handlers ──

  // ── Wrong answer review state (Phase 6: answer-first) ──
  const [waAnswer, setWaAnswer] = useState('')
  const [waSubmitting, setWaSubmitting] = useState(false)
  const [waError, setWaError] = useState(null)
  const [waAnswered, setWaAnswered] = useState(false)     // 已作答（已提交/已自动判定）
  const [waIsCorrect, setWaIsCorrect] = useState(null)    // 客观题判定结果
  const [waShowReference, setWaShowReference] = useState(false) // 主观题：显示参考答案
  const [aiReviewSummary, setAiReviewSummary] = useState('')
  const [aiReviewLoading, setAiReviewLoading] = useState(false)
  const [aiReviewError, setAiReviewError] = useState('')

  // ── 材料原文（语文/英语阅读题）：缺失时就地补录，否则这题根本做不了 ──
  const [passageEditing, setPassageEditing] = useState(false)
  const [passageDraft, setPassageDraft] = useState('')
  const [passageError, setPassageError] = useState('')
  const [passageCollapsed, setPassageCollapsed] = useState(false)

  // 切换到下一题时清掉上一题遗留的作答/材料编辑状态（否则答案会串题）
  const currentItemId = currentItem?.id
  useEffect(() => {
    setWaAnswer('')
    setWaAnswered(false)
    setWaIsCorrect(null)
    setWaShowReference(false)
    setWaError(null)
    setPassageEditing(false)
    setPassageDraft('')
    setPassageError('')
    setPassageCollapsed(false)
    setShowAnswer(false)
    setFlashAnswer('')
  }, [currentItemId])

  /** 就地补录材料原文：直接写回错题记录，不推进本轮进度 */
  const handleSavePassage = useCallback(() => {
    if (!currentItem || currentItem.sourceType !== 'wrongAnswer') return
    const text = passageDraft.trim()
    if (!text) { setPassageError('材料不能为空'); return }
    if (typeof updateWrongAnswer !== 'function') { setPassageError('保存失败：存储未就绪'); return }
    updateWrongAnswer(currentItem.sourceId, { passageText: text })
    setPassageEditing(false)
    setPassageDraft('')
    setPassageError('')
  }, [currentItem, passageDraft, updateWrongAnswer])

  const handleRate = useCallback((rating) => {
    if (!currentItem || currentItem.sourceType !== 'flashcard') return
    const card = flashcards.find(c => c.id === currentItem.sourceId)
    if (!card) return
    processReview(card.id, rating)
    setSession(prev => completeItem(prev, currentItem.id))
    setShowAnswer(false)
  }, [currentItem, flashcards, processReview])

  /** 步骤1：提交答案（客观题自动判定，主观题显示参考答案） */
  const handleWASubmit = useCallback(() => {
    if (!currentItem || currentItem.sourceType !== 'wrongAnswer') return
    if (!waAnswer.trim()) { setWaError('请先输入你的答案'); return }
    setWaError(null)

    const wa = wrongAnswers.find(w => w.id === currentItem.sourceId)
    if (!wa) { setWaError('错题数据未找到'); return }

    if (isObjectiveQuestion(wa.questionType)) {
      // 客观题：自动判定
      const isCorrect = gradeObjectiveAnswer(wa, waAnswer)
      setWaIsCorrect(isCorrect)
      setWaAnswered(true)
    } else {
      // 主观题：显示参考答案入口
      setWaAnswered(true)
      setWaShowReference(false)
    }
  }, [currentItem, waAnswer, wrongAnswers])

  /** 步骤2（主观题）：查看参考答案 */
  const handleShowReference = useCallback(() => {
    setWaShowReference(true)
  }, [])

  /** 步骤3（主观题）：自评（异步） */
  const handleWASelfAssess = useCallback(async (rating) => {
    if (!currentItem || currentItem.sourceType !== 'wrongAnswer') return
    if (waSubmitting) return
    setWaSubmitting(true)
    setWaError(null)
    try {
      const result = await submitWrongAnswerReview({
        wrongAnswerId: currentItem.sourceId,
        answerText: waAnswer,
        rating,
        reviewedAt: new Date().toISOString(),
        sessionId: session?.sessionId,
        itemId: currentItem.id,
        selfAssessed: true,
      })
      if (result.success) {
        setWaAnswer('')
        setWaAnswered(false)
        setWaIsCorrect(null)
        setWaShowReference(false)
        setSession(prev => completeItem(prev, currentItem.id))
      } else {
        setWaError(result.error || '提交失败')
      }
    } catch (err) {
      setWaError(err.message || '提交异常，请重试')
    } finally {
      setWaSubmitting(false)
    }
  }, [currentItem, waAnswer, waSubmitting, session, submitWrongAnswerReview])

  /**
   * 知识点任务：按下用户显式自评结果推进。
   *
   * 旧实现硬编码 updateBKT(sourceId, true) —— 页面没有任何作答依据就记「学会了」，
   * 掌握度被无条件推高。现在：
   *   'mastered'  → isCorrect = true  → 写 BKT
   *   'notMastered' → isCorrect = false → 写 BKT
   *   'skipped'   → 不写 BKT，只完成本轮项
   * 知识点 id 按明确 id 映射；映射不到或对应多个节点时不写，并在 masterySyncLog 留下原因。
   */
  const handleKnowledgeSelfAssess = useCallback((assessment) => {
    if (!currentItem) return
    const isKnowledge = currentItem.sourceType === 'weakKnowledge' || currentItem.sourceType === 'staleKnowledge'
    if (!isKnowledge) return

    if ((assessment === 'mastered' || assessment === 'notMastered')
      && typeof recordConfirmedAnswer === 'function') {
      recordConfirmedAnswer([{
        source: 'knowledgeReview',
        itemId: currentItem.sourceId,
        // 本轮会话 + 项 id 作为作答轮次：同一轮重复点同一项 eventId 不变
        round: `${session?.sessionId || 'no-session'}:${currentItem.id}`,
        isCorrect: assessment === 'mastered' ? true : assessment === 'notMastered' ? false : null,
        knowledgePointIds: currentItem.knowledgePointIds || [currentItem.sourceId],
      }])
    }

    setSession(prev => completeItem(prev, currentItem.id))
  }, [currentItem, recordConfirmedAnswer, session, setSession])

  /** 步骤3（客观题）：系统判定后评分（异步） */
  const handleWARate = useCallback(async (rating) => {
    if (!currentItem || currentItem.sourceType !== 'wrongAnswer') return
    if (waSubmitting) return
    setWaSubmitting(true)
    setWaError(null)
    try {
      const result = await submitWrongAnswerReview({
        wrongAnswerId: currentItem.sourceId,
        answerText: waAnswer,
        rating,
        reviewedAt: new Date().toISOString(),
        sessionId: session?.sessionId,
        itemId: currentItem.id,
        isCorrect: waIsCorrect,
      })
      if (result.success) {
        setWaAnswer('')
        setWaAnswered(false)
        setWaIsCorrect(null)
        setWaShowReference(false)
        setSession(prev => completeItem(prev, currentItem.id))
      } else {
        setWaError(result.error || '提交失败')
      }
    } catch (err) {
      setWaError(err.message || '提交异常，请重试')
    } finally {
      setWaSubmitting(false)
    }
  }, [currentItem, waAnswer, waIsCorrect, waSubmitting, session, submitWrongAnswerReview])

  const handlePause = useCallback(() => {
    navigate('/dashboard')
  }, [navigate])

  // ── Stats for completion ──
  const sessionStats = useMemo(() => {
    return { completed: completedCount, remaining: remainingCount, total: totalCount }
  }, [completedCount, remainingCount, totalCount])

  const aiReviewContext = useMemo(() => {
    const completedItems = (session?.items || []).filter(item => session?.completedIds?.includes(item.id))
    const sourceTypes = completedItems.reduce((counts, item) => {
      counts[item.sourceType] = (counts[item.sourceType] || 0) + 1
      return counts
    }, {})
    const topicNames = completedItems.flatMap(item => {
      const ids = item.knowledgePointIds || (['weakKnowledge', 'staleKnowledge'].includes(item.sourceType) ? [item.sourceId] : [])
      return ids.map(id => graphNodes.find(node => String(node.id) === String(id))?.label).filter(Boolean)
    })
    return {
      completed: completedItems.length,
      total: totalCount,
      sourceTypes,
      topics: [...new Set(topicNames)].slice(0, 12),
    }
  }, [session, graphNodes, totalCount])

  const handleAiReviewSummary = async () => {
    if (aiReviewLoading || aiReviewContext.completed === 0) return
    setAiReviewLoading(true)
    setAiReviewError('')
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const result = await aiClient.quiz({
        context: JSON.stringify(aiReviewContext),
        question: '请根据这轮复习的汇总数据，给出 120 字以内的复习回顾和一条下一步建议。只讨论数据明确支持的内容；不要臆测答题正确率、用户掌握程度或题目错因。若信息有限，请直接说明。',
      })
      if (!result?.answer) throw new Error(result?.error || 'AI 没有返回复习总结')
      setAiReviewSummary(result.answer)
    } catch (err) {
      setAiReviewError(err.message || '生成失败，请稍后重试')
    } finally {
      setAiReviewLoading(false)
    }
  }

  // ── Render ──

  // 加载态与错误态必须排在「没有队列」之前（ST-P1-07）。
  // 原先 totalCount 先判空就 return，而 session 还没初始化、session 又依赖加载完成，
  // 于是加载期间会先闪一次「今天的复习已经完成」的空态；加载被拖慢时用户/测试
  // 看到的就是错误的空态而不是加载态。空态只在「确实加载完了且真的没有内容」时成立。
  if (waDataLoading) {
    return <div className="p-8 text-center text-sm text-gray-500">正在加载复习数据…</div>
  }

  if (waDataError) {
    return (
      <div role="alert" className="mx-auto mt-10 max-w-lg rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm text-red-700">{waDataError}</p>
        <button onClick={() => {
          setWaDataLoading(true)
          setWaDataError(null)
          loadDueWrongAnswersFromDB().then(() => setWaDataLoading(false)).catch(error => {
            setWaDataError(error?.message || '加载到期错题失败')
            setWaDataLoading(false)
          })
        }} className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm text-white">
          重试加载
        </button>
      </div>
    )
  }

  // No queue at all
  if (totalCount === 0 && !sessionComplete) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        {shouldShowPageGuide('review') && (
          <PageGuide title="今日复习页面" description="系统自动聚合所有待复习内容，一次只专注一项"
            steps={['专注当前任务', '诚实评分', '自动进入下一项']}
            onDismiss={() => dismissPageGuide('review')} />
        )}
        <GuidedEmptyState title="今天的复习已经完成"
          description="没有到期内容。可以录入一道新错题，或整理一篇新笔记。"
          primaryAction={{ label: '扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
          secondaryAction={{ label: '新建笔记', onClick: () => navigate('/notes?action=new') }} />
      </div>
    )
  }

  // Session complete summary
  if (sessionComplete) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl border border-green-200 p-8 text-center">
          <CuteIcon name="checkCircle" size={48} className="text-green-500 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-gray-800 mb-4">本轮复习完成</h2>
          <div className="mb-6">
            <p className="text-2xl font-bold text-green-600">{sessionStats.completed}</p>
            <p className="text-xs text-gray-500">已完成 / 共 {sessionStats.total} 项</p>
          </div>
          <div className="mb-6 rounded-xl border border-violet-100 bg-violet-50/70 p-4 text-left">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-violet-900">AI 复习回顾</p>
                <p className="text-xs text-gray-500 mt-1">按需生成，只发送复习类型和知识点汇总，不发送题目正文或你的答案。</p>
              </div>
              <button onClick={handleAiReviewSummary} disabled={aiReviewLoading || aiReviewContext.completed === 0}
                className="px-3 py-2 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 disabled:opacity-50">
                {aiReviewLoading ? '生成中…' : aiReviewSummary ? '重新生成' : '生成本轮总结'}
              </button>
            </div>
            {aiReviewError && <p role="alert" className="text-sm text-rose-600 mt-3">{aiReviewError}</p>}
            {aiReviewSummary && <p className="text-sm text-gray-700 leading-6 whitespace-pre-wrap mt-3">{aiReviewSummary}</p>}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button onClick={() => { clearSession(); navigate('/dashboard') }}
              className="px-5 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-colors text-sm">
              返回今日学习
            </button>
            <button onClick={() => { clearSession(); navigate('/notes?action=new') }}
              className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors text-sm">
              继续整理新知识
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Session not yet initialized
  if (!session || !currentItem) {
    return (
      <div className="p-8 max-w-xl mx-auto text-center">
        <p className="text-gray-500 text-sm">正在准备复习...</p>
      </div>
    )
  }

  // Wrong answer → Phase 6: answer-before-reveal flow
  if (currentItem.sourceType === 'wrongAnswer') {
    const wa = wrongAnswers.find(w => w.id === currentItem.sourceId)
    const isObjective = isObjectiveQuestion(wa?.questionType)

    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm text-gray-400">错题订正</p>
            <span className="text-xs text-gray-400">第 {completedCount + 1} / {totalCount} 项</span>
          </div>
          {resumedFromPrevious && (
            <p className="text-[11px] text-primary/80 mb-2">已接着上次的进度继续，没有从头开始</p>
          )}

          {/* 材料原文：语文/英语阅读题没有材料就等于没有题目 */}
          {passageEditing ? (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50/50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                <p className="text-xs font-semibold text-amber-900">材料原文</p>
                <p className="text-[11px] text-amber-700">贴短文/文言文原文，保存后这题以后都能正常做了</p>
              </div>
              <textarea value={passageDraft} onChange={e => setPassageDraft(e.target.value)} rows={7} autoFocus
                placeholder="把这道题要读的原文贴在这里…"
                className="w-full px-3 py-2 border border-amber-200 rounded-lg text-sm leading-6 bg-white focus:outline-none focus:ring-2 focus:ring-amber-300/50 resize-y" />
              {passageError && <p role="alert" className="text-xs text-red-600 mt-1">{passageError}</p>}
              <div className="mt-2 flex items-center gap-2">
                <button onClick={handleSavePassage}
                  className="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-medium hover:bg-amber-700 transition-colors">
                  保存材料
                </button>
                <button onClick={() => { setPassageEditing(false); setPassageDraft(''); setPassageError('') }}
                  className="px-3 py-1.5 bg-white text-gray-600 border border-gray-200 rounded-lg text-xs hover:bg-gray-50 transition-colors">
                  取消
                </button>
              </div>
            </div>
          ) : wa?.passageText ? (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/60 overflow-hidden">
              <button onClick={() => setPassageCollapsed(v => !v)}
                className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-amber-100/50 transition-colors">
                <span className="text-xs font-semibold text-amber-900">材料原文 · {wa.passageText.length} 字</span>
                <span className="text-[11px] text-amber-700">{passageCollapsed ? '展开 ▾' : '收起 ▴'}</span>
              </button>
              {!passageCollapsed && (
                <>
                  <p className="px-3 pb-2 text-sm text-amber-950 whitespace-pre-wrap leading-7 max-h-80 overflow-y-auto">
                    {wa.passageText}
                  </p>
                  <div className="px-3 pb-2 text-right">
                    <button onClick={() => { setPassageDraft(wa.passageText); setPassageEditing(true); setPassageError('') }}
                      className="text-[11px] text-amber-700 hover:underline">
                      修正材料
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : needsPassage(wa) ? (
            <div className="mb-4 rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3">
              <p className="text-xs text-amber-900 mb-1.5">
                这题缺材料原文——语文/英语阅读题没有原文，光看题目没法作答。
              </p>
              <button onClick={() => { setPassageDraft(''); setPassageEditing(true); setPassageError('') }}
                className="px-3 py-1.5 bg-white text-amber-800 border border-amber-300 rounded-lg text-xs font-medium hover:bg-amber-100 transition-colors">
                补录材料原文
              </button>
            </div>
          ) : null}

          <p className="text-base font-semibold text-gray-800 mb-4">{wa?.questionText || currentItem.title}</p>

          {/* 选项（选择题）— 作答前不标识正确答案 */}
          {!waAnswered && wa?.options?.length > 0 && (
            <div className="space-y-2 mb-4">
              {wa.options.map((opt, i) => (
                <div key={i} className="px-4 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-700">
                  {opt}
                </div>
              ))}
            </div>
          )}

          {/* 答案输入 */}
          <textarea value={waAnswer} onChange={e => setWaAnswer(e.target.value)}
            disabled={waAnswered}
            placeholder="写下你的答案..."
            rows={3}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none mb-4 disabled:bg-gray-50"
          />
          {waError && <p className="text-xs text-red-500 mb-3">{waError}</p>}

          {/* ── 步骤1：提交答案（客观题 & 主观题共用） ── */}
          {!waAnswered && (
            <button onClick={handleWASubmit} disabled={waSubmitting}
              className="w-full py-2.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 mb-3">
              提交答案
            </button>
          )}

          {/* ── 步骤2：客观题 — 自动判定结果 ── */}
          {waAnswered && isObjective && (
            <>
              <div className={`p-3 rounded-lg mb-4 ${waIsCorrect ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                <p className="text-sm font-medium mb-1 inline-flex items-center gap-1.5">
                  {waIsCorrect ? <><CuteIcon name="checkCircle" size={16} className="text-green-600" />回答正确</> : <><CuteIcon name="warning" size={16} className="text-red-600" />回答错误</>}
                </p>
                <p className="text-xs text-gray-500 mb-1">你的答案：{waAnswer}</p>
                <p className="text-xs text-gray-500">正确答案：{wa?.correctAnswer || '无'}</p>
              </div>
              {wa?.explanation && (
                <div className="bg-blue-50 rounded-xl p-4 mb-4">
                  <p className="text-sm font-medium text-blue-800 mb-1 inline-flex items-center gap-1.5"><CuteIcon name="book" size={15} />解析</p>
                  <p className="text-sm text-blue-700">{wa.explanation}</p>
                </div>
              )}
              <p className="text-sm font-medium text-gray-700 mb-3 text-center">这道题你答得怎么样？</p>
              {waIsCorrect ? (
                /* 正确 → 选择 hard/good/easy */
                <div className="grid grid-cols-3 gap-2">
                  <button onClick={() => handleWARate('hard')} disabled={waSubmitting}
                    className="px-4 py-2.5 bg-amber-500 text-white rounded-lg text-sm font-medium hover:bg-amber-600 transition-colors disabled:opacity-50">
                    有点难
                  </button>
                  <button onClick={() => handleWARate('good')} disabled={waSubmitting}
                    className="px-4 py-2.5 bg-green-500 text-white rounded-lg text-sm font-medium hover:bg-green-600 transition-colors disabled:opacity-50">
                    良好
                  </button>
                  <button onClick={() => handleWARate('easy')} disabled={waSubmitting}
                    className="px-4 py-2.5 bg-blue-500 text-white rounded-lg text-sm font-medium hover:bg-blue-600 transition-colors disabled:opacity-50">
                    简单
                  </button>
                </div>
              ) : (
                /* 错误 → 自动映射为 again */
                <div className="text-center">
                  <button onClick={() => handleWARate('again')} disabled={waSubmitting}
                    className="px-6 py-2.5 bg-red-500 text-white rounded-lg text-sm font-medium hover:bg-red-600 transition-colors disabled:opacity-50">
                    没记住，再来一次
                  </button>
                </div>
              )}
            </>
          )}

          {/* ── 步骤2→3：主观题 — 先查看参考答案，再自评 ── */}
          {waAnswered && !isObjective && (
            <>
              {!waShowReference ? (
                <button onClick={handleShowReference}
                  className="w-full py-2.5 bg-gradient-to-r from-indigo-500 to-purple-500 text-white rounded-lg text-sm font-medium hover:from-indigo-600 hover:to-purple-600 transition-colors mb-3">
                  <span className="inline-flex items-center gap-1.5"><CuteIcon name="eye" size={16} />查看参考答案</span>
                </button>
              ) : (
                <>
                  <div className="mb-4 p-3 bg-green-50 rounded-lg border border-green-200">
                    <p className="text-xs text-gray-500 mb-1">参考答案</p>
                    <p className="text-sm text-green-800">{wa?.correctAnswer || '无'}</p>
                  </div>
                  {wa?.explanation && (
                    <div className="bg-blue-50 rounded-xl p-4 mb-4">
                      <p className="text-sm font-medium text-blue-800 mb-1 inline-flex items-center gap-1.5"><CuteIcon name="book" size={15} />解析</p>
                      <p className="text-sm text-blue-700">{wa.explanation}</p>
                    </div>
                  )}
                  <p className="text-sm font-medium text-gray-700 mb-3 text-center">你的答案与参考答案相比如何？</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => handleWASelfAssess('again')} disabled={waSubmitting}
                      className="px-4 py-2.5 bg-red-500 text-white rounded-lg text-sm font-medium hover:bg-red-600 transition-colors disabled:opacity-50">
                      不会/差距大
                    </button>
                    <button onClick={() => handleWASelfAssess('hard')} disabled={waSubmitting}
                      className="px-4 py-2.5 bg-amber-500 text-white rounded-lg text-sm font-medium hover:bg-amber-600 transition-colors disabled:opacity-50">
                      较难/部分正确
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <button onClick={() => handleWASelfAssess('good')} disabled={waSubmitting}
                      className="px-4 py-2.5 bg-green-500 text-white rounded-lg text-sm font-medium hover:bg-green-600 transition-colors disabled:opacity-50">
                      基本正确
                    </button>
                    <button onClick={() => handleWASelfAssess('easy')} disabled={waSubmitting}
                      className="px-4 py-2.5 bg-blue-500 text-white rounded-lg text-sm font-medium hover:bg-blue-600 transition-colors disabled:opacity-50">
                      完全掌握
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          <div className="mt-3 text-center">
            <button onClick={handlePause} className="text-xs text-gray-400 hover:text-gray-600">暂停</button>
          </div>
        </div>
      </div>
    )
  }

  // Knowledge task
  if (currentItem.sourceType === 'weakKnowledge' || currentItem.sourceType === 'staleKnowledge') {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-500">第 {completedCount + 1} / {totalCount} 项</span>
            <button onClick={handlePause} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
          </div>
          <h2 className="text-lg font-bold text-gray-800 mb-1">{currentItem.title}</h2>
          <div className="mb-4">
            <WhyRecommended
              reasonKey={currentItem.sourceType === 'staleKnowledge' ? 'staleKnowledge' : 'lowMastery'}
              detail={currentItem.reason || '掌握度偏低或长期未复习'} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => navigate(`/notes?action=new&node=${currentItem.sourceId}`)}
              className="px-4 py-2 bg-indigo-50 text-indigo-700 rounded-lg text-sm font-medium hover:bg-indigo-100 transition-colors">
              新建相关笔记
            </button>
            <button onClick={() => navigate(`/wrong-answers?node=${currentItem.sourceId}`)}
              className="px-4 py-2 bg-rose-50 text-rose-700 rounded-lg text-sm font-medium hover:bg-rose-100 transition-colors">
              查看相关错题
            </button>
          </div>

          {/* 自评入口：这一页没有作答记录，掌握度只能由用户显式声明，不猜 */}
          <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50/70 p-4">
            <p className="text-sm font-medium text-gray-700 mb-1">这个知识点你现在掌握了吗？</p>
            <p className="text-xs text-gray-500 mb-3">
              只有你明确选择「已掌握」或「未掌握」才会记录掌握度；选「跳过」不改变掌握度。
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => handleKnowledgeSelfAssess('mastered')}
                className="px-3 py-2.5 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors">
                <span className="inline-flex items-center gap-1.5"><CuteIcon name="checkCircle" size={15} />已掌握</span>
              </button>
              <button onClick={() => handleKnowledgeSelfAssess('notMastered')}
                className="px-3 py-2.5 bg-rose-600 text-white rounded-lg text-sm font-medium hover:bg-rose-700 transition-colors">
                <span className="inline-flex items-center gap-1.5"><CuteIcon name="warning" size={15} />未掌握</span>
              </button>
              <button onClick={() => handleKnowledgeSelfAssess('skipped')}
                className="px-3 py-2.5 bg-white text-gray-600 border border-gray-200 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors">
                跳过
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Flashcard
  if (currentItem.sourceType === 'flashcard') {
    const card = flashcards.find(c => c.id === currentItem.sourceId)
    if (!card) {
      return (
        <div className="p-8 max-w-xl mx-auto text-center">
          <p className="text-gray-500">闪卡数据未找到</p>
          <button onClick={() => navigate('/dashboard')} className="mt-4 text-primary hover:underline">返回今日学习</button>
        </div>
      )
    }

    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
          {/* Progress header */}
          <div className="flex items-center justify-between mb-6">
            <span className="text-xs text-gray-500">第 {completedCount + 1} / {totalCount} 项</span>
            <div className="flex items-center gap-2">
              <WhyRecommended reasonKey={currentItem.reason?.includes('逾期') ? 'overdue' : 'dueToday'} detail={currentItem.reason} />
              <button onClick={handlePause} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
            </div>
          </div>

          {/* Card front */}
          <div className="mb-6">
            <p className="text-xs text-gray-400 font-medium mb-2">题目</p>
            <p className="text-lg text-gray-800 leading-relaxed">{card.front}</p>
          </div>

          {/* Self-answer area */}
          {!showAnswer && (
            <div className="mb-6">
              <p className="text-xs text-gray-400 font-medium mb-2">你的回答</p>
              <textarea autoFocus value={flashAnswer} onChange={(e) => setFlashAnswer(e.target.value)}
                placeholder="先自己想想答案..." rows={3}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setShowAnswer(true) } }} />
              <div className="flex justify-end mt-2">
                <button onClick={() => setShowAnswer(true)}
                  className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
                  查看答案
                </button>
              </div>
            </div>
          )}

          {/* Card back & 3-tier rating */}
          {showAnswer && (
            <>
              {flashAnswer.trim() && (
                <div className="mb-3 p-3 bg-indigo-50/60 rounded-xl border border-indigo-100">
                  <p className="text-xs text-indigo-500 font-medium mb-1">你的回答</p>
                  <p className="text-sm text-indigo-900 leading-relaxed whitespace-pre-wrap">{flashAnswer.trim()}</p>
                </div>
              )}
              <div className="mb-6 p-4 bg-gray-50 rounded-xl border border-gray-100">
                <p className="text-xs text-gray-400 font-medium mb-2">答案</p>
                <p className="text-base text-gray-800 leading-relaxed">{card.back}</p>
              </div>
              {card.explanation && (
                <div className="mb-4 p-3 bg-blue-50 rounded-lg border border-blue-100">
                  <p className="text-xs text-blue-500 font-medium mb-1">解析</p>
                  <p className="text-sm text-gray-600">{card.explanation}</p>
                </div>
              )}
              <p className="text-xs text-gray-500 mb-3">这次答得怎么样？</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { rating: 1, label: '没记住', color: 'border-red-200 hover:bg-red-50 text-red-700', kbd: '1' },
                  { rating: 2, label: '有点模糊', color: 'border-orange-200 hover:bg-orange-50 text-orange-700', kbd: '2' },
                  { rating: 3, label: '记住了', color: 'border-green-200 hover:bg-green-50 text-green-700', kbd: '3' },
                ].map(btn => (
                  <button key={btn.rating} onClick={() => handleRate(btn.rating)}
                    className={`px-4 py-3 rounded-xl border text-sm font-medium transition-colors ${btn.color} text-center`}>
                    <p className="font-semibold">{btn.label}</p>
                    <p className="text-xs text-gray-400 mt-1 opacity-60">快捷键 {btn.kbd}</p>
                  </button>
                ))}
              </div>
              <div className="mt-4 text-center">
                <button onClick={handlePause}
                  className="text-xs text-gray-400 hover:text-gray-600 transition-colors">
                  暂停本轮
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  // Fallback
  return (
    <div className="p-8 max-w-xl mx-auto">
      <GuidedEmptyState title="今天的复习已经完成"
        description="没有到期内容。可以录入一道新错题，或整理一篇新笔记。"
        primaryAction={{ label: '扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
        secondaryAction={{ label: '新建笔记', onClick: () => navigate('/notes?action=new') }} />
    </div>
  )
}
