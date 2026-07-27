/**
 * 反思日记 - 引导问题数据库
 * 基于反思性学习理论（Reflective Learning Theory）
 *
 * 问题设计原则：
 * 1. 促进深度思考（为什么、如何、如果）
 * 2. 连接新旧知识
 * 3. 反思学习策略
 * 4. 情感与动机反思
 */

const REFLECTION_PROMPTS = {
  // ==================== 每日反思（3-5 个问题）====================
  daily: [
    {
      id: 'what_learned',
      question: '今天你学到的最重要的概念或技能是什么？',
      category: '知识获取',
      followUp: '你能用自己的话解释它吗？',
    },
    {
      id: 'how_understand',
      question: '你是怎样理解这个概念的？能举一个例子吗？',
      category: '理解深度',
      followUp: '这个例子是否恰当？有没有更好的例子？',
    },
    {
      id: 'confusion',
      question: '今天的学习中，哪个部分让你感到困惑或困难？',
      category: '元认知',
      followUp: '你认为为什么会有这个困惑？需要什么帮助？',
    },
    {
      id: 'connect_old',
      question: '今天学到的知识，和你已经知道的哪些知识有关联？',
      category: '知识连接',
      followUp: '这种关联如何帮助你更好地理解新知识？',
    },
    {
      id: 'real_life',
      question: '你能将今天学到的知识与实际生活联系起来吗？',
      category: '应用能力',
      followUp: '在什么样的场景下会用到这个知识？',
    },
    {
      id: 'learn_method',
      question: '今天使用了哪些学习方法？哪些方法最有效？',
      category: '学习策略',
      followUp: '明天你会尝试什么新的学习方法？',
    },
    {
      id: 'emotion',
      question: '今天学习时，你的情绪状态如何？这对学习有影响吗？',
      category: '情感反思',
      followUp: '如何调整情绪状态来提高学习效率？',
    },
  ],

  // ==================== 每周反思（5-7 个问题）====================
  weekly: [
    {
      id: 'week_achievement',
      question: '本周最大的学习收获是什么？',
      category: '成就反思',
      followUp: '这个收获对你意味着什么？',
    },
    {
      id: 'week_goal',
      question: '本周的学习目标完成了吗？如果没有，原因是什么？',
      category: '目标管理',
      followUp: '下周你会如何调整目标？',
    },
    {
      id: 'week_method',
      question: '本周尝试了哪些新的学习方法或技巧？',
      category: '方法探索',
      followUp: '这些方法的效果如何？会继续使用吗？',
    },
    {
      id: 'week_connection',
      question: '本周学习的不同知识点之间，你发现了什么联系？',
      category: '知识网络',
      followUp: '这些联系如何帮助你构建知识体系？',
    },
    {
      id: 'week_challenge',
      question: '本周遇到的最大学习挑战是什么？你是如何应对的？',
      category: '挑战应对',
      followUp: '如果再次遇到类似挑战，你会怎么做？',
    },
    {
      id: 'week_time',
      question: '本周的学习时间分配合理吗？哪些时段效率最高？',
      category: '时间管理',
      followUp: '下周如何优化时间分配？',
    },
    {
      id: 'week_motivation',
      question: '本周学习的动力来源是什么？有哪些时刻感到无聊或疲倦？',
      category: '动机反思',
      followUp: '如何保持长期的学习动机？',
    },
  ],

  // ==================== 每月反思（深度反思）====================
  monthly: [
    {
      id: 'month_growth',
      question: '本月相比上月，你在哪些方面有了明显的进步？',
      category: '成长追踪',
      followUp: '这些进步是如何取得的？',
    },
    {
      id: 'month_knowledge',
      question: '本月构建的知识体系中，最核心的部分是什么？',
      category: '知识体系',
      followUp: '这个体系是否完整？有哪些漏洞？',
    },
    {
      id: 'month_habit',
      question: '本月养成了哪些好的学习习惯？哪些习惯还需要改进？',
      category: '习惯养成',
      followUp: '如何在下个月巩固好习惯、改进坏习惯？',
    },
    {
      id: 'month_interest',
      question: '本月最让你感到好奇或兴奋的学习内容是什么？',
      category: '兴趣探索',
      followUp: '如何将这个兴趣深入到更高的层次？',
    },
    {
      id: 'month_teach',
      question: '如果你要将本月学到的知识教给别人，你会如何组织内容？',
      category: '费曼技巧',
      followUp: '在"教学"过程中，你发现了自己哪些理解上的不足？',
    },
  ],

  // ==================== 情景化反思（基于学习活动触发）====================
  after_review: [
    {
      id: 'review_feeling',
      question: '复习这些闪卡时，你的感受如何？',
      category: '情感体验',
      followUp: '哪些卡片让你感到自信？哪些让你犹豫？',
    },
    {
      id: 'review_strategy',
      question: '复习时，你使用了什么记忆策略？',
      category: '记忆策略',
      followUp: '这些策略有效吗？如何改进？',
    },
  ],

  after_note: [
    {
      id: 'note_value',
      question: '这篇笔记对你来说有什么价值？',
      category: '知识价值',
      followUp: '它会如何帮助你未来的学习或应用？',
    },
    {
      id: 'note_structure',
      question: '这篇笔记的结构清晰吗？如何改进它？',
      category: '笔记方法',
      followUp: '你最喜欢的笔记方法是什么？',
    },
  ],

  after_graph: [
    {
      id: 'graph_understanding',
      question: '通过知识图谱，你对知识体系有什么新的理解？',
      category: '系统思考',
      followUp: '有哪些之前没发现的联系现在看到了？',
    },
  ],
}

/**
 * 获取今日反思提示（3-5 个随机问题）
 */
export function getDailyPrompts() {
  const all = REFLECTION_PROMPTS.daily
  const shuffled = [...all].sort(() => 0.5 - Math.random())
  return shuffled.slice(0, 3 + Math.floor(Math.random() * 3)) // 3-5 个
}

/**
 * 获取本周反思提示（5-7 个问题）
 */
export function getWeeklyPrompts() {
  const all = REFLECTION_PROMPTS.weekly
  const shuffled = [...all].sort(() => 0.5 - Math.random())
  return shuffled.slice(0, 5 + Math.floor(Math.random() * 3)) // 5-7 个
}

/**
 * 获取本月反思提示（深度反思）
 */
export function getMonthlyPrompts() {
  return REFLECTION_PROMPTS.monthly
}

/**
 * 根据学习活动获取情景化提示
 */
export function getContextualPrompts(contextType) {
  const key = contextType.startsWith('after_') ? contextType : `after_${contextType}`
  return REFLECTION_PROMPTS[key] || []
}

/**
 * 获取所有提示的分类列表（用于设置或浏览）
 */
export function getAllCategories() {
  const categories = new Set()
  Object.values(REFLECTION_PROMPTS).forEach(arr => {
    arr.forEach(p => categories.add(p.category))
  })
  return Array.from(categories)
}

export default REFLECTION_PROMPTS
