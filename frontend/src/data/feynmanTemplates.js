/**
 * 费曼引导模板数据
 * 用于费曼学习法的步骤2（解释）引导
 * 3种模板：简单解释、对比分析、因果推导
 */

const feynmanTemplates = [
  {
    id: 'simple_explain',
    title: '简单解释模板',
    prompt: '请用自己的话解释XX，假设听众是完全不懂的朋友',
    guideQuestions: ['它是什么？', '为什么重要？', '举个生活中的例子'],
    targetConcepts: [], // AI 检测的核心概念列表（动态填充）
  },
  {
    id: 'compare_contrast',
    title: '对比分析模板',
    prompt: '请对比XX和YY的异同',
    guideQuestions: ['它们有什么相似之处？', '核心区别是什么？', '各自适用什么场景？'],
    targetConcepts: [],
  },
  {
    id: 'cause_effect',
    title: '因果推导模板',
    prompt: '请解释XX的原因和结果',
    guideQuestions: ['是什么导致了XX？', 'XX会带来什么后果？', '中间的机制是什么？'],
    targetConcepts: [],
  },
]

export default feynmanTemplates
