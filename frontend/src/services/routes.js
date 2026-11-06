/**
 * routes — 前端业务路由构造器（单一来源）
 *
 * nextAction 与 reviewQueue 曾各写一份 ROUTE_MAP，值已经漂移：
 * reviewQueue 指向 /review/flashcard、/review/wrong-answer、/exam-paper，
 * 这三条在 App.jsx 里并不存在。actionRoute 当时无人消费，所以没炸；
 * 一旦接线就是 404 空白页。改为共用本模块，新增来源类型只改这里。
 *
 * 每个构造器返回字符串；带 id 时定位到具体条目，无 id 回落到列表页。
 */

export const ROUTE_MAP = {
  /** 错题详情 / 错题列表 */
  wrongAnswer: (id) => (id ? `/wrong-answers/${id}` : '/wrong-answers'),
  /** 复习页；id 作为上下文参数传入（页面当前不消费，保留以免后续改路由） */
  flashcard: (id) => (id ? `/review?type=flashcard&id=${id}` : '/review'),
  /** 考试计划 */
  exam: () => '/planner?tab=exams',
  /** 每日计划 */
  plannerTask: () => '/planner',
  /** 自适应路径；node 定位知识点 */
  weakKnowledge: (id) => (id ? `/adaptive-path?node=${id}` : '/adaptive-path'),
  /** 长期未复习的知识点，落地页与薄弱知识点一致 */
  staleKnowledge: (id) => (id ? `/adaptive-path?node=${id}` : '/adaptive-path'),
  /** 冷启动：录入第一道错题 */
  firstCapture: () => '/wrong-answers?capture=scan',
  /** 冷启动：新建笔记 */
  collectKnowledge: () => '/notes?action=new',
}
