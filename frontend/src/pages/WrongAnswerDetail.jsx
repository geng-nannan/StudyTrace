import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import { useApplePress } from '../utils/applePress.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { formatDate, formatDateTime } from '../utils/format.js'
import { CheckCircle, ArrowRight, Plus } from '@phosphor-icons/react'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SUBJECT_ICONS = {
  语文: '📚', 数学: '🔢', 英语: '🌍', 物理: '⚡', 化学: '🧪',
  生物: '🧬', 历史: '📜', 地理: '🌏', 道法: '⚖️', 其他: '📌',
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

// ---------------------------------------------------------------------------
// Step header
// ---------------------------------------------------------------------------

function StepHeader({ num, title, active, done }) {
  return (
    <div className="flex items-center gap-3 mb-4">
      <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold
        ${done ? 'bg-green-500 text-white' : active ? 'bg-primary text-white' : 'bg-gray-200 text-gray-500'}`}
      >
        {done ? '✓' : num}
      </span>
      <h2 className={`text-base font-semibold ${active ? 'text-gray-800' : done ? 'text-green-700' : 'text-gray-400'}`}>
        {title}
      </h2>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function WrongAnswerDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()

  // Store
  const wrongAnswer = useStore(s => s.wrongAnswers.find(w => w.id === id))
  const updateWrongAnswer = useStore(s => s.updateWrongAnswer)
  const deleteWrongAnswer = useStore(s => s.deleteWrongAnswer)
  const recordReattempt = useStore(s => s.recordReattempt)
  const setMastered = useStore(s => s.setMastered)
  const shouldGraduate = useStore(s => s.shouldGraduate)
  const classifyError = useStore(s => s.classifyError)
  const graphNodes = useStore(s => s.graphNodes) || []
  const convertToFlashcard = useStore(s => s.convertToFlashcard)

  // ---- Step 2: 重新作答 ----
  const [step2Answer, setStep2Answer] = useState('')
  const [step2Result, setStep2Result] = useState(null) // { isCorrect, revealed }
  const [showExplanation, setShowExplanation] = useState(false)

  // ---- Step 3: 订正 ----
  const [correctionText, setCorrectionText] = useState('')
  const [correctionSteps, setCorrectionSteps] = useState([])
  const [newStepInput, setNewStepInput] = useState('')
  const [selectedErrorType, setSelectedErrorType] = useState('')

  // ---- Step 4: 知识点 ----
  const [selectedKpIds, setSelectedKpIds] = useState([])
  const [kpSearch, setKpSearch] = useState('')

  // ---- Step flow control ----
  const [activeStep, setActiveStep] = useState(1)
  const [showCompletionScreen, setShowCompletionScreen] = useState(false)
  const [newKpName, setNewKpName] = useState('')

  // ---- Delete confirm ----
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [pendingLeave, setPendingLeave] = useState(null) // confirm dialog for unsaved changes
  const [pendingNav, setPendingNav] = useState(null)

  // ---- Page leave protection ----
  const hasUnsavedCorrection = (correctionText || correctionSteps.length > 0) &&
    (correctionText !== (wrongAnswer?.correctionText || '') ||
     JSON.stringify(correctionSteps) !== JSON.stringify(wrongAnswer?.correctionSteps || []))

  useEffect(() => {
    if (!hasUnsavedCorrection) return
    const handler = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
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

  const handleConfirmLeave = () => {
    setPendingLeave(false)
    if (pendingNav) navigate(pendingNav)
  }

  // ---- Create knowledge point inline ----
  const handleCreateKnowledgePoint = () => {
    if (!newKpName.trim()) return
    const kpId = `kp-${Date.now()}`
    // Add to store (graphNodes) — need to use addNode or similar
    const addNode = useStore.getState?.().addGraphNode
    if (addNode) {
      addNode({ id: kpId, label: newKpName.trim() })
    }
    setSelectedKpIds(prev => [...prev, kpId])
    setNewKpName('')
    toast.success('知识点已创建')
  }

  // ---- Hooks ----
  const backBtn = useApplePress()
  const revealBtn = useApplePress()
  const saveCorrBtn = useApplePress()
  const saveKpBtn = useApplePress()
  const deleteBtn = useApplePress()

  const hasFlashcard = !!wrongAnswer?.flashcardId

  // Initialise local state from wrongAnswer when loaded
  useEffect(() => {
    if (!wrongAnswer) return
    setCorrectionText(wrongAnswer.correctionText || '')
    setCorrectionSteps(wrongAnswer.correctionSteps || [])
    setSelectedErrorType(wrongAnswer.errorType || '')
    setSelectedKpIds(wrongAnswer.knowledgePointIds || [])
    setStep2Answer('')
    setStep2Result(null)
    setShowExplanation(false)
  }, [wrongAnswer?.id])

  // ---- Handlers ----

  const handleDelete = () => {
    deleteWrongAnswer(wrongAnswer.id)
    toast.success('错题已删除')
    navigate('/wrong-answers')
  }

  // --- Step 2: submit re-answer ---
  const handleStep2Submit = useCallback((answer) => {
    if (!answer.trim()) return
    const trimmed = answer.trim()
    const isCorrect = trimmed.toLowerCase() === (wrongAnswer.correctAnswer || '').toLowerCase()
    // Record reattempt
    recordReattempt(wrongAnswer.id, {
      studentAnswer: trimmed,
      isCorrect,
      timeTaken: 0,
      usedHint: false,
    })
    setStep2Result({ isCorrect, revealed: true })
    if (isCorrect) {
      toast.success('回答正确！')
    } else {
      toast.error('回答错误，再接再厉')
    }
  }, [wrongAnswer, recordReattempt, toast])

  // For choice questions: handle option click
  const handleChoiceSelect = (option) => {
    if (step2Result) return // already answered
    const isCorrect = option.trim().toLowerCase() === (wrongAnswer.correctAnswer || '').trim().toLowerCase()
    recordReattempt(wrongAnswer.id, {
      studentAnswer: option,
      isCorrect,
      timeTaken: 0,
      usedHint: false,
    })
    setStep2Answer(option)
    setStep2Result({ isCorrect, revealed: true })
    if (isCorrect) {
      toast.success('回答正确！')
    } else {
      toast.error('回答错误')
    }
  }

  // Handle "查看答案和解析" for subjective questions
  const handleRevealAnswer = () => {
    if (!step2Answer.trim()) return
    handleStep2Submit(step2Answer)
    setShowExplanation(true)
  }

  // --- Step 3: save correction ---
  const handleSaveCorrection = () => {
    updateWrongAnswer(wrongAnswer.id, {
      correctionText,
      correctionSteps,
      errorType: selectedErrorType || null,
    })
    if (selectedErrorType && selectedErrorType !== wrongAnswer.errorType) {
      classifyError?.(wrongAnswer.id, selectedErrorType)
    }
    toast.success('订正已保存')
  }

  const addCorrectionStep = () => {
    const s = newStepInput.trim()
    if (!s) return
    setCorrectionSteps(prev => [...prev, s])
    setNewStepInput('')
  }

  const removeCorrectionStep = (idx) => {
    setCorrectionSteps(prev => prev.filter((_, i) => i !== idx))
  }

  // --- Step 4: save knowledge points ---
  const handleSaveKnowledgePoints = () => {
    updateWrongAnswer(wrongAnswer.id, { knowledgePointIds: selectedKpIds })
    toast.success('知识点已更新')
  }

  const toggleKpId = (nodeId) => {
    setSelectedKpIds(prev =>
      prev.includes(nodeId) ? prev.filter(id => id !== nodeId) : [...prev, nodeId]
    )
  }

  // --- Graduation check ---
  const graduationChecks = useMemo(() => {
    if (!wrongAnswer) return []
    const attempts = wrongAnswer.attempts || []
    const hasDelayedRetest = attempts.some(a =>
      a.isCorrect === true && !a.usedHint && (a.timeTaken || 0) > 30
    )
    const lastTwo = attempts.slice(-2)
    const lastTwoCorrect = lastTwo.length >= 2 && lastTwo.every(a => a.isCorrect === true)
    const lastNoHint = lastTwo.length > 0 && !lastTwo[lastTwo.length - 1].usedHint
    const fsrsGraduated = (wrongAnswer.consecutiveCorrect || 0) >= 3
    return [
      { label: '至少一次延迟复试（正确、未用提示、用时 >30s）', pass: hasDelayedRetest },
      { label: '最近两次连续正确', pass: lastTwoCorrect },
      { label: '最近一次未用提示', pass: lastNoHint },
      { label: '最近三次连续正确', pass: fsrsGraduated },
    ]
  }, [wrongAnswer])

  // ---- Not found ----
  if (!wrongAnswer) {
    return (
      <div className="p-6 max-w-2xl mx-auto text-center py-20">
        <p className="text-5xl mb-4">🔍</p>
        <p className="text-lg text-gray-600 font-medium mb-2">错题未找到</p>
        <p className="text-sm text-gray-400 mb-6">该错题可能已被删除</p>
        <button
          onClick={() => navigate('/wrong-answers')}
          className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90"
        >
          返回错题库
        </button>
      </div>
    )
  }

  // =========================================================================
  // Render
  // =========================================================================

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6 pb-10">

      {/* ================================================================ */}
      {/* Back button */}
      {/* ================================================================ */}
      <button
        onClick={() => handleNavWithCheck('/wrong-answers')}
        {...backBtn.handlers}
        style={backBtn.style}
        className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
      >
        ← 返回错题库
      </button>

      {/* ================================================================ */}
      {/* HEADER — 科目 / 题型 / 来源信息 */}
      {/* ================================================================ */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <div className="flex items-center flex-wrap gap-3 mb-3">
          <span className="text-2xl">{SUBJECT_ICONS[wrongAnswer.subject] || '📌'}</span>
          <h1 className="text-xl font-bold text-gray-800">
            {wrongAnswer.subject || '未分类'}
          </h1>
          <span className="text-sm px-3 py-1 rounded-full bg-gray-100 text-gray-600">
            {TYPE_LABELS[wrongAnswer.questionType] || '未知题型'}
          </span>
          {!wrongAnswer.reviewed && (
            <span className="text-sm px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-medium">
              ⚠️ 待确认
            </span>
          )}
        </div>
        {/* Source info */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-400">
          {wrongAnswer.sourceName && <span>📄 {wrongAnswer.sourceName}</span>}
          {wrongAnswer.sourceDate && <span>📅 {formatDate(wrongAnswer.sourceDate)}</span>}
          {wrongAnswer.pageNumber != null && <span>📄 第 {wrongAnswer.pageNumber} 页</span>}
          {wrongAnswer.questionNumber != null && <span># {wrongAnswer.questionNumber} 题</span>}
          <span className="ml-auto">录入于 {formatDate(wrongAnswer.createdAt)}</span>
        </div>
      </div>

      {/* ================================================================ */}
      {/* STEP 1 — 原题回顾 */}
      {/* ================================================================ */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <StepHeader num={1} title="原题回顾" active done />

        {/* Question text */}
        <div className="mb-4">
          <p className="text-gray-800 leading-relaxed whitespace-pre-wrap">
            {wrongAnswer.questionText || '(无题目内容)'}
          </p>
        </div>

        {/* Options for choice questions */}
        {wrongAnswer.questionType === 'choice' && wrongAnswer.options?.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {wrongAnswer.options.map((opt, i) => (
              <span
                key={i}
                className={`text-sm px-3 py-1.5 rounded-lg border ${
                  opt.includes(wrongAnswer.correctAnswer)
                    ? 'border-green-300 bg-green-50 text-green-700'
                    : opt.includes(wrongAnswer.studentAnswer) && !wrongAnswer.isCorrect
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-gray-200 bg-gray-50 text-gray-600'
                }`}
              >
                {opt}
              </span>
            ))}
          </div>
        )}

        {/* Answer comparison */}
        <div className="grid grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-red-50 border border-red-200">
            <p className="text-xs text-red-400 font-medium mb-1">❌ 学生答案</p>
            <p className="text-red-700 font-medium">{wrongAnswer.studentAnswer || '(未填写)'}</p>
          </div>
          <div className="p-4 rounded-xl bg-green-50 border border-green-200">
            <p className="text-xs text-green-400 font-medium mb-1">✅ 正确答案</p>
            <p className="text-green-700 font-medium">{wrongAnswer.correctAnswer || '(未填写)'}</p>
          </div>
        </div>

        {/* Explanation */}
        {wrongAnswer.explanation && (
          <div className="mt-4">
            <p className="text-xs text-gray-400 font-medium mb-1">📖 解析</p>
            <p className="text-sm text-gray-600 leading-relaxed">{wrongAnswer.explanation}</p>
          </div>
        )}
      </div>

      {/* ================================================================ */}
      {/* STEP 2 — 重新作答 */}
      {/* ================================================================ */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <StepHeader num={2} title="重新作答" active={!step2Result} done={!!step2Result} />

        {step2Result ? (
          <div className={`p-4 rounded-xl border mb-4 ${
            step2Result.isCorrect
              ? 'bg-green-50 border-green-200'
              : 'bg-red-50 border-red-200'
          }`}>
            <p className="font-medium text-sm">
              {step2Result.isCorrect ? '✅ 回答正确！' : '❌ 回答错误'}
            </p>
            <p className="text-sm text-gray-600 mt-1">
              你的回答：{step2Answer}
            </p>
            {!step2Result.isCorrect && (
              <p className="text-sm text-green-600 mt-1">
                正确答案：{wrongAnswer.correctAnswer}
              </p>
            )}
          </div>
        ) : null}

        {/* Choice: clickable options */}
        {wrongAnswer.questionType === 'choice' && !step2Result && (
          <div>
            <p className="text-sm text-gray-500 mb-2">请重新选择答案：</p>
            <div className="flex flex-wrap gap-2">
              {wrongAnswer.options?.map((opt, i) => (
                <button
                  key={i}
                  onClick={() => handleChoiceSelect(opt)}
                  className="px-4 py-2 text-sm rounded-xl border border-gray-200
                    hover:border-primary hover:bg-primary/5 transition-colors"
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Fill / Essay: text input */}
        {(wrongAnswer.questionType === 'fill' || wrongAnswer.questionType === 'essay') && (
          <div>
            {!step2Result && (
              <textarea
                value={step2Answer}
                onChange={e => setStep2Answer(e.target.value)}
                placeholder="在此重新作答..."
                rows={wrongAnswer.questionType === 'essay' ? 4 : 2}
                className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm
                  focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none mb-3"
              />
            )}
            {!step2Result && (
              <div className="flex gap-2">
                <button
                  onClick={handleRevealAnswer}
                  disabled={!step2Answer.trim()}
                  {...revealBtn.handlers}
                  style={revealBtn.style}
                  className={`px-4 py-2 text-sm font-medium rounded-xl transition-all ${
                    step2Answer.trim()
                      ? 'bg-primary text-white hover:bg-primary/90 shadow-sm'
                      : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  提交我的答案
                </button>
              </div>
            )}
            {showExplanation && wrongAnswer.explanation && (
              <div className="mt-3 p-3 rounded-lg bg-blue-50 border border-blue-100 text-sm text-gray-700">
                <p className="font-medium text-blue-600 text-xs mb-1">📖 解析</p>
                <p className="leading-relaxed">{wrongAnswer.explanation}</p>
              </div>
            )}
          </div>
        )}

        {/* Retry + Confirm */}
        {step2Result && (
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => {
                setStep2Answer('')
                setStep2Result(null)
                setShowExplanation(false)
              }}
              className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-xl transition-colors"
            >
              再试一次
            </button>
            <button
              onClick={() => {
                handleSaveCorrection()
                setActiveStep(3)
              }}
              className="px-4 py-2 text-sm bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors flex items-center gap-1"
            >
              确认题目 <ArrowRight size={14} weight="bold" />
            </button>
          </div>
        )}
      </div>

      {/* ================================================================ */}
      {/* STEP 3 — 订正 */}
      {/* ================================================================ */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <StepHeader num={3} title="订正" active done={!!correctionText || correctionSteps.length > 0} />

        {/* Correction text */}
        <div className="mb-4">
          <p className="text-xs text-gray-400 font-medium mb-2">订正文字</p>
          <textarea
            value={correctionText}
            onChange={e => setCorrectionText(e.target.value)}
            placeholder="写下订正过程和关键知识点..."
            rows={3}
            className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm
              focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none"
          />
        </div>

        {/* Correction steps */}
        <div className="mb-4">
          <p className="text-xs text-gray-400 font-medium mb-2">订正步骤</p>
          {correctionSteps.length > 0 && (
            <ol className="space-y-2 mb-3">
              {correctionSteps.map((step, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-gray-700">
                  <span className="text-primary font-bold mt-0.5">{i + 1}.</span>
                  <span className="flex-1">{step}</span>
                  <button
                    onClick={() => removeCorrectionStep(i)}
                    className="text-gray-300 hover:text-red-400 text-xs mt-1"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ol>
          )}
          <div className="flex gap-2">
            <input
              value={newStepInput}
              onChange={e => setNewStepInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') addCorrectionStep() }}
              placeholder="添加步骤，回车确认"
              className="flex-1 px-4 py-2 border border-gray-300 rounded-xl text-sm
                focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
            />
            <button
              onClick={addCorrectionStep}
              disabled={!newStepInput.trim()}
              className={`px-4 py-2 text-sm rounded-xl transition-colors ${
                newStepInput.trim()
                  ? 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  : 'bg-gray-50 text-gray-300 cursor-not-allowed'
              }`}
            >
              + 添加
            </button>
          </div>
        </div>

        {/* Error type selector */}
        <div className="mb-4">
          <p className="text-xs text-gray-400 font-medium mb-2">错误类型</p>
          <div className="flex flex-wrap gap-2">
            {ERROR_TYPES.map(t => (
              <button
                key={t.key}
                onClick={() => setSelectedErrorType(t.key)}
                className={`px-3 py-1.5 rounded-xl text-xs border transition-all ${
                  selectedErrorType === t.key
                    ? 'bg-primary/10 text-primary border-primary'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Save correction + proceed */}
        <div className="flex gap-2">
          <button
            onClick={handleSaveCorrection}
            {...saveCorrBtn.handlers}
            style={saveCorrBtn.style}
            className="px-5 py-2.5 text-sm font-medium bg-primary text-white rounded-xl
              hover:bg-primary/90 transition-all shadow-sm"
          >
            保存订正
          </button>
          <button
            onClick={() => { handleSaveCorrection(); setActiveStep(4) }}
            className="px-5 py-2.5 text-sm font-medium bg-green-600 text-white rounded-xl
              hover:bg-green-700 transition-all shadow-sm flex items-center gap-1"
          >
            确认订正 <ArrowRight size={14} weight="bold" />
          </button>
        </div>
      </div>

      {/* ================================================================ */}
      {/* STEP 4 — 绑定知识点 */}
      {/* ================================================================ */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <StepHeader num={4} title="绑定知识点" active done={selectedKpIds.length > 0} />

        {/* Search */}
        <div className="relative mb-3">
          <input
            type="text"
            value={kpSearch}
            onChange={e => setKpSearch(e.target.value)}
            placeholder="🔍 搜索知识点..."
            className="w-full px-4 py-2 border border-gray-200 rounded-xl text-sm
              focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {/* Node list */}
        <div className="max-h-60 overflow-y-auto border border-gray-100 rounded-xl p-2 space-y-1 mb-4">
          {(kpSearch.trim()
            ? graphNodes.filter(n => n.label.toLowerCase().includes(kpSearch.toLowerCase()))
            : graphNodes
          ).map(node => {
            const selected = selectedKpIds.includes(node.id)
            return (
              <button
                key={node.id}
                onClick={() => toggleKpId(node.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors
                  ${selected
                    ? 'bg-primary/10 text-primary'
                    : 'hover:bg-gray-50 text-gray-700'
                  }`}
              >
                <span className={`w-4 h-4 rounded border-2 flex items-center justify-center text-[10px]
                  ${selected
                    ? 'bg-primary border-primary text-white'
                    : 'border-gray-300'
                  }`}
                >
                  {selected ? '✓' : ''}
                </span>
                <span className="flex-1 text-left">{node.label}</span>
                {node.tags?.length > 0 && (
                  <span className="text-[10px] text-gray-400">{node.tags.join(', ')}</span>
                )}
              </button>
            )
          })}
          {graphNodes.length === 0 && (
            <div className="text-center py-4">
              <p className="text-sm text-gray-400 mb-3">还没有可选知识点。</p>
              <div className="flex items-center gap-2 max-w-xs mx-auto">
                <input
                  type="text"
                  value={newKpName}
                  onChange={e => setNewKpName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleCreateKnowledgePoint() }}
                  placeholder="输入知识点名称..."
                  className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <button
                  onClick={handleCreateKnowledgePoint}
                  disabled={!newKpName.trim()}
                  className="px-3 py-2 text-sm bg-primary text-white rounded-lg font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
                >
                  创建
                </button>
              </div>
              <p className="text-xs text-gray-400 mt-2">可直接输入名称创建。</p>
            </div>
          )}
        </div>

        {/* Selected tags */}
        {selectedKpIds.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {selectedKpIds.map(id => {
              const node = graphNodes.find(n => n.id === id)
              if (!node) return null
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs
                    bg-blue-50 text-blue-700 border border-blue-200"
                >
                  {node.label}
                  <button onClick={() => toggleKpId(id)} className="text-blue-400 hover:text-blue-600">✕</button>
                </span>
              )
            })}
          </div>
        )}

        <div className="flex gap-2">
          <button
            onClick={handleSaveKnowledgePoints}
            {...saveKpBtn.handlers}
            style={saveKpBtn.style}
            className="px-5 py-2.5 text-sm font-medium bg-primary text-white rounded-xl
              hover:bg-primary/90 transition-all shadow-sm"
          >
            确认知识点
          </button>
          {selectedKpIds.length > 0 && (
            <button
              onClick={() => { handleSaveKnowledgePoints(); setActiveStep(6); }}
              className="px-5 py-2.5 text-sm font-medium bg-green-600 text-white rounded-xl
                hover:bg-green-700 transition-all shadow-sm flex items-center gap-1"
            >
              安排复测 <ArrowRight size={14} weight="bold" />
            </button>
          )}
        </div>
      </div>

      {/* ================================================================ */}
      {/* STEP 5 — 重做记录 */}
      {/* ================================================================ */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <StepHeader num={5} title="重做记录" active done={(wrongAnswer.attempts || []).length > 0} />

        {(wrongAnswer.attempts || []).length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-gray-400 border-b border-gray-100">
                  <th className="text-left py-2 pr-3 font-medium">时间</th>
                  <th className="text-left py-2 pr-3 font-medium">答案</th>
                  <th className="text-left py-2 pr-3 font-medium">结果</th>
                  <th className="text-left py-2 pr-3 font-medium">用时</th>
                  <th className="text-left py-2 font-medium">提示</th>
                </tr>
              </thead>
              <tbody>
                {[...(wrongAnswer.attempts || [])].reverse().map((a, i) => (
                  <tr key={i} className="border-b border-gray-50 last:border-0">
                    <td className="py-2 pr-3 text-gray-500 whitespace-nowrap">
                      {formatDateTime(a.attemptedAt) || '—'}
                    </td>
                    <td className="py-2 pr-3 text-gray-700 max-w-[120px] truncate">
                      {a.studentAnswer || '—'}
                    </td>
                    <td className="py-2 pr-3">
                      <span className={a.isCorrect ? 'text-green-600' : 'text-red-500'}>
                        {a.isCorrect ? '✓' : '✗'}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-gray-500">
                      {a.timeTaken ? `${a.timeTaken}s` : '—'}
                    </td>
                    <td className="py-2 text-gray-500">
                      {a.usedHint ? '是' : '否'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-gray-400 mt-3">
              重复出现次数：<span className="font-medium text-gray-600">{wrongAnswer.recurrenceCount || 0}</span>
            </p>
          </div>
        ) : (
          <p className="text-sm text-gray-400 text-center py-4">暂无重做记录</p>
        )}
      </div>

      {/* ================================================================ */}
      {/* STEP 6 — 安排复测 */}
      {/* ================================================================ */}
      {activeStep === 6 ? (
        <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl border border-green-200 p-8 text-center">
          <CheckCircle size={48} weight="fill" className="text-green-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-gray-800 mb-2">这道题已加入复习计划。</h2>
          <p className="text-sm text-gray-600 mb-2">
            系统会根据你的复测结果安排下一次出现时间。
          </p>
          <p className="text-xs text-green-600 mb-6">
            已采用智能复习安排 · 下次复测将自动调整
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => navigate('/dashboard')}
              className="px-5 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-colors text-sm"
            >
              返回今日学习
            </button>
            <button
              onClick={() => navigate('/wrong-answers')}
              className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors text-sm"
            >
              继续录入下一题
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <StepHeader num={6} title="安排复测" active={false} done={false} />
          <button
            onClick={() => {
              setMastered(wrongAnswer.id, true)
              setActiveStep(6)
              toast.success('已标记为掌握')
            }}
            className="px-5 py-2.5 text-sm font-medium bg-primary text-white rounded-xl hover:bg-primary/90 transition-all shadow-sm"
          >
            加入复习
          </button>
        </div>
      )}

      {/* ================================================================ */}
      {/* Flashcard association */}
      {/* ================================================================ */}
      {hasFlashcard && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-xl">🃏</span>
            <div>
              <p className="text-sm font-medium text-blue-700">已关联闪卡</p>
              <p className="text-xs text-blue-500">可在闪卡页面查看和复习</p>
            </div>
          </div>
          <button
            onClick={() => navigate('/flashcards')}
            className="px-4 py-2 text-sm bg-blue-500 text-white rounded-xl hover:bg-blue-600 transition-colors"
          >
            查看闪卡
          </button>
        </div>
      )}

      {!hasFlashcard && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-xl">🃏</span>
            <div>
              <p className="text-sm font-medium text-gray-700">关联闪卡</p>
              <p className="text-xs text-gray-400">将本题转为闪卡进行间隔复习</p>
            </div>
          </div>
          <button
            onClick={() => {
              const result = convertToFlashcard(wrongAnswer.id)
              if (result) {
                toast.success('已转为闪卡')
              } else {
                toast.error('转换失败')
              }
            }}
            className="px-4 py-2 text-sm bg-primary text-white rounded-xl hover:bg-primary/90 transition-colors shadow-sm"
          >
            转为闪卡
          </button>
        </div>
      )}

      {/* Confidence bar */}
      <div className="flex items-center gap-3 text-sm text-gray-500">
        <span>AI 置信度</span>
        <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden max-w-[200px]">
          <div
            className={`h-full rounded-full ${
              (wrongAnswer.confidence ?? 1) >= 0.8 ? 'bg-green-400' :
              (wrongAnswer.confidence ?? 1) >= 0.6 ? 'bg-yellow-400' : 'bg-orange-400'
            }`}
            style={{ width: `${((wrongAnswer.confidence ?? 1) * 100).toFixed(0)}%` }}
          />
        </div>
        <span>{((wrongAnswer.confidence ?? 1) * 100).toFixed(0)}%</span>
      </div>

      {/* ================================================================ */}
      {/* FOOTER — Delete button */}
      {/* ================================================================ */}
      <div className="flex items-center justify-between pt-4 border-t border-gray-200">
        <button
          onClick={() => setConfirmDelete(true)}
          {...deleteBtn.handlers}
          style={deleteBtn.style}
          className="px-4 py-2 text-sm text-red-500 hover:bg-red-50 rounded-xl transition-colors"
        >
          🗑️ 删除
        </button>
      </div>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={confirmDelete}
        title="删除错题"
        message={`确定要删除这道错题吗？\n\n"${(wrongAnswer.questionText || '').slice(0, 50)}"\n\n删除后关联的闪卡不会被删除。`}
        danger
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}
