/**
 * demoKnowledge — 示例知识点数据，用户可主动加载
 *
 * StudyTrace 不再为新用户默认填充知识点。
 * 用户通过图谱页面的"加载示例"按钮或 API 调用 loadDemoKnowledge 手动加载。
 */

export const DEMO_GRAPH_NODES = [
  { isDemo: true, id: '1', label: '代数', group: 1, content: '代数是数学的重要分支，研究数、数量、关系与结构。', tags: ['数学', '基础'], category: 'concept', difficultyLevel: 1 },
  { isDemo: true, id: '2', label: '函数', group: 1, content: '函数描述变量之间的依赖关系，是代数的核心概念。', tags: ['数学', '核心'], category: 'concept', difficultyLevel: 2 },
  { isDemo: true, id: '3', label: '方程', group: 1, content: '方程是含有未知数的等式，是代数解题的基本工具。', tags: ['数学', '工具'], category: 'skill', difficultyLevel: 2 },
  { isDemo: true, id: '4', label: '几何', group: 2, content: '几何研究空间形状、大小和位置关系。', tags: ['数学', '基础'], category: 'concept', difficultyLevel: 1 },
  { isDemo: true, id: '5', label: '三角形', group: 2, content: '三角形是最基本的几何图形，有三条边和三个角。', tags: ['几何', '基础'], category: 'concept', difficultyLevel: 2 },
  { isDemo: true, id: '6', label: '圆', group: 2, content: '圆是平面上到定点距离等于定长的点的集合。', tags: ['几何', '基础'], category: 'concept', difficultyLevel: 2 },
  { isDemo: true, id: '7', label: '概率', group: 3, content: '概率研究随机事件发生的可能性大小。', tags: ['数学', '统计'], category: 'concept', difficultyLevel: 3 },
  { isDemo: true, id: '8', label: '统计', group: 3, content: '统计是收集、分析、解释数据的科学方法。', tags: ['数学', '数据'], category: 'method', difficultyLevel: 3 },
  { isDemo: true, id: '9', label: '一次函数', group: 1, content: '形如 y=kx+b 的函数，图像为一条直线。', tags: ['函数', '基础'], category: 'skill', difficultyLevel: 2 },
  { isDemo: true, id: '10', label: '二次函数', group: 1, content: '形如 y=ax²+bx+c 的函数，图像为抛物线。', tags: ['函数', '进阶'], category: 'skill', difficultyLevel: 3 },
  { isDemo: true, id: '11', label: '勾股定理', group: 2, content: '直角三角形中，两直角边平方和等于斜边平方。a²+b²=c²', tags: ['几何', '定理'], category: 'fact', difficultyLevel: 2 },
  { isDemo: true, id: '12', label: '相似三角形', group: 2, content: '对应角相等、对应边成比例的两个三角形。', tags: ['几何', '进阶'], category: 'concept', difficultyLevel: 3 },
]

export const DEMO_GRAPH_LINKS = [
  { source: '1', target: '2', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '1', target: '3', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '2', target: '9', label: '子类', strength: 2, linkType: 'hierarchy_child', direction: 'forward' },
  { source: '2', target: '10', label: '子类', strength: 2, linkType: 'hierarchy_child', direction: 'forward' },
  { source: '4', target: '5', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '4', target: '6', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '5', target: '11', label: '定理', strength: 2, linkType: 'prerequisite', direction: 'forward' },
  { source: '5', target: '12', label: '相关', strength: 2, linkType: 'related', direction: 'bidirectional' },
  { source: '7', target: '8', label: '相关', strength: 3, linkType: 'related', direction: 'bidirectional' },
  { source: '3', target: '9', label: '应用', strength: 2, linkType: 'related', direction: 'forward' },
  { source: '6', target: '5', label: '关联', strength: 1, linkType: 'parallel', direction: 'bidirectional' },
  { source: '9', target: '10', label: '进阶', strength: 2, linkType: 'prerequisite', direction: 'forward' },
]
