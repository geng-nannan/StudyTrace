/**
 * OnboardingStep — 引导步骤展示卡片
 */
export default function OnboardingStep({ num, title, description }) {
  return (
    <div className="bg-white rounded-xl p-4 border border-blue-100">
      <div className="flex items-center gap-3 mb-2">
        <span className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
          {num}
        </span>
        <span className="font-semibold text-gray-800">{title}</span>
      </div>
      <p className="text-sm text-gray-500 leading-relaxed pl-10">{description}</p>
    </div>
  )
}
