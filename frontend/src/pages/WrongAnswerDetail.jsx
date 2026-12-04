import { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { formatDate } from '../utils/format.js'
import CuteIcon from '../components/CuteIcon.jsx'
// 按图标子路径导入（桶导入冷加载 ≈900ms，见 Dashboard.jsx 同处说明）
import { CheckCircle } from '@phosphor-icons/react/dist/icons/CheckCircle'
import { ArrowRight } from '@phosphor-icons/react/dist/icons/ArrowRight'
import { verdictOf, SCORE_BANDS } from '../domain/scoring.js'

// ─── Constants ────────────────────────────────────────────────

// 存 CuteIcon 名而非 emoji——与 components/review/ReviewQueueItem.jsx 的既有惯例一致。
const SUBJECT_ICONS = {
  语文: 'subjectChinese', 数学: 'subjectMath', 英语: 'subjectEnglish', 物理: 'subjectPhysics',
  化学: 'subjectChemistry', 生物: 'subjectBiology', 历史: 'subjectHistory', 地理: 'subjectGeography',
  道法: 'subjectPolitics', 其他: 'subjectOther',
}

const TYPE_LABELS = {
  choice: '选择题',
  fill: '填空题',
  essay: '解答题',
}

const ERROR_TYPES = [
  { key: 'concept', label: '概念不清' },
  { key: 'calculation', label: '计算失误' },
  { key: 'reading', label: '审题错误' },
  { key: 'forgetting', label: '遗忘' },
  { key: 'method', label: '方法选择错误' },
  { key: 'careless', label: '粗心/书写错误' },
]

// ─── Main Component ───────────────────────────────────────────

export default function WrongAnswerDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const toast = useToast()

  const retestSessionId = searchParams.get('sessionId')
  const retestItemId = searchParams.get('itemId')
  const retestReturnTo = searchParams.get('returnTo')

  // Store — 所有 Hook 必须在此处完成，在条件 return 之前
  const storeWA = useStore(s => s.wrongAnswers.find(w => w.id === id))
  const loadWrongAnswerById = useStore(s => s.loadWrongAnswerById)
  const [wrongAnswer, setWrongAnswer] = useState(storeWA)
  const [dbLoading, setDbLoading] = useState(!storeWA)
  const [dbError, setDbError] = useState(null)

  // 材料原文（语文/英语阅读题）：缺失时就地补录，已有则可修正
  const [passageEditing, setPassageEditing] = useState(false)
  const [passageDraft, setPassageDraft] = useState('')
  const [passageCollapsed, setPassageCollapsed] = useState(false)

  // Fallback: load from Dexie when not in limited store array
  useEffect(() => {
    let cancelled = false
    if (storeWA) {
      setWrongAnswer(storeWA)
      setDbLoading(false)
      setDbError(null)
    } else if (id && typeof loadWrongAnswerById === 'function') {
      setDbLoading(true)
      loadWrongAnswerById(id).then(record => {
        if (cancelled) return
        if (record) setWrongAnswer(record)
        setDbLoading(false)
      }).catch(err => {
        if (cancelled) return
        console.warn('[WA Detail] 加载失败:', err)
        setDbError(err.message || '加载失败')
        setDbLoading(false)
      })
    } else {
      setDbLoading(false)
    }
    return () => { cancelled = true }
  }, [id, storeWA])

  const updateWrongAnswer = useStore(s => s.updateWrongAnswer)
  const deleteWrongAnswer = useStore(s => s.deleteWrongAnswer)
  const recordReattempt = useStore(s => s.recordReattempt)
  const graphNodes = useStore(s => s.graphNodes) || []

  // ── Stage 2: 完成订正 ──
  const [step2Answer, setStep2Answer] = useState('')
  const [step2Revealed, setStep2Revealed] = useState(false)
  const [showExplanation, setShowExplanation] = useState(false)
  const [correctionText, setCorrectionText] = useState('')
  const [selectedErrorType, setSelectedErrorType] = useState('')
  const [selectedKpIds, setSelectedKpIds] = useState([])
  const [kpSearch, setKpSearch] = useState('')
  const [newKpName, setNewKpName] = useState('')

  // ── Stage control ──
  const [stage, setStage] = useState('confirm')
  // 手动调整 AI 评分（AI 评分有波动，用户应能覆盖）
  const [showScoreEdit, setShowScoreEdit] = useState(false)
  // 精确评分（多轮投票）进行中
  const [regrading, setRegrading] = useState(false)

  // ── Leave protection ──
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [pendingLeave, setPendingLeave] = useState(null)
  const [pendingNav, setPendingNav] = useState(null)
  const hasUnsavedCorrection = correctionText !== (wrongAnswer?.correctionText || '')

  useEffect(() => {
    if (!hasUnsavedCorrection) return
    const handler = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [hasUnsavedCorrection])

  const handleNavWithCheck = useCallback((path) => {
    if (hasUnsavedCorrection) {
      setPendingLeave(true)
      setPendingNav(path)
    } else {
      navigate(path)
    }
  }, [hasUnsavedCorrection, navigate])

  // ── Init from data ──
  useEffect(() => {
    if (!wrongAnswer) return
    setCorrectionText(wrongAnswer.correctionText || '')
    setSelectedErrorType(wrongAnswer.errorType || '')
    setSelectedKpIds(wrongAnswer.knowledgePointIds || [])
  }, [wrongAnswer?.id])

  // ── Knowledge point helpers ──
  const toggleKpId = (nodeId) => {
    setSelectedKpIds(prev =>
      prev.includes(nodeId) ? prev.filter(id => id !== nodeId) : [...prev, nodeId]
    )
  }

  const handleCreateKp = () => {
    if (!newKpName.trim()) return
    const addNode = useStore.getState?.().addGraphNode
    if (addNode) {
      const id = `kp-${Date.now()}`
      addNode({ id, label: newKpName.trim() })
      setSelectedKpIds(prev => [...prev, id])
      setNewKpName('')
      toast.success('知识点已创建')
    }
  }

  // ── Re-answer ──
  const handleSubmitAnswer = () => {
    if (!step2Answer.trim() || !wrongAnswer) return
    const isCorrect = step2Answer.trim().toLowerCase() === (wrongAnswer.correctAnswer || '').toLowerCase()
    recordReattempt(wrongAnswer.id, {
      studentAnswer: step2Answer.trim(),
      isCorrect,
      timeTaken: 0,
      usedHint: false,
    })
    setStep2Revealed(true)
    if (isCorrect) toast.success('回答正确！')
    else toast.error('回答错误')
  }

  const handleChoiceSelect = (option) => {
    if (step2Revealed || !wrongAnswer) return
    const isCorrect = option.trim().toLowerCase() === (wrongAnswer.correctAnswer || '').trim().toLowerCase()
    recordReattempt(wrongAnswer.id, {
      studentAnswer: option,
      isCorrect,
      timeTaken: 0,
      usedHint: false,
    })
    setStep2Answer(option)
    setStep2Revealed(true)
    if (isCorrect) toast.success('回答正确！')
    else toast.error('回答错误')
  }

  // ── Save correction (stage 2 → stage 3) ──
  const handleSaveCorrection = () => {
    if (!wrongAnswer) return
    updateWrongAnswer(wrongAnswer.id, {
      correctionText,
      errorType: selectedErrorType || null,
      knowledgePointIds: selectedKpIds,
    })
    toast.success('订正已保存')
    setStage('join')
  }

  /** 保存材料原文：语文/英语阅读题没有材料，复习时根本没法作答 */
  const handleSavePassage = () => {
    if (!wrongAnswer) return
    const text = passageDraft.trim()
    if (!text) { toast.info('材料不能为空'); return }
    updateWrongAnswer(wrongAnswer.id, { passageText: text })
    setPassageEditing(false)
    setPassageDraft('')
    toast.success('材料原文已保存')
  }

  // ── 手动覆盖 AI 评分（AI 评分约 ±1 分波动，用户可据老师判分修正）──
  const handleScoreOverride = (newScore) => {
    if (!wrongAnswer || !wrongAnswer.maxScore) return
    const ratio = newScore / wrongAnswer.maxScore
    const verdict = verdictOf(ratio)
    updateWrongAnswer(wrongAnswer.id, {
      score: newScore,
      verdict,
      isCorrect: ratio >= SCORE_BANDS.PARTIAL,
    })
    setShowScoreEdit(false)
    toast.success(`评分已调整为 ${newScore} / ${wrongAnswer.maxScore} 分`)
  }

  /** 精确评分：同一道题跑多轮投票，降低判定波动（重要题目用） */
  const handlePreciseRegrade = async () => {
    if (!wrongAnswer || !(wrongAnswer.scorePoints || []).length) {
      toast.warning('该题没有得分点信息，无法精确评分')
      return
    }
    setRegrading(true)
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const resp = await aiClient.regrade({
        subject: wrongAnswer.subject,
        questionText: wrongAnswer.questionText,
        passageText: wrongAnswer.passageText || '',
        studentAnswer: wrongAnswer.studentAnswer,
        correctAnswer: wrongAnswer.correctAnswer,
        scorePoints: wrongAnswer.scorePoints,
        maxScore: wrongAnswer.maxScore,
      })
      const r = resp?.data
      if (!r || !Array.isArray(r.scorePoints)) throw new Error('返回数据异常')
      updateWrongAnswer(wrongAnswer.id, {
        scorePoints: r.scorePoints,
        score: r.score,
        verdict: r.verdict,
        isCorrect: r.isCorrect,
      })
      toast.success(`精确评分完成：${r.rounds} 轮投票，${r.unanimousPoints}/${r.scorePoints.length} 个得分点判定一致 → ${r.score}/${r.maxScore} 分`)
    } catch (err) {
      toast.error(`精确评分失败：${err.message}`)
    } finally {
      setRegrading(false)
    }
  }

  // ── Join review (stage 3 → done) ──
  const handleJoinReview = () => {
    if (!wrongAnswer) return
    updateWrongAnswer(wrongAnswer.id, { reviewed: true })
    toast.success('已加入复习')
    setStage('done')
  }

  // ── Recommendations (top 3 nodes by match) ──
  // ALL hooks above — NOW safe to conditionally return below
  const kpRecommendations = useMemo(() => {
    if (selectedKpIds.length > 0) return []
    return graphNodes.slice(0, 3)
  }, [graphNodes, selectedKpIds])

  // ── 数据库加载中 ──
  if (dbLoading) {
    return (
      <div className="p-6 max-w-2xl mx-auto text-center py-20">
        <p className="text-5xl mb-4 animate-pulse">⏳</p>
        <p className="text-lg text-gray-500 font-medium mb-2">加载中...</p>
      </div>
    )
  }

  // ── 数据库失败 ──
  if (dbError) {
    return (
      <div className="p-6 max-w-2xl mx-auto text-center py-20">
        <p className="text-5xl mb-4">⚠️</p>
        <p className="text-lg text-orange-600 font-medium mb-2">加载失败</p>
        <p className="text-sm text-gray-400 mb-6">{dbError}</p>
        <button onClick={() => { setDbError(null); setDbLoading(true); loadWrongAnswerById(id).then(r => { if (r) setWrongAnswer(r); setDbLoading(false) }).catch(e => { setDbError(e.message); setDbLoading(false) }) }}
          className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90">
          重试
        </button>
      </div>
    )
  }

  // ── 数据库明确返回 null（不存在）──
  if (!wrongAnswer) {
    return (
      <div className="p-6 max-w-2xl mx-auto text-center py-20">
        <p className="text-5xl mb-4">🔍</p>
        <p className="text-lg text-gray-600 font-medium mb-2">错题未找到</p>
        <p className="text-sm text-gray-400 mb-6">该错题可能已被删除，或 ID 不正确</p>
        <button onClick={() => navigate('/wrong-answers')}
          className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90">
          返回错题库
        </button>
      </div>
    )
  }

  // ═══════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6 pb-10">
      {/* ── Back ── */}
      <button onClick={() => handleNavWithCheck('/wrong-answers')}
        className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors">
        ← 返回错题库
      </button>

      {/* ── Header ── */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-center flex-wrap gap-3 mb-3">
          <span className="text-2xl"><CuteIcon name={SUBJECT_ICONS[wrongAnswer.subject] || 'subjectOther'} size={22} /></span>
          <h1 className="text-xl font-bold text-gray-800">{wrongAnswer.subject || '未分类'}</h1>
          <span className="text-sm px-3 py-1 rounded-full bg-gray-100 text-gray-600">
            {TYPE_LABELS[wrongAnswer.questionType] || '未知题型'}
          </span>
          {wrongAnswer.reviewed && (
            <span className="text-sm px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">
              已复习
            </span>
          )}
        </div>
        {/* 更多信息（折叠） */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-400">
          {wrongAnswer.sourceName && <span className="inline-flex items-center gap-1"><CuteIcon name="file" size={13} />{wrongAnswer.sourceName}</span>}
          {wrongAnswer.sourceDate && <span className="inline-flex items-center gap-1"><CuteIcon name="calendar" size={13} />{formatDate(wrongAnswer.sourceDate)}</span>}
          {wrongAnswer.pageNumber != null && <span className="inline-flex items-center gap-1"><CuteIcon name="file" size={13} />第 {wrongAnswer.pageNumber} 页</span>}
          {wrongAnswer.questionNumber != null && <span># {wrongAnswer.questionNumber} 题</span>}
          <span className="ml-auto">录入于 {formatDate(wrongAnswer.createdAt)}</span>
        </div>
      </div>

      {/* ════════════════════════════════════════════════ */}
      {/* STAGE 1：录入题目 */}
      {/* ════════════════════════════════════════════════ */}
      {(stage === 'confirm' || stage === 'correct' || stage === 'join') && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center gap-3 mb-4">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-primary text-white text-sm font-bold">1</span>
            <h2 className="text-base font-semibold text-gray-800">录入题目</h2>
            {stage !== 'confirm' && <span className="text-xs text-green-600">✓ 已确认</span>}
          </div>

          {/* 材料原文：语文/英语阅读题必备，没有材料这题就复习不了 */}
          {passageEditing ? (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50/50 p-3">
              <p className="text-xs font-semibold text-amber-900 mb-1.5">材料原文</p>
              <textarea value={passageDraft} onChange={e => setPassageDraft(e.target.value)} rows={7} autoFocus
                placeholder="把这道题要读的短文/文言文原文贴在这里…"
                className="w-full px-3 py-2 border border-amber-200 rounded-lg text-sm leading-6 bg-white focus:outline-none focus:ring-2 focus:ring-amber-300/50 resize-y" />
              <div className="mt-2 flex items-center gap-2">
                <button onClick={handleSavePassage}
                  className="px-3 py-1.5 bg-amber-600 text-white rounded-lg text-xs font-medium hover:bg-amber-700 transition-colors">
                  保存材料
                </button>
                <button onClick={() => { setPassageEditing(false); setPassageDraft('') }}
                  className="px-3 py-1.5 bg-white text-gray-600 border border-gray-200 rounded-lg text-xs hover:bg-gray-50 transition-colors">
                  取消
                </button>
              </div>
            </div>
          ) : wrongAnswer.passageText ? (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/60 overflow-hidden">
              <button onClick={() => setPassageCollapsed(v => !v)}
                className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-amber-100/50 transition-colors">
                <span className="text-xs font-semibold text-amber-900">材料原文 · {wrongAnswer.passageText.length} 字</span>
                <span className="text-[11px] text-amber-700">{passageCollapsed ? '展开 ▾' : '收起 ▴'}</span>
              </button>
              {!passageCollapsed && (
                <>
                  <p className="px-3 pb-2 text-sm text-amber-950 whitespace-pre-wrap leading-7 max-h-96 overflow-y-auto">
                    {wrongAnswer.passageText}
                  </p>
                  <div className="px-3 pb-2 text-right">
                    <button onClick={() => { setPassageDraft(wrongAnswer.passageText); setPassageEditing(true) }}
                      className="text-[11px] text-amber-700 hover:underline">修正材料</button>
                  </div>
                </>
              )}
            </div>
          ) : /语文|英语/.test(wrongAnswer.subject || '') ? (
            <div className="mb-4 rounded-xl border border-dashed border-amber-300 bg-amber-50/40 p-3">
              <p className="text-xs text-amber-900 mb-1.5">
                这题没存材料原文。语文/英语阅读题缺了原文，复习时只有题目就没法做。
              </p>
              <button onClick={() => { setPassageDraft(''); setPassageEditing(true) }}
                className="px-3 py-1.5 bg-white text-amber-800 border border-amber-300 rounded-lg text-xs font-medium hover:bg-amber-100 transition-colors">
                补录材料原文
              </button>
            </div>
          ) : null}

          <div className="mb-4">
            <p className="text-gray-800 leading-relaxed whitespace-pre-wrap">{wrongAnswer.questionText || '(无题目内容)'}</p>
          </div>

          {wrongAnswer.questionType === 'choice' && wrongAnswer.options?.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-4">
              {wrongAnswer.options.map((opt, i) => (
                <span key={i} className={`text-sm px-3 py-1.5 rounded-lg border ${
                  opt.includes(wrongAnswer.correctAnswer) ? 'border-green-300 bg-green-50 text-green-700'
                  : opt.includes(wrongAnswer.studentAnswer) && !wrongAnswer.isCorrect ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-gray-200 bg-gray-50 text-gray-600'
                }`}>{opt}</span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 mb-4">
            <div className="p-4 rounded-xl bg-red-50 border border-red-200">
              <p className="text-xs text-red-400 font-medium mb-1">❌ 我的原答案</p>
              <p className="text-red-700 font-medium">{wrongAnswer.studentAnswer || '(未填写)'}</p>
            </div>
            <div className="p-4 rounded-xl bg-green-50 border border-green-200">
              <p className="text-xs text-green-400 font-medium mb-1">✅ 正确答案</p>
              <p className="text-green-700 font-medium">{wrongAnswer.correctAnswer || '(未填写)'}</p>
            </div>
          </div>

          {/* 红笔订正（与原始作答分开显示） */}
          {wrongAnswer.correctionText && (
            <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200">
              <p className="text-xs text-rose-500 font-medium mb-1">✍️ 红笔订正（不算作你的作答）</p>
              <p className="text-sm text-rose-800 whitespace-pre-wrap leading-relaxed">{wrongAnswer.correctionText}</p>
            </div>
          )}

          {/* AI 客观评分（解答题）：得分点明细 + 可手动覆盖 */}
          {wrongAnswer.questionType === 'essay' && wrongAnswer.maxScore ? (
            <div className="mb-4 p-4 rounded-xl border border-gray-200 bg-gray-50/60">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-gray-600">AI 客观评分</span>
                {(wrongAnswer.gradingFailed || wrongAnswer.score == null) ? (
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200">
                    ⏳ 评分未完成 · 可手动判定
                  </span>
                ) : (
                  <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                    wrongAnswer.verdict === 'full' ? 'bg-green-100 text-green-700'
                      : wrongAnswer.verdict === 'partial' ? 'bg-amber-100 text-amber-700'
                        : 'bg-red-100 text-red-600'
                  }`}>
                    {wrongAnswer.score}/{wrongAnswer.maxScore} 分 · {
                      wrongAnswer.verdict === 'full' ? '要点齐全'
                        : wrongAnswer.verdict === 'partial' ? '基本掌握' : '缺漏较多'
                    }
                  </span>
                )}
              </div>

              {(wrongAnswer.scorePoints || []).length > 0 && (
                <ul className="space-y-1.5 mb-2">
                  {(wrongAnswer.scorePoints || []).map((p, i) => (
                    <li key={i} className="text-xs leading-relaxed">
                      <span className="mr-1">{p.hit === 'hit' ? '✅' : p.hit === 'partial' ? '◐' : '❌'}</span>
                      <span className="text-gray-400">[{p.weight}分]</span>
                      <span className={`ml-1 ${p.hit === 'hit' ? 'text-gray-700' : 'text-gray-500'}`}>{p.point}</span>
                      {p.confident === false && (
                        <span className="ml-1 text-amber-500" title="AI 对此点的判定处于边界，建议对照原文核对">⚠️</span>
                      )}
                      {p.evidence && (
                        <div className="ml-5 mt-0.5 text-gray-400">你的原句：{p.evidence}</div>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-gray-400">与老师判分有出入？</span>
                <button
                  onClick={() => setShowScoreEdit(!showScoreEdit)}
                  className="text-xs px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary transition-colors">
                  {showScoreEdit ? '收起' : '✎ 调整得分'}
                </button>
                <button
                  onClick={handlePreciseRegrade}
                  disabled={regrading}
                  title="同一道题跑 3 轮判定投票，降低波动；适合重要题目（约 20 秒）"
                  className="text-xs px-2 py-1 rounded-lg bg-white border border-gray-200 text-gray-600 hover:border-primary hover:text-primary transition-colors disabled:opacity-60">
                  {regrading ? '精确评分中…（约 20 秒）' : '🎯 精确评分'}
                </button>
              </div>

              {showScoreEdit && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {Array.from({ length: Math.floor(wrongAnswer.maxScore / 0.5) + 1 }, (_, i) => i * 0.5).map(s => (
                    <button
                      key={s}
                      onClick={() => handleScoreOverride(s)}
                      className={`px-3 py-1 rounded-lg text-xs border transition-colors ${
                        s === wrongAnswer.score
                          ? 'border-primary bg-primary text-white'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-primary hover:text-primary'
                      }`}>
                      {s} 分
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {wrongAnswer.explanation && (
            <div className="mb-4 p-3 rounded-lg bg-blue-50 border border-blue-100">
              <p className="text-xs text-blue-500 font-medium mb-1">📖 解析</p>
              <p className="text-sm text-gray-600 leading-relaxed">{wrongAnswer.explanation}</p>
            </div>
          )}

          {/* 更多来源信息（折叠） */}
          <details className="text-xs text-gray-400 mb-4">
            <summary className="cursor-pointer hover:text-gray-600">更多信息</summary>
            <div className="pt-2 space-y-1">
              <p>来源：{wrongAnswer.sourceName || '无'}</p>
              <p>题型：{TYPE_LABELS[wrongAnswer.questionType] || '未知'}</p>
              <p>页码：{wrongAnswer.pageNumber != null ? wrongAnswer.pageNumber : '无'}</p>
              <p>题号：{wrongAnswer.questionNumber != null ? wrongAnswer.questionNumber : '无'}</p>
              <p>标签：{(wrongAnswer.tags || []).join(', ') || '无'}</p>
            </div>
          </details>

          {stage === 'confirm' && (
            <button onClick={() => setStage('correct')}
              className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors text-sm">
              确认题目
            </button>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════ */}
      {/* STAGE 2：完成订正 */}
      {/* ════════════════════════════════════════════════ */}
      {(stage === 'correct' || stage === 'join') && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center gap-3 mb-4">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-primary text-white text-sm font-bold">2</span>
            <h2 className="text-base font-semibold text-gray-800">完成订正</h2>
            {stage === 'join' && <span className="text-xs text-green-600">✓ 已完成</span>}
          </div>

          {/* 2a. 重新作答 */}
          <div className="mb-4">
            <p className="text-xs text-gray-400 font-medium mb-2">重新作答</p>

            {step2Revealed ? (
              <div className={`p-4 rounded-xl border mb-3 ${step2Answer.trim().toLowerCase() === (wrongAnswer.correctAnswer || '').toLowerCase()
                ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                <p className="font-medium text-sm mb-1">
                  {step2Answer.trim().toLowerCase() === (wrongAnswer.correctAnswer || '').toLowerCase()
                    ? '✅ 回答正确！' : '❌ 回答错误'}
                </p>
                <p className="text-sm text-gray-600">你的回答：{step2Answer}</p>
                <p className="text-sm text-green-600 mt-1">正确答案：{wrongAnswer.correctAnswer}</p>
                {showExplanation && wrongAnswer.explanation && (
                  <div className="mt-2 p-2 rounded-lg bg-blue-50 text-sm text-gray-700">
                    <p className="font-medium text-blue-600 text-xs mb-1">📖 解析</p>
                    <p>{wrongAnswer.explanation}</p>
                  </div>
                )}
              </div>
            ) : null}

            {!step2Revealed && wrongAnswer.questionType === 'choice' && (
              <div>
                <p className="text-sm text-gray-500 mb-2">请重新选择答案：</p>
                <div className="flex flex-wrap gap-2">
                  {wrongAnswer.options?.map((opt, i) => (
                    <button key={i} onClick={() => handleChoiceSelect(opt)}
                      className="px-4 py-2 text-sm rounded-xl border border-gray-200 hover:border-primary hover:bg-primary/5 transition-colors">{opt}</button>
                  ))}
                </div>
              </div>
            )}

            {!step2Revealed && (wrongAnswer.questionType === 'fill' || wrongAnswer.questionType === 'essay') && (
              <div>
                <textarea value={step2Answer} onChange={e => setStep2Answer(e.target.value)}
                  placeholder="在此重新作答..." rows={wrongAnswer.questionType === 'essay' ? 4 : 2}
                  className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none mb-3" />
                <div className="flex gap-2">
                  <button onClick={() => { handleSubmitAnswer(); setShowExplanation(true) }}
                    disabled={!step2Answer.trim()}
                    className={`px-4 py-2 text-sm font-medium rounded-xl transition-all ${
                      step2Answer.trim() ? 'bg-primary text-white hover:bg-primary/90 shadow-sm' : 'bg-gray-100 text-gray-400 cursor-not-allowed'}`}>
                    提交我的答案
                  </button>
                </div>
              </div>
            )}

            {step2Revealed && (
              <button onClick={() => { setStep2Answer(''); setStep2Revealed(false); setShowExplanation(false) }}
                className="text-xs text-gray-400 hover:text-gray-600 mt-2">
                重新回答
              </button>
            )}
          </div>

          {/* 2b. 错误原因 */}
          <div className="mb-4">
            <p className="text-xs text-gray-400 font-medium mb-2">错误原因</p>
            <div className="flex flex-wrap gap-2">
              {ERROR_TYPES.map(t => (
                <button key={t.key} onClick={() => setSelectedErrorType(t.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs border transition-all ${
                    selectedErrorType === t.key ? 'bg-primary/10 text-primary border-primary'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'}`}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* 2c. 订正 */}
          <div className="mb-4">
            <p className="text-xs text-gray-400 font-medium mb-2">订正</p>
            <textarea value={correctionText} onChange={e => setCorrectionText(e.target.value)}
              placeholder="写下你的订正..." rows={3}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none" />
          </div>

          {/* 2d. 关联知识点 */}
          <div className="mb-4">
            <p className="text-xs text-gray-400 font-medium mb-2">关联知识点</p>

            {/* 推荐知识点 */}
            {kpRecommendations.length > 0 && selectedKpIds.length === 0 && (
              <div className="mb-3 space-y-1.5">
                <p className="text-xs text-indigo-500 font-medium">推荐：</p>
                {kpRecommendations.map(kp => (
                  <button key={kp.id} onClick={() => toggleKpId(kp.id)}
                    className="flex items-center gap-2 px-3 py-2 bg-indigo-50 rounded-lg border border-indigo-200 text-sm text-indigo-700 hover:bg-indigo-100 transition-colors w-full text-left">
                    <ArrowRight size={12} weight="bold" />
                    <span className="truncate">{kp.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* 搜索或创建 */}
            <input value={kpSearch} onChange={e => setKpSearch(e.target.value)}
              placeholder="🔍 搜索或输入知识点名称..." autoComplete="off"
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40 mb-2" />
            {kpSearch.trim() && !graphNodes.some(n => n.label.toLowerCase().includes(kpSearch.toLowerCase())) && (
              <button onClick={handleCreateKp}
                className="text-xs text-primary hover:underline mb-2">创建「{kpSearch.trim()}」</button>
            )}

            {/* 可选列表 */}
            <div className="max-h-48 overflow-y-auto border border-gray-100 rounded-xl p-2 space-y-1">
              {(kpSearch.trim()
                ? graphNodes.filter(n => n.label.toLowerCase().includes(kpSearch.toLowerCase()))
                : graphNodes
              ).map(node => {
                const selected = selectedKpIds.includes(node.id)
                return (
                  <button key={node.id} onClick={() => toggleKpId(node.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                      selected ? 'bg-primary/10 text-primary' : 'hover:bg-gray-50 text-gray-700'}`}>
                    <span className={`w-4 h-4 rounded border-2 flex items-center justify-center text-[10px] ${
                      selected ? 'bg-primary border-primary text-white' : 'border-gray-300'}`}>
                      {selected ? '✓' : ''}
                    </span>
                    <span className="flex-1 text-left">{node.label}</span>
                  </button>
                )
              })}
              {graphNodes.length === 0 && !kpSearch.trim() && (
                <div className="text-center py-4">
                  <p className="text-xs text-gray-400 mb-2">还没有知识点</p>
                  <div className="flex items-center gap-2 max-w-xs mx-auto">
                    <input value={newKpName} onChange={e => setNewKpName(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleCreateKp() }}
                      placeholder="输入名称创建..." className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg" />
                    <button onClick={handleCreateKp} disabled={!newKpName.trim()}
                      className="px-4 py-2 text-sm bg-primary text-white rounded-lg font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">创建</button>
                  </div>
                </div>
              )}
            </div>
            {selectedKpIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {selectedKpIds.map(id => {
                  const node = graphNodes.find(n => n.id === id)
                  if (!node) return null
                  return (
                    <span key={id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-blue-50 text-blue-700 border border-blue-200">
                      {node.label}
                      <button onClick={() => toggleKpId(id)} aria-label={`移除知识点 ${node.label}`} className="text-blue-400 hover:text-blue-600">✕</button>
                    </span>
                  )
                })}
              </div>
            )}
          </div>

          {stage === 'correct' && (
            <button onClick={handleSaveCorrection}
              className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors text-sm">
              保存订正
            </button>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════ */}
      {/* STAGE 3：加入复习 */}
      {/* ════════════════════════════════════════════════ */}
      {stage === 'join' && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <div className="flex items-center gap-3 mb-4">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-primary text-white text-sm font-bold">3</span>
            <h2 className="text-base font-semibold text-gray-800">加入复习</h2>
          </div>
          <p className="text-sm text-gray-600 mb-6">
            这道题以后会再次出现，直到你能独立答对。
          </p>
          <button onClick={handleJoinReview}
            className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors text-sm">
            加入复习
          </button>
        </div>
      )}

      {/* ════════════════════════════════════════════════ */}
      {/* 完成 */}
      {/* ════════════════════════════════════════════════ */}
      {stage === 'done' && (
        <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl border border-green-200 p-8 text-center">
          <CheckCircle size={48} weight="fill" className="text-green-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-gray-800 mb-2">已加入复习</h2>
          <p className="text-sm text-gray-600 mb-6">
            这道题以后会再次出现，直到你能独立答对。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {retestReturnTo === '/review' && retestSessionId && retestItemId ? (
              <button onClick={() => navigate(`/review?sessionId=${retestSessionId}&itemId=${retestItemId}&returnFrom=wrong-answer`)}
                className="px-5 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-colors text-sm">
                返回复习
              </button>
            ) : (
              <button onClick={() => navigate('/dashboard')}
                className="px-5 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-colors text-sm">
                返回今日
              </button>
            )}
            <button onClick={() => navigate('/wrong-answers?capture=scan')}
              className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors text-sm">
              继续录入下一题
            </button>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════ */}
      {/* Footer */}
      {/* ════════════════════════════════════════════════ */}
      <div className="flex items-center justify-between pt-4 border-t border-gray-200">
        <button onClick={() => setConfirmDeleteOpen(true)}
          className="px-4 py-2 text-sm text-red-500 hover:bg-red-50 rounded-xl transition-colors inline-flex items-center gap-1.5">
          <CuteIcon name="trash" size={15} />
          删除
        </button>
      </div>

      {/* ── Delete confirmation ── */}
      <ConfirmDialog
        open={confirmDeleteOpen}
        title="删除错题"
        message={`确定要删除这道错题吗？\n\n"${(wrongAnswer.questionText || '').slice(0, 50)}"`}
        danger
        onConfirm={async () => {
          const result = await deleteWrongAnswer(wrongAnswer.id)
          if (!result?.ok) {
            toast.error(result?.error || '删除失败，记录已保留')
            return
          }
          toast.success('已删除')
          navigate('/wrong-answers')
        }}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      {/* ── Leave protection confirm ── */}
      <ConfirmDialog
        open={!!pendingLeave}
        title="订正还没有保存"
        message="现在离开会丢失修改。"
        confirmText="放弃修改"
        cancelText="继续编辑"
        danger
        onConfirm={() => { setPendingLeave(false); if (pendingNav) navigate(pendingNav) }}
        onCancel={() => { setPendingLeave(false); setPendingNav(null) }}
      />
    </div>
  )
}
