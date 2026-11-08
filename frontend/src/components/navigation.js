/**
 * 导航配置唯一来源（ST-P1-04）
 *
 * 桌面侧边栏、移动端底部导航、「更多」面板与文档守卫都从这里读，
 * 避免三份列表各写各的（历史上移动端只有 4 项，设置/分析/复习在窄屏不可达）。
 *
 * 约束：
 * - 标签必须与 PRODUCT_TERMS 一致，移动端不得为了塞下而截断命名（费曼 ≠ 费曼学习）。
 * - 只放路由入口；备份/帮助这类「动作」由 Layout 作为 button 渲染，不进 path 表。
 */
// 按图标子路径导入：这里是全站导航的共享模块，从桶导入会把 7000+ 图标的编译与
// 求值成本摊到每一个引用到导航的页面（本机实测桶冷加载 ≈744ms）。
import { ChartBar } from '@phosphor-icons/react/dist/icons/ChartBar'
import { Notebook } from '@phosphor-icons/react/dist/icons/Notebook'
import { Target } from '@phosphor-icons/react/dist/icons/Target'
import { Lightbulb } from '@phosphor-icons/react/dist/icons/Lightbulb'
import { ChatCircleText } from '@phosphor-icons/react/dist/icons/ChatCircleText'
import { Gear } from '@phosphor-icons/react/dist/icons/Gear'
import { ChartLineUp } from '@phosphor-icons/react/dist/icons/ChartLineUp'
import { Cards } from '@phosphor-icons/react/dist/icons/Cards'
import { ArrowsClockwise } from '@phosphor-icons/react/dist/icons/ArrowsClockwise'
import { Exam } from '@phosphor-icons/react/dist/icons/Exam'
import { CalendarDots } from '@phosphor-icons/react/dist/icons/CalendarDots'
import { Graph } from '@phosphor-icons/react/dist/icons/Graph'
import { DotsThree as DotsThreeIcon } from '@phosphor-icons/react/dist/icons/DotsThree'
import { PRODUCT_TERMS } from '../config/product.js'

/**
 * 桌面侧边栏一级入口（顺序即文档里的「五个一级入口」）
 * @type {{ path: string, label: string, icon: Function }[]}
 */
export const NAV_ITEMS = Object.freeze([
  { path: '/dashboard', label: '今日', icon: ChartBar },
  { path: '/notes', label: PRODUCT_TERMS.notes, icon: Notebook },
  { path: '/wrong-answers', label: PRODUCT_TERMS.wrongAnswers, icon: Target },
  { path: '/feynman', label: '费曼学习', icon: Lightbulb },
  { path: '/reflections', label: '学习反思', icon: ChatCircleText },
])

/** 「更多」面板里的二级功能入口（移动端必需，桌面由页面内入口提供） */
export const MORE_NAV_SECTIONS = Object.freeze([
  Object.freeze({
    title: '学习',
    items: Object.freeze([
      Object.freeze({ path: '/review', label: '统一复习', icon: ArrowsClockwise }),
      Object.freeze({ path: '/flashcards', label: '闪卡', icon: Cards }),
      Object.freeze({ path: '/exam-papers', label: '考试与作答记录', icon: Exam }),
      Object.freeze({ path: '/planner', label: '学习计划', icon: CalendarDots }),
      Object.freeze({ path: '/adaptive-path', label: '知识结构', icon: Graph }),
      // 第 5 个一级入口在窄屏放不进底部栏，必须在这里可达（历史上它只在桌面侧边栏）
      Object.freeze({ path: '/reflections', label: '学习反思', icon: ChatCircleText }),
    ]),
  }),
  Object.freeze({
    title: '系统',
    items: Object.freeze([
      Object.freeze({ path: '/analytics', label: '统计分析', icon: ChartLineUp }),
      Object.freeze({ path: '/settings', label: '设置', icon: Gear }),
    ]),
  }),
])

/** 移动端底部导航：高频项 + 「更多」。标签与 NAV_ITEMS 完全一致，不截断。 */
export const MOBILE_NAV = Object.freeze([
  ...NAV_ITEMS.slice(0, 3).map(item => Object.freeze({ ...item, type: 'link' })),
  // 第 4 项保持在底部栏（高频），标签不做「费曼」这种截断
  Object.freeze({ ...NAV_ITEMS[3], type: 'link' }),
  Object.freeze({ type: 'more', label: '更多', path: null, icon: DotsThreeIcon }),
])

/**
 * 判断某路径是否属于导航项的激活范围
 *
 * 旧实现是 pathname === path 精确匹配，进入 /notes/:id 或 /wrong-answers/:id
 * 后父级入口高亮丢失。这里按「等于或以其为前缀且下一字符是 /」判断，
 * 避免 /notes-archive 被误判成 /notes 的子路由。
 *
 * @param {string} pathname
 * @param {string} path
 * @returns {boolean}
 */
export function isNavItemActive(pathname, path) {
  if (!pathname || !path) return false
  if (pathname === path) return true
  return pathname.startsWith(path + '/')
}

/**
 * 某路径是否命中「更多」面板里的某项（用于移动端「更多」按钮高亮）
 * @param {string} pathname
 * @returns {boolean}
 */
export function isMoreNavActive(pathname) {
  return MORE_NAV_SECTIONS.some(section => section.items.some(item => isNavItemActive(pathname, item.path)))
}

/** 「更多」面板里所有可路由路径（测试与文档守卫用） */
export const MORE_NAV_PATHS = Object.freeze(
  MORE_NAV_SECTIONS.flatMap(section => section.items.map(item => item.path))
)

export default {
  NAV_ITEMS,
  MOBILE_NAV,
  MORE_NAV_SECTIONS,
  MORE_NAV_PATHS,
  isNavItemActive,
  isMoreNavActive,
}
