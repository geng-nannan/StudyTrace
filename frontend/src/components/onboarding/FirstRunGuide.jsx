/**
 * FirstRunGuide — 新用户首次引导
 *
 * 当笔记、闪卡、错题、知识点全空时在 Dashboard 展示。
 * 两个主要选择开始，首次录入后通过 NextStepBanner 引导后续步骤。
 */
import { useNavigate } from 'react-router-dom'

const STEPS = [
  { num: 1, text: '录入内容' },
  { num: 2, text: '系统整理' },
  { num: 3, text: '每天复习' },
]

export default function FirstRunGuide() {
  const navigate = useNavigate()

  return (
    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-200 p-6 md:p-8 mb-8">
      <h2 className="text-xl md:text-2xl font-bold text-gray-800 mb-2">
        先从一份真实学习内容开始
      </h2>
      <p className="text-sm md:text-base text-gray-600 mb-6 max-w-xl">
        录入一道错题或一条笔记，系统会帮你整理并安排以后复习。
      </p>

      {/* 三行说明 */}
      <div className="flex items-center gap-4 md:gap-6 mb-6 text-xs md:text-sm text-gray-500">
        {STEPS.map((step, i) => (
          <div key={step.num} className="flex items-center gap-1.5">
            <span className="w-5 h-5 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold shrink-0">
              {step.num}
            </span>
            <span>{step.text}</span>
            {i < STEPS.length - 1 && <span className="text-gray-300 mx-0.5">→</span>}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-3">
        <button
          onClick={() => navigate('/wrong-answers?capture=scan')}
          className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm"
        >
          拍一道错题
        </button>
        <button
          onClick={() => navigate('/notes?action=new')}
          className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
        >
          写一条知识
        </button>
      </div>

      <div>
        <button
          onClick={() => navigate('/wrong-answers?capture=manual')}
          className="text-xs text-gray-400 hover:text-gray-600 hover:underline transition-colors"
        >
          没有图片？手动录入错题
        </button>
      </div>
    </div>
  )
}
