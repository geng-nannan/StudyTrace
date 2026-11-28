import { useState } from 'react'
import { useStore } from '../../store/useStore.js'
import CuteIcon from '../CuteIcon.jsx'

/**
 * T21: 费曼学习模板选择器
 * 3种模板卡片：simple_explain, compare_contrast, cause_effect
 * hover 显示引导问题，选中高亮紫色样式
 */
export default function FeynmanTemplateSelector({ concept, onTemplateSelect, selectedTemplateId }) {
  const getFeynmanTemplate = useStore((s) => s.getFeynmanTemplate)
  const feynmanTemplates = useStore((s) => s.feynmanTemplates)

  // 如果有概念，自动推荐模板
  const recommendedTemplate = concept ? getFeynmanTemplate(concept) : null
  const templates = feynmanTemplates || []

  const [hoveredId, setHoveredId] = useState(null)

  // 模板图标走全站统一的 CuteIcon 名称，不再使用 emoji
  const templateIcons = {
    simple_explain: 'pen',
    compare_contrast: 'scale',
    cause_effect: 'link',
  }

  const templateColors = {
    simple_explain: 'from-violet-50 to-purple-50 border-violet-200',
    compare_contrast: 'from-blue-50 to-cyan-50 border-blue-200',
    cause_effect: 'from-amber-50 to-orange-50 border-amber-200',
  }

  const selectedColors = {
    simple_explain: 'from-violet-100 to-purple-100 border-violet-400 ring-violet-200',
    compare_contrast: 'from-blue-100 to-cyan-100 border-blue-400 ring-blue-200',
    cause_effect: 'from-amber-100 to-orange-100 border-amber-400 ring-amber-200',
  }

  const handleSelect = (template) => {
    onTemplateSelect?.(template)
  }

  return (
    <div className="mb-4">
      <p className="text-sm font-medium text-gray-600 mb-2 flex items-center gap-1.5">
        <CuteIcon name="clipboard" size={16} />
        选择解释模板
        {recommendedTemplate && (
          <span className="text-xs text-violet-500 ml-2">
            (推荐：{recommendedTemplate.title})
          </span>
        )}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {templates.map((template) => {
          const isSelected = selectedTemplateId === template.id || (recommendedTemplate && recommendedTemplate.id === template.id && !selectedTemplateId)
          const isHovered = hoveredId === template.id
          const icon = templateIcons[template.id] || 'note'
          const bgClass = isSelected
            ? selectedColors[template.id] || 'from-violet-100 to-purple-100 border-violet-400 ring-violet-200'
            : templateColors[template.id] || 'from-gray-50 to-gray-100 border-gray-200'

          return (
            <div
              key={template.id}
              onMouseEnter={() => setHoveredId(template.id)}
              onMouseLeave={() => setHoveredId(null)}
              onClick={() => handleSelect(template)}
              className={`p-3 rounded-xl border bg-gradient-to-br cursor-pointer transition-all ${bgClass}
                ${isSelected ? 'ring-2 shadow-md' : 'hover:shadow-sm hover:border-gray-300'}
              `}
            >
              <div className="text-center mb-1">
                <span className="inline-flex text-violet-600"><CuteIcon name={icon} size={22} /></span>
              </div>
              <p className={`text-xs font-semibold text-center ${isSelected ? 'text-gray-800' : 'text-gray-600'}`}>
                {template.title}
              </p>

              {/* hover 显示引导问题 */}
              {isHovered && template.guideQuestions && (
                <div className="mt-2 pt-2 border-t border-gray-200/50">
                  <ul className="space-y-0.5">
                    {template.guideQuestions.map((q, i) => (
                      <li key={i} className="text-[10px] text-gray-500 leading-relaxed">
                        • {q}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
