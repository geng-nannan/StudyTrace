import { useState, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import PageTransition from '../components/PageTransition.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import SortableList from '../components/SortableList.jsx'
import CuteIcon from '../components/CuteIcon.jsx'
import { getDailyPrompts, getWeeklyPrompts, getMonthlyPrompts } from '../data/reflectionPrompts.js'
import { useModalA11y } from '../hooks/useModalA11y.js'

const TYPE_CONFIG = {
  daily: { label: '每日反思', icon: 'note', badgeClass: 'bg-blue-100 text-blue-700' },
  weekly: { label: '每周反思', icon: 'analytics', badgeClass: 'bg-amber-100 text-amber-700' },
  monthly: { label: '每月反思', icon: 'calendar', badgeClass: 'bg-purple-100 text-purple-700' },
}

// 页头按钮沿用错题库的样式：主操作实心、次操作描边，保证两个页面观感一致
const BTN_PRIMARY = 'apple-touch px-5 py-2.5 bg-primary text-white font-medium rounded-xl hover:bg-primary/90 transition-all shadow-sm inline-flex items-center gap-2 whitespace-nowrap'
const BTN_SECONDARY = 'apple-touch px-5 py-2.5 bg-white text-primary border border-primary font-medium rounded-xl hover:bg-primary/5 transition-all shadow-sm inline-flex items-center gap-2 whitespace-nowrap'

export default function Reflections() {
  const reflections = useStore(s => s.reflections)
  const addReflection = useStore(s => s.addReflection)
  const updateReflection = useStore(s => s.updateReflection)
  const deleteReflection = useStore(s => s.deleteReflection)
  const reorderReflections = useStore(s => s.reorderReflections)

  const [showEditor, setShowEditor] = useState(false)
  const [editingId, setEditingId] = useState(null) // null = 新建，非 null = 编辑

  // ST-P1-05：反思编辑器弹窗的 a11y 绑定（必须在 showEditor 之后）
  const editorModalA11y = useModalA11y({ open: showEditor, onClose: () => setShowEditor(false) })
  const [draft, setDraft] = useState({ title: '', content: '', type: 'daily', prompts: [], answers: [], mode: 'free' })
  const [oridSteps, setOridSteps] = useState({ O: '', R: '', I: '', D: '' })
  const [activeTab, setActiveTab] = useState('all') // 'all' | 'daily' | 'weekly' | 'monthly'
  const [confirmState, setConfirmState] = useState(null)
  const [aiFeedback, setAiFeedback] = useState({ source: '', text: '' })
  const [aiFeedbackLoading, setAiFeedbackLoading] = useState(false)
  const [aiFeedbackError, setAiFeedbackError] = useState('')

  const aiReflectionText = useMemo(() => {
    const answeredPrompts = (draft.prompts || [])
      .filter(prompt => prompt.answer?.trim())
      .map(prompt => `${prompt.question}\n${prompt.answer}`)
    const reflectionContent = draft.mode === 'orid'
      ? Object.entries(oridSteps).map(([key, value]) => `${key}: ${value}`).filter(item => !item.endsWith(': ')).join('\n')
      : draft.content
    return [reflectionContent, ...answeredPrompts].filter(Boolean).join('\n\n').trim()
  }, [draft, oridSteps])

  const handleAiFeedback = async () => {
    if (!aiReflectionText || aiFeedbackLoading) return
    setAiFeedbackLoading(true)
    setAiFeedbackError('')
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const result = await aiClient.quiz({
        question: `请作为学习复盘助手，对这篇${TYPE_CONFIG[draft.type]?.label || '学习'}反思给出 150 字以内的具体反馈。指出一个从原文能看出的收获或模式、一个值得继续追问的问题、一个可执行的下一步。只依据原文，不要臆测成绩、性格或心理原因，也不要重复原文。以下是用户主动提交的反思内容：\n${JSON.stringify({ title: draft.title, content: aiReflectionText.slice(0, 8000) })}`,
      })
      if (!result?.answer) throw new Error(result?.error || 'AI 没有返回复盘建议')
      setAiFeedback({ source: aiReflectionText, text: result.answer })
    } catch (err) {
      setAiFeedbackError(err.message || '生成失败，请稍后重试')
    } finally {
      setAiFeedbackLoading(false)
    }
  }

  // 按类型筛选
  const filtered = useMemo(() => {
    if (activeTab === 'all') return reflections
    return reflections.filter(r => r.type === activeTab)
  }, [reflections, activeTab])

  // 按更新时间排序（最新的在前）
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
  }, [filtered])

  const handleNew = (type = 'daily') => {
    // 根据类型获取提示
    let prompts
    if (type === 'daily') prompts = getDailyPrompts()
    else if (type === 'weekly') prompts = getWeeklyPrompts()
    else prompts = getMonthlyPrompts()

    setDraft({
      title: `${TYPE_CONFIG[type].label} - ${new Date().toLocaleDateString('zh-CN')}`,
      content: '',
      type,
      prompts: prompts.map(p => ({ ...p, answer: '' })),
      answers: [],
    })
    setEditingId(null)
    setShowEditor(true)
  }

  const handleEdit = (ref) => {
    setDraft({
      title: ref.title,
      content: ref.content || '',
      type: ref.type || 'daily',
      prompts: ref.prompts || [],
      answers: ref.answers || [],
    })
    setEditingId(ref.id)
    setShowEditor(true)
  }

  const handleSave = () => {
    if (!draft.title.trim()) return
    // Phase 4: ORID 模式 — 将步骤合并到 content
    const oridContent = draft.mode === 'orid'
      ? `## O · 客观事实\n${oridSteps.O || ''}\n\n## R · 感受反应\n${oridSteps.R || ''}\n\n## I · 诠释意义\n${oridSteps.I || ''}\n\n## D · 决定行动\n${oridSteps.D || ''}`
      : draft.content
    const payload = {
      title: draft.title,
      content: oridContent,
      prompts: draft.prompts,
      answers: draft.answers,
      type: draft.type,
      oridSteps: draft.mode === 'orid' ? { ...oridSteps } : null,
    }
    if (editingId) {
      updateReflection(editingId, payload)
    } else {
      addReflection(payload)
    }
    setShowEditor(false)
    setDraft({ title: '', content: '', type: 'daily', prompts: [], answers: [], mode: 'free' })
    setOridSteps({ O: '', R: '', I: '', D: '' })
    setEditingId(null)
  }

  const handleDelete = (id) => {
    setConfirmState({
      title: '删除反思日记',
      message: '确定要删除这篇反思日记吗？此操作不可撤销。',
      danger: true,
      onConfirm: () => {
        deleteReflection(id)
        if (editingId === id) {
          setShowEditor(false)
          setEditingId(null)
        }
      },
    })
  }

  const handlePromptAnswer = (index, answer) => {
    const updated = [...draft.prompts]
    updated[index] = { ...updated[index], answer }
    setDraft({ ...draft, prompts: updated })
  }

  return (
    <PageTransition>
      <div className="p-8 max-w-6xl mx-auto">
        {/* 页面标题 */}
        <div className="flex items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
              <CuteIcon name="note" size={28} className="text-indigo-600" />
              反思日记
            </h1>
            <p className="text-sm text-gray-500 mt-1">通过反思深化学习，培养元认知能力</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              onClick={() => handleNew('daily')}
              className={BTN_PRIMARY}
            >
              <CuteIcon name="note" size={16} />
              每日反思
            </button>
            <button
              onClick={() => handleNew('weekly')}
              className={BTN_SECONDARY}
            >
              <CuteIcon name="analytics" size={16} />
              每周反思
            </button>
            <button
              onClick={() => handleNew('monthly')}
              className={BTN_SECONDARY}
            >
              <CuteIcon name="calendar" size={16} />
              每月反思
            </button>
          </div>
        </div>

        {/* 类型筛选 */}
        <div className="flex gap-2 mb-6">
          {[
            { key: 'all', label: '全部' },
            { key: 'daily', label: '每日', icon: 'note' },
            { key: 'weekly', label: '每周', icon: 'analytics' },
            { key: 'monthly', label: '每月', icon: 'calendar' },
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${
                activeTab === tab.key
                  ? 'bg-primary text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {tab.icon && <CuteIcon name={tab.icon} size={16} />}
              {tab.label}
            </button>
          ))}
        </div>

        {/* 反思列表 */}
        {sorted.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <div className="mb-4 flex justify-center text-gray-300"><CuteIcon name="note" size={60} /></div>
            <p className="text-lg mb-2">还没有反思日记</p>
            <p>点击右上角按钮，开始你的第一篇反思吧！</p>
          </div>
        ) : (
          <SortableList
            items={sorted}
            onReorder={reorderReflections}
            getItemKey={(ref) => ref.id}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 outline-none"
            renderItem={(ref) => {
              const config = TYPE_CONFIG[ref.type] || TYPE_CONFIG.daily
              return (
                <div
                  className="apple-touch bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-all cursor-pointer"
                  onClick={() => handleEdit(ref)}
                >
                  <div className="flex items-center gap-2 mb-3">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium inline-flex items-center gap-1 ${config.badgeClass}`}>
                      <CuteIcon name={config.icon} size={14} />
                      {config.label}
                    </span>
                    <span className="text-xs text-gray-400 ml-auto">
                      {new Date(ref.updatedAt || ref.createdAt).toLocaleDateString('zh-CN')}
                    </span>
                  </div>
                  <h3 className="font-bold text-gray-800 mb-2 line-clamp-1">{ref.title}</h3>
                  {ref.content && (
                    <p className="text-sm text-gray-500 line-clamp-3 mb-3">{ref.content}</p>
                  )}
                  {ref.prompts && ref.prompts.length > 0 && (
                    <p className="text-xs text-gray-400 flex items-center gap-1">
                      <CuteIcon name="insight" size={14} />
                      包含 {ref.prompts.length} 个引导问题
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-50">
                    <button
                      onClick={(e) => { e.stopPropagation(); handleEdit(ref) }}
                      className="text-xs text-primary hover:underline"
                    >
                      编辑
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDelete(ref.id) }}
                      className="text-xs text-red-500 hover:underline ml-auto"
                    >
                      删除
                    </button>
                  </div>
                </div>
              )
            }}
          />
        )}

        {/* 编辑器弹窗 */}
        {showEditor && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowEditor(false)} onKeyDown={editorModalA11y.onOverlayKeyDown}>
            <div ref={editorModalA11y.containerRef} role="dialog" aria-modal="true" aria-labelledby="reflection-editor-title" tabIndex={-1}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden" onClick={e => e.stopPropagation()}>
              {/* 标题栏 */}
              <div className="flex items-center justify-between p-6 border-b border-gray-100">
                <h2 id="reflection-editor-title" className="text-xl font-bold text-gray-800">
                  {editingId ? '编辑反思' : `新建${TYPE_CONFIG[draft.type].label}`}
                </h2>
                <button onClick={() => setShowEditor(false)} aria-label="关闭反思编辑器" className="text-gray-400 hover:text-gray-600 text-2xl min-h-[24px] min-w-[24px]">✕</button>
              </div>

              <div className="overflow-y-auto max-h-[75vh]">
                {/* 标题输入 */}
                <div className="p-6 border-b border-gray-50">
                  <input
                    type="text"
                    value={draft.title}
                    onChange={e => setDraft({ ...draft, title: e.target.value })}
                    placeholder="反思标题..."
                    className="w-full text-2xl font-bold outline-none placeholder-gray-300"
                  />
                  {/* Phase 4: ORID 模式切换 */}
                  <div className="flex items-center gap-2 mt-3">
                    <button
                      onClick={() => setDraft({ ...draft, mode: 'free' })}
                      className={`text-xs px-3 py-1.5 rounded-full transition-colors inline-flex items-center gap-1.5 ${draft.mode !== 'orid' ? 'bg-primary/10 text-primary' : 'bg-gray-100 text-gray-500'}`}
                    >
                      <CuteIcon name="pen" size={14} />
                      自由书写
                    </button>
                    <button
                      onClick={() => setDraft({ ...draft, mode: 'orid' })}
                      className={`text-xs px-3 py-1.5 rounded-full transition-colors inline-flex items-center gap-1.5 ${draft.mode === 'orid' ? 'bg-primary/10 text-primary' : 'bg-gray-100 text-gray-500'}`}
                    >
                      <CuteIcon name="compass" size={14} />
                      ORID 结构引导
                    </button>
                  </div>
                </div>

                {/* Phase 4: ORID 四步引导 */}
                {draft.mode === 'orid' && (
                  <div className="p-6 border-b border-gray-100 bg-gradient-to-br from-purple-50/50 to-indigo-50/50 space-y-4">
                    <p className="text-xs text-gray-500 mb-2">ORID 焦点讨论法 — 从事实到行动的深度反思</p>
                    {[
                      { key: 'O', label: 'O · 客观事实', placeholder: '今天学习了什么具体内容？哪些知识点是新的？', hint: 'Objective：记录事实，不评价' },
                      { key: 'R', label: 'R · 感受反应', placeholder: '学习过程中什么让你印象深刻？什么让你困惑或兴奋？', hint: 'Reflective：捕捉情绪和直觉反应' },
                      { key: 'I', label: 'I · 诠释意义', placeholder: '这让你联想到了什么？有什么新的理解和洞察？', hint: 'Interpretive：挖掘深层意义和连接' },
                      { key: 'D', label: 'D · 决定行动', placeholder: '下次学习你会怎么做？有什么具体的改进计划？', hint: 'Decisional：转化为可执行的行动' },
                    ].map(step => (
                      <div key={step.key} className="bg-white rounded-lg p-4 border border-gray-100">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-sm font-bold text-indigo-600">{step.label}</span>
                          <span className="text-[10px] text-gray-400">{step.hint}</span>
                        </div>
                        <textarea
                          value={oridSteps[step.key]}
                          onChange={e => setOridSteps({ ...oridSteps, [step.key]: e.target.value })}
                          placeholder={step.placeholder}
                          rows={2}
                          className="w-full text-sm outline-none resize-none placeholder-gray-300"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* 引导问题（如果有） */}
                {draft.prompts && draft.prompts.length > 0 && (
                  <div className="p-6 border-b border-gray-100 bg-gradient-to-br from-blue-50/50 to-indigo-50/50">
                    <h3 className="text-sm font-semibold text-gray-700 mb-4 flex items-center gap-1.5"><CuteIcon name="insight" size={16} />引导问题（帮助你深入反思）</h3>
                    <div className="space-y-4">
                      {draft.prompts.map((p, i) => (
                        <div key={i} className="bg-white rounded-lg p-4 border border-gray-100">
                          <p className="text-sm font-medium text-gray-800 mb-2">
                            Q{i + 1}. {p.question}
                            <span className="ml-2 text-xs text-gray-400 font-normal">({p.category})</span>
                          </p>
                          <textarea
                            value={p.answer || ''}
                            onChange={e => handlePromptAnswer(i, e.target.value)}
                            placeholder="在这里写下你的思考..."
                            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                            rows={2}
                          />
                          {p.followUp && (
                            <p className="text-xs text-gray-400 mt-2 italic flex items-start gap-1"><CuteIcon name="help" size={14} className="mt-0.5" />追问：{p.followUp}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 自由反思内容 */}
                <div className="p-6">
                  <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-1.5">
                    <CuteIcon name="note" size={16} />
                    {draft.prompts && draft.prompts.length > 0 ? '自由补充（可选）' : '反思内容'}
                  </h3>
                  <textarea
                    value={draft.content}
                    onChange={e => setDraft({ ...draft, content: e.target.value })}
                    placeholder="在这里写下你的反思...\n\n提示：你可以描述今天的学习过程、收获、困惑，以及明天可以改进的地方。"
                    className="w-full px-4 py-3 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-primary/50 resize-none min-h-[200px] text-sm leading-relaxed"
                    rows={8}
                  />
                </div>
                {aiFeedback.source === aiReflectionText && aiFeedback.text && (
                  <section aria-label="AI 反思建议" className="mx-6 mb-6 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
                    <h3 className="text-sm font-semibold text-indigo-900 mb-2 flex items-center gap-1.5"><CuteIcon name="brain" size={16} />AI 复盘建议</h3>
                    <p className="text-sm text-gray-700 leading-6 whitespace-pre-wrap">{aiFeedback.text}</p>
                  </section>
                )}
                {aiFeedbackError && <p role="alert" className="mx-6 mb-4 text-sm text-rose-600">{aiFeedbackError}</p>}
              </div>

              {/* 底部操作栏 */}
              <div className="flex items-center justify-between p-6 border-t border-gray-100 bg-gray-50">
                <div className="text-xs text-gray-400 flex items-center gap-1.5">
                  <CuteIcon name={TYPE_CONFIG[draft.type]?.icon || 'note'} size={14} />
                  <span>
                    {draft.type === 'daily' && '每日反思帮助你养成反思习惯，只需 3-5 分钟'}
                    {draft.type === 'weekly' && '每周反思帮你回顾一周的学习，发现规律和进步'}
                    {draft.type === 'monthly' && '每月深度反思，调整学习策略和方向'}
                  </span>
                </div>
                <button
                  onClick={handleAiFeedback}
                  disabled={!aiReflectionText || aiFeedbackLoading}
                  title="点击后会把当前反思内容发送给已配置的 AI；建议不会自动保存"
                  className="px-3 py-2 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors text-sm disabled:opacity-50"
                >
                  {aiFeedbackLoading ? '生成中…' : 'AI 复盘建议'}
                </button>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowEditor(false)}
                    className="px-5 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors text-sm"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSave}
                    className="px-5 py-2.5 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors text-sm font-medium inline-flex items-center gap-2"
                  >
                    <CuteIcon name="check" size={16} />
                    保存反思
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      {/* 确认弹窗 */}
      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title}
        message={confirmState?.message}
        danger={confirmState?.danger}
        onConfirm={() => { confirmState?.onConfirm(); setConfirmState(null) }}
        onCancel={() => setConfirmState(null)}
      />
    </PageTransition>
  )
}
