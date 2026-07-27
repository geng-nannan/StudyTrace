/**
 * FirstRunGuide — 新用户首次引导
 * 当笔记、闪卡、错题、知识点全空时在 Dashboard 展示
 */
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../../utils/applePress.js'

const STEPS = [
  {
    icon: '📝',
    title: '收集',
    desc: '录入课堂笔记，或拍照导入试卷错题。',
  },
  {
    icon: '🔗',
    title: '整理',
    desc: '把笔记和错题关联到科目、章节和知识点。',
  },
  {
    icon: '✅',
    title: '掌握',
    desc: '根据今日复习队列重新作答，直到真正掌握。',
  },
]

export default function FirstRunGuide() {
  const navigate = useNavigate()
  const btn1 = useApplePress()
  const btn2 = useApplePress()
  const btn3 = useApplePress()

  return (
    <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl border border-blue-200 p-8 mb-8">
      <h2 className="text-2xl font-bold text-gray-800 mb-2">
        欢迎使用 StudyTrace
      </h2>
      <p className="text-gray-600 mb-6 max-w-xl">
        把学过的内容和做错的题整理到知识点，StudyTrace 会告诉你每天最该复习什么。
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {STEPS.map((step, i) => (
          <div key={i} className="bg-white rounded-xl p-4 border border-blue-100">
            <div className="flex items-center gap-3 mb-2">
              <span className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                {i + 1}
              </span>
              <span className="text-xl">{step.icon}</span>
              <span className="font-semibold text-gray-800">{step.title}</span>
            </div>
            <p className="text-sm text-gray-500 leading-relaxed">{step.desc}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => navigate('/wrong-answers?capture=scan')}
          {...btn1.handlers}
          style={btn1.style}
          className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm font-semibold hover:bg-primary/90 transition-colors shadow-sm"
        >
          📷 扫描一道错题
        </button>
        <button
          onClick={() => navigate('/notes?action=new')}
          {...btn2.handlers}
          style={btn2.style}
          className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl text-sm font-medium hover:bg-gray-50 transition-colors"
        >
          ✏️ 创建第一篇笔记
        </button>
        <button
          onClick={() => navigate('/wrong-answers?capture=manual')}
          {...btn3.handlers}
          style={btn3.style}
          className="px-5 py-2.5 text-sm text-gray-500 hover:text-gray-700 hover:underline transition-colors"
        >
          手动录入错题 →
        </button>
      </div>
    </div>
  )
}
