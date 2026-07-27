/**
 * FirstRunGuide — 新用户首次引导
 *
 * 当笔记、闪卡、错题、知识点全空且 welcomeDismissed === false 时在 Dashboard 展示。
 * 首次录入后自动触发 NextStepBanner 引导下一步操作。
 */
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../../utils/applePress.js'
import useGuidance from '../../hooks/useGuidance.js'
import OnboardingStep from './OnboardingStep.jsx'

const STEPS = [
  { title: '收集内容', description: '录入课堂笔记，或拍照导入试卷错题。' },
  { title: '关联知识点', description: '把笔记和错题关联到科目、章节和知识点。' },
  { title: '按计划复习', description: '系统自动安排每天该复习的内容，重新作答直到真正掌握。' },
]

/**
 * 完整引导卡片 — 用于完全空数据时的 Dashboard
 */
export default function FirstRunGuide() {
  const navigate = useNavigate()
  const { dismissWelcome } = useGuidance()
  const btn1 = useApplePress()
  const btn2 = useApplePress()
  const btn3 = useApplePress()
  const btn4 = useApplePress()

  return (
    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-200 p-8 mb-8">
      <h2 className="text-2xl font-bold text-gray-800 mb-2">
        先从一份真实学习内容开始
      </h2>
      <p className="text-gray-600 mb-6 max-w-xl">
        录入一道错题或一篇笔记，StudyTrace 会帮你整理知识点，并安排以后该复习的内容。
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {STEPS.map((step, i) => (
          <OnboardingStep
            key={i}
            num={i + 1}
            title={step.title}
            description={step.description}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <button
          onClick={() => navigate('/wrong-answers?capture=scan')}
          {...btn1.handlers}
          style={btn1.style}
          className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm"
        >
          拍照录入错题
        </button>
        <button
          onClick={() => navigate('/wrong-answers?capture=manual')}
          {...btn2.handlers}
          style={btn2.style}
          className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
        >
          手动录入错题
        </button>
        <button
          onClick={() => navigate('/notes?action=new')}
          {...btn3.handlers}
          style={btn3.style}
          className="text-sm text-gray-500 hover:text-gray-700 hover:underline transition-colors"
        >
          创建一篇笔记
        </button>
      </div>

      <button
        onClick={dismissWelcome}
        {...btn4.handlers}
        style={btn4.style}
        className="text-xs text-gray-400 hover:text-gray-500 transition-colors"
      >
        稍后再说
      </button>
    </div>
  )
}

/**
 * NextStepBanner — 首次保存成功后显示的下一步引导条
 */
export function NextStepBanner({ type, sourceId, onDismiss }) {
  const navigate = useNavigate()

  if (type === 'wrongAnswer' && sourceId) {
    return (
      <div className="bg-gradient-to-r from-green-50 to-emerald-50 rounded-xl border border-green-200 p-5 mb-6 flex items-center justify-between flex-wrap gap-3">
        <div>
          <p className="text-sm font-semibold text-green-800">✅ 错题已录入！</p>
          <p className="text-xs text-green-600 mt-0.5">接下来试试完成订正，巩固知识点</p>
        </div>
        <button
          onClick={() => { navigate(`/wrong-answers/${sourceId}`); onDismiss?.() }}
          className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors shrink-0"
        >
          完成订正
        </button>
      </div>
    )
  }

  if (type === 'note') {
    return (
      <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200 p-5 mb-6 flex items-center justify-between flex-wrap gap-3">
        <div>
          <p className="text-sm font-semibold text-blue-800">📝 笔记已创建！</p>
          <p className="text-xs text-blue-600 mt-0.5">试试关联到章节和知识点，让内容更有组织</p>
        </div>
        <button
          onClick={() => {
            setTimeout(() => {
              const el = document.querySelector('[data-knowledge-section]')
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }, 100)
            onDismiss?.()
          }}
          className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors shrink-0"
        >
          关联知识点
        </button>
      </div>
    )
  }

  return null
}
