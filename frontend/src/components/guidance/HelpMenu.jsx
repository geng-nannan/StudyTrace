/**
 * HelpMenu — 帮助菜单
 *
 * 放入 UserMenu，提供产品说明、快速开始、页面指引重置等功能。
 * "重置使用指引"只重置 guidance 状态，不删除学习数据。
 * "重看当前页面指引"通过 useGuidance.reopenPageGuide 重新显示当前页面的 PageGuide。
 */
import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Question } from '@phosphor-icons/react/dist/icons/Question'
import useGuidance from '../../hooks/useGuidance.js'

// 存在 PageGuide 的页面 key 映射
const PAGE_GUIDE_KEYS = {
  '/notes': 'notes',
  '/review': 'review',
}

const HELP_ITEMS = [
  {
    key: 'whatIs',
    label: '这个产品是做什么的',
    content: 'StudyTrace 是面向初高中学生的知识整理与错题复习工具。\n\n它帮助你收集笔记和错题、建立章节与知识点关联，并根据遗忘和掌握情况生成每日复习任务。',
  },
  {
    key: 'quickStart',
    label: '30 秒快速开始',
    content: '1. 录入一道错题或创建一篇笔记\n2. 关联到对应的章节和知识点\n3. 每天完成系统安排的复习任务\n\n就是这么简单，马上试试吧！',
  },
  {
    key: 'dataLocation',
    label: '数据保存在哪里',
    content: '笔记、闪卡、错题等学习内容默认保存在当前设备的浏览器本地数据库（IndexedDB）。\n\n云账户仅同步学习统计和个人设置。\n\n在设置页面可以导出完整数据备份。',
  },
  {
    key: 'resetGuidance',
    label: '重置所有使用指引',
  },
]

export default function HelpMenu() {
  const [open, setOpen] = useState(false)
  const [activeItem, setActiveItem] = useState(null)
  const location = useLocation()
  const { resetGuidance, reopenPageGuide } = useGuidance()

  const currentPageGuideKey = PAGE_GUIDE_KEYS[location.pathname]

  const handleItemClick = (key) => {
    if (key === 'resetGuidance') {
      resetGuidance()
      setOpen(false)
      return
    }
    if (key === 'pageGuide') {
      if (currentPageGuideKey) {
        reopenPageGuide(currentPageGuideKey)
      }
      setOpen(false)
      return
    }
    setActiveItem(key === activeItem ? null : key)
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <Question size={18} weight="bold" />
        <span>使用帮助</span>
      </button>

      {open && (
        <div className="absolute bottom-full left-0 right-0 mb-1 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden z-50">
          <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
            {HELP_ITEMS.map((item) => (
              <div key={item.key}>
                <button
                  onClick={() => handleItemClick(item.key)}
                  className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors flex items-center justify-between"
                >
                  <span>{item.label}</span>
                  {item.content && (
                    <span className={`text-xs transition-transform ${activeItem === item.key ? 'rotate-180' : ''}`}>
                      ▼
                    </span>
                  )}
                </button>
                {activeItem === item.key && item.content && (
                  <div className="px-4 pb-3 text-xs text-gray-500 whitespace-pre-line leading-relaxed">
                    {item.content}
                  </div>
                )}
              </div>
            ))}
            {/* 仅在有 PageGuide 的页面显示"重看当前页说明" */}
            {currentPageGuideKey && (
              <div>
                <button
                  onClick={() => handleItemClick('pageGuide')}
                  className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  重看当前页说明
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
