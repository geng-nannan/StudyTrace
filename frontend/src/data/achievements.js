/**
 * 学习成就系统 - 成就定义
 * 基于自我效能感理论（班杜拉）和内在动机理论
 */
import { toLocalDateKey } from '../utils/date.js'
import { SCORE_BANDS } from '../domain/scoring.js'

const ACHIEVEMENTS = [
  // ==================== 笔记成就 ====================
  {
    id: 'first_note',
    title: '知识探索者',
    description: '创建第一篇笔记',
    icon: '📝',
    condition: (state) => state.notes.length >= 1,
    reward: '解锁基础学习徽章',
  },
  {
    id: 'notes_10',
    title: '知识收集家',
    description: '创建 10 篇笔记',
    icon: '📚',
    condition: (state) => state.notes.length >= 10,
    reward: '学习动力 +10%',
  },
  {
    id: 'notes_50',
    title: '知识大师',
    description: '创建 50 篇笔记',
    icon: '🎓',
    condition: (state) => state.notes.length >= 50,
    reward: '解锁大师头像框',
  },
  {
    id: 'notes_100',
    title: '知识巨匠',
    description: '创建 100 篇笔记',
    icon: '👑',
    condition: (state) => state.notes.length >= 100,
    reward: '解锁至尊称号',
  },

  // ==================== 复习成就 ====================
  {
    id: 'first_review',
    title: '复习新手',
    description: '首次完成卡片复习',
    icon: '🃏',
    condition: (state) => state.reviewLog.length >= 1,
    reward: '解锁复习系统',
  },
  {
    id: 'review_100',
    title: '复习达人',
    description: '完成 100 次复习',
    icon: '🧠',
    condition: (state) => state.reviewLog.length >= 100,
    reward: '记忆力提升 +20%',
  },
  {
    id: 'review_500',
    title: '记忆大师',
    description: '完成 500 次复习',
    icon: '🧿',
    condition: (state) => state.reviewLog.length >= 500,
    reward: '解锁黄金记忆徽章',
  },
  {
    id: 'review_streak_7',
    title: '坚持不懈',
    description: '连续 7 天完成复习',
    icon: '🔥',
    condition: (state) => {
      if (state.streak.current >= 7) return true
      // 检查最近 7 天是否有复习记录
      const last7Days = Array.from({ length: 7 }, (_, i) => {
        const d = new Date()
        d.setDate(d.getDate() - i)
        return toLocalDateKey(d)
      })
      const reviewDates = new Set(state.reviewLog.map(l => toLocalDateKey(new Date(l.timestamp))))
      return last7Days.every(day => reviewDates.has(day))
    },
    reward: '解锁火焰动画特效',
  },

  // ==================== 闪卡成就 ====================
  {
    id: 'first_flashcard',
    title: '闪卡初学者',
    description: '创建第一张闪卡',
    icon: '🎴',
    condition: (state) => state.flashcards.length >= 1,
    reward: '解锁主动回忆法',
  },
  {
    id: 'flashcards_50',
    title: '闪卡大师',
    description: '创建 50 张闪卡',
    icon: '🎯',
    condition: (state) => state.flashcards.length >= 50,
    reward: '解锁高级学习策略',
  },
  {
    id: 'flashcard_master',
    title: '闪卡收藏家',
    description: '收藏 10 张闪卡',
    icon: '⭐',
    condition: (state) => (state.starredCards || []).length >= 10,
    reward: '解锁收藏夹视图',
  },

  // ==================== 连续学习成就 ====================
  {
    id: 'streak_3',
    title: '学习启程',
    description: '连续学习 3 天',
    icon: '🌱',
    condition: (state) => state.streak.current >= 3,
    reward: '学习动力 +15%',
  },
  {
    id: 'streak_7',
    title: '一周坚持',
    description: '连续学习 7 天',
    icon: '🌟',
    condition: (state) => state.streak.current >= 7,
    reward: '解锁坚持徽章',
  },
  {
    id: 'streak_30',
    title: '月度学霸',
    description: '连续学习 30 天',
    icon: '🏆',
    condition: (state) => state.streak.current >= 30,
    reward: '解锁学霸专属头像框',
  },
  {
    id: 'streak_100',
    title: '百日坚持',
    description: '连续学习 100 天',
    icon: '💎',
    condition: (state) => state.streak.current >= 100,
    reward: '解锁钻石终身成就',
  },

  // ==================== 知识图谱成就 ====================
  {
    id: 'first_graph',
    title: '知识可视化',
    description: '首次使用知识图谱',
    icon: '🕸️',
    condition: (state) => state.graphNodes.length > 12, // 默认有 12 个节点
    reward: '解锁知识网络视图',
  },
  {
    id: 'graph_nodes_20',
    title: '知识架构师',
    description: '在知识图谱中添加 20 个节点',
    icon: '🏗️',
    condition: (state) => state.graphNodes.length >= 20,
    reward: '解锁高级图谱布局',
  },
  {
    id: 'graph_nodes_50',
    title: '知识网络大师',
    description: '在知识图谱中添加 50 个节点',
    icon: '🌐',
    condition: (state) => state.graphNodes.length >= 50,
    reward: '解锁图谱导出功能',
  },

  // ==================== 番茄钟成就 ====================
  {
    id: 'pomodoro_10',
    title: '专注新手',
    description: '完成 10 次番茄钟',
    icon: '🍅',
    condition: (state) => state.pomodoroSessions.filter(s => s.completed).length >= 10,
    reward: '解锁专注力分析',
  },
  {
    id: 'pomodoro_50',
    title: '专注达人',
    description: '完成 50 次番茄钟',
    icon: '⏰',
    condition: (state) => state.pomodoroSessions.filter(s => s.completed).length >= 50,
    reward: '解锁时间管理大师视图',
  },
  {
    id: 'pomodoro_100',
    title: '时间管理大师',
    description: '完成 100 次番茄钟',
    icon: '⌛',
    condition: (state) => state.pomodoroSessions.filter(s => s.completed).length >= 100,
    reward: '解锁黄金番茄徽章',
  },

  // ==================== 学习时长成就 ====================
  {
    id: 'study_time_10h',
    title: '勤奋学者',
    description: '累计学习时长超过 10 小时',
    icon: '📖',
    condition: (state) => {
      const totalMinutes = Object.values(state.studyTime || {}).reduce((sum, m) => sum + m, 0)
      return totalMinutes >= 600 // 10 小时 = 600 分钟
    },
    reward: '解锁学习统计今日学习',
  },
  {
    id: 'study_time_50h',
    title: '学习狂人',
    description: '累计学习时长超过 50 小时',
    icon: '🤓',
    condition: (state) => {
      const totalMinutes = Object.values(state.studyTime || {}).reduce((sum, m) => sum + m, 0)
      return totalMinutes >= 3000 // 50 小时 = 3000 分钟
    },
    reward: '解锁狂人专属称号',
  },
  {
    id: 'daily_2h',
    title: '每日突破',
    description: '单日学习超过 2 小时',
    icon: '💪',
    condition: (state) => {
      const today = toLocalDateKey()
      return (state.studyTime[today] || 0) >= 120 // 2 小时 = 120 分钟
    },
    reward: '解锁效率爆发表情',
  },

  // ==================== 费曼学习法成就 ====================
  {
    id: 'first_feynman',
    title: '费曼学徒',
    description: '完成第一次费曼学习',
    icon: '🎓',
    condition: (state) => (state.feynmanSessions || []).length >= 1,
    reward: '解锁费曼学习法核心技能',
  },
  {
    id: 'feynman_5',
    title: '费曼探索者',
    description: '完成 5 次费曼学习',
    icon: '🧑‍🏫',
    condition: (state) => (state.feynmanSessions || []).length >= 5,
    reward: '解锁"教是最好的学"徽章',
  },
  {
    id: 'feynman_20',
    title: '费曼大师',
    description: '完成 20 次费曼学习',
    icon: '🏛️',
    condition: (state) => (state.feynmanSessions || []).length >= 20,
    reward: '解锁殿堂级学习者称号',
  },
  {
    id: 'feynman_perfect',
    title: '融会贯通',
    description: '在一次费曼学习中达到 90% 以上理解度',
    icon: '💡',
    condition: (state) => {
      const sessions = state.feynmanSessions || []
      return sessions.some(s => (s.finalLevel || 0) >= 90)
    },
    reward: '解锁智慧火花特效',
  },

  // ==================== 数据管理成就 ====================
  {
    id: 'first_export',
    title: '数据管理者',
    description: '首次导出学习数据',
    icon: '💾',
    condition: (state) => state._exportCount >= 1, // 需要在 store 中记录导出次数
    reward: '解锁数据可视化报告',
  },
  {
    id: 'perfect_day',
    title: '目标达成者',
    description: '单日完成所有学习目标',
    icon: '🎯',
    condition: (state) => {
      const progress = {
        review: state.getTodayGoalProgress?.()?.review || { current: 0, target: 1 },
        note: state.getTodayGoalProgress?.()?.note || { current: 0, target: 1 },
        pomodoro: state.getTodayGoalProgress?.()?.pomodoro || { current: 0, target: 1 },
      }
      return progress.review.current >= progress.review.target &&
             progress.note.current >= progress.note.target &&
             progress.pomodoro.current >= progress.pomodoro.target
    },
    reward: '解锁完美日纪念徽章',
  },

  // ==================== 隐藏成就（惊喜）====================

  // ==================== 学习闭环成就（T24: 行为联动型）====================
  // Q10 修复：原有 condition 用 steps.every(s => s.status === 'completed')
  // 但实际数据结构是 steps.note.completed（嵌套对象），已修正
  {
    id: 'first_cycle',
    title: '闭环初行者',
    description: '完成第一个学习闭环（笔记→闪卡→复习→费曼→反思）',
    icon: '🔄',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.some(l => l.fullCycleCompleted === true)
    },
    reward: '解锁闭环学习徽章',
  },
  {
    id: 'cycle_5',
    title: '闭环探索者',
    description: '完成 5 个学习闭环',
    icon: '🔁',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.filter(l => l.fullCycleCompleted === true).length >= 5
    },
    reward: '解锁"学习循环力"徽章',
  },
  {
    id: 'cycle_10',
    title: '闭环达人',
    description: '完成 10 个学习闭环',
    icon: '💫',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.filter(l => l.fullCycleCompleted === true).length >= 10
    },
    reward: '解锁"闭环达人"称号',
  },
  {
    id: 'cycle_mastered_3',
    title: '三位一体',
    description: '同一知识点完成闭环的笔记、闪卡、复习三个步骤',
    icon: '⚡',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.some(l => l.microCycleCompleted === true)
    },
    reward: '解锁"三位一体"特效',
  },
  {
    id: 'cycle_full_5step',
    title: '五步大师',
    description: '一次闭环中完成全部五步（笔记→闪卡→复习→费曼→反思）',
    icon: '🌟',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.some(l => l.fullCycleCompleted === true)
    },
    reward: '解锁"五步大师"头像框',
    hidden: true,
  },
  {
    id: 'pomodoro_reflection',
    title: '专注反思者',
    description: '番茄钟完成后立即记录学习反思',
    icon: '🧘',
    condition: (state) => {
      // 检查是否有反思记录与番茄钟时间相近
      const sessions = state.pomodoroSessions || []
      const reflections = state.reflections || []
      if (sessions.length === 0 || reflections.length === 0) return false
      const lastPom = sessions.filter(s => s.completed).sort((a, b) => new Date(b.endTime) - new Date(a.endTime))[0]
      if (!lastPom?.endTime) return false
      const pomEnd = new Date(lastPom.endTime)
      return reflections.some(r => {
        const refTime = new Date(r.createdAt || r.date)
        const diff = Math.abs(refTime - pomEnd)
        return diff < 10 * 60 * 1000 // 10分钟内
      })
    },
    reward: '解锁"专注反思"徽章',
    hidden: true,
  },

  {
    id: 'night_owl',
    title: '夜猫子',
    description: '在深夜 23:00-04:00 之间学习',
    icon: '🦉',
    condition: () => {
      const hour = new Date().getHours()
      return hour >= 23 || hour <= 4
    },
    reward: '解锁夜猫子专属主题',
    hidden: true, // 隐藏成就，解锁前不可见
  },
  {
    id: 'early_bird',
    title: '早起鸟儿',
    description: '在清晨 05:00-07:00 之间学习',
    icon: '🐦',
    condition: () => {
      const hour = new Date().getHours()
      return hour >= 5 && hour <= 7
    },
    reward: '解锁清晨学习计划模板',
    hidden: true,
  },
  {
    id: 'weekend_warrior',
    title: '周末战士',
    description: '在周末完成 4 小时学习',
    icon: '⚔️',
    condition: (state) => {
      const today = new Date()
      const day = today.getDay()
      if (day !== 0 && day !== 6) return false // 不是周末
      const todayStr = toLocalDateKey(today)
      return (state.studyTime[todayStr] || 0) >= 240 // 4 小时 = 240 分钟
    },
    reward: '解锁周末挑战模式',
    hidden: true,
  },

  // ==================== T16: 微闭环成就 ====================
  {
    id: 'micro_cycle_first',
    title: '微闭环新手',
    description: '首次完成微闭环（3步有效组合）',
    icon: '⚡',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.some(l => l.microCycleCompleted === true)
    },
    reward: '解锁微闭环徽章',
  },
  {
    id: 'micro_cycle_5',
    title: '微闭环达人',
    description: '完成5个微闭环',
    icon: '⚡',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.filter(l => l.microCycleCompleted === true).length >= 5
    },
    reward: '解锁"微闭环达人"称号',
  },
  {
    id: 'full_cycle_first',
    title: '完整闭环行者',
    description: '首次完成完整5步闭环',
    icon: '🌟',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.some(l => l.fullCycleCompleted === true)
    },
    reward: '解锁完整闭环徽章',
  },
  {
    id: 'full_cycle_5',
    title: '完整闭环大师',
    description: '完成5个完整5步闭环',
    icon: '🌟',
    condition: (state) => {
      const logs = state.learningCycleLogs || []
      return logs.filter(l => l.fullCycleCompleted === true).length >= 5
    },
    reward: '解锁"闭环大师"头像框',
  },

  // ==================== T16: streak里程碑成就 ====================
  {
    id: 'streak_milestone_7',
    title: '一周坚持者',
    description: 'streak达到7天里程碑',
    icon: '🔥',
    condition: (state) => {
      const milestones = state.streak?.milestones || []
      return milestones.some(m => m.level === 7)
    },
    reward: '解锁一周坚持徽章',
  },
  {
    id: 'streak_milestone_30',
    title: '月度学霸',
    description: 'streak达到30天里程碑',
    icon: '🏆',
    condition: (state) => {
      const milestones = state.streak?.milestones || []
      return milestones.some(m => m.level === 30)
    },
    reward: '解锁月度学霸头像框',
  },
  {
    id: 'streak_recovery',
    title: '逆境重起',
    description: 'streak断裂后成功恢复',
    icon: '💪',
    condition: (state) => {
      const milestones = state.streak?.milestones || []
      return milestones.some(m => m.level === 'recovered')
    },
    reward: '解锁"逆境重起"徽章',
    hidden: true,
  },

  // ==================== T16: 掌握度里程碑成就 ====================
  {
    id: 'mastery_40',
    title: '初窥门径',
    description: '任意知识点掌握度达到40%',
    icon: '🥉',
    condition: (state) => {
      const milestones = state.masteryMilestones || []
      return milestones.some(m => m.milestones.some(ms => ms.level === 40))
    },
    reward: '解锁入门徽章',
  },
  {
    id: 'mastery_60',
    title: '登堂入室',
    description: '任意知识点掌握度达到60%',
    icon: '🥈',
    condition: (state) => {
      const milestones = state.masteryMilestones || []
      return milestones.some(m => m.milestones.some(ms => ms.level === 60))
    },
    reward: '解锁进阶徽章',
  },
  {
    id: 'mastery_80',
    title: '融会贯通',
    description: '任意知识点掌握度达到80%',
    icon: '🥇',
    condition: (state) => {
      const milestones = state.masteryMilestones || []
      return milestones.some(m => m.milestones.some(ms => ms.level === 80))
    },
    reward: '解锁精通徽章',
  },
  {
    id: 'mastery_3_nodes_60',
    title: '全面进步',
    description: '3个知识点同时达到60%掌握度',
    icon: '📊',
    condition: (state) => {
      const milestones = state.masteryMilestones || []
      return milestones.filter(m => m.milestones.some(ms => ms.level >= 60)).length >= 3
    },
    reward: '解锁全面进步称号',
  },

  // ==================== 试卷复习闭环成就 ====================
  {
    id: 'first_paper',
    title: '初战告捷',
    description: '完成第一份试卷',
    icon: '📄',
    condition: (state) => {
      const papers = state.examPapers || []
      return papers.some(p => p.status === 'graded')
    },
    reward: '解锁试卷复习徽章',
  },
  {
    id: 'perfect_score',
    title: '满分达人',
    description: '在一份试卷中获得满分',
    icon: '💯',
    condition: (state) => {
      const papers = state.examPapers || []
      return papers.some(p => p.status === 'graded' && p.score !== null && p.totalScore > 0 && p.score >= p.totalScore)
    },
    reward: '解锁满分特效',
  },
  {
    id: 'streak_papers',
    title: '连考达人',
    description: '连续完成3份试卷且每次得分率≥80%',
    icon: '🔥',
    condition: (state) => {
      const papers = (state.examPapers || [])
        .filter(p => p.status === 'graded' && p.score !== null && p.totalScore > 0)
        .sort((a, b) => new Date(b.gradedAt) - new Date(a.gradedAt))
      if (papers.length < 3) return false
      const recent3 = papers.slice(0, 3)
      return recent3.every(p => p.score / p.totalScore >= SCORE_BANDS.EXCELLENT)
    },
    reward: '解锁连考达人称号',
  },
  {
    id: 'exam_slayer',
    title: '考试杀手',
    description: '完成同一考试的基础卷、强化卷、冲刺卷全部三份试卷',
    icon: '⚔️',
    condition: (state) => {
      const papers = state.examPapers || []
      const gradedByExam = {}
      papers.forEach(p => {
        if (p.status === 'graded' && p.examId) {
          if (!gradedByExam[p.examId]) gradedByExam[p.examId] = new Set()
          gradedByExam[p.examId].add(p.paperType)
        }
      })
      return Object.values(gradedByExam).some(types => types.has('basic') && types.has('reinforce') && types.has('sprint'))
    },
    reward: '解锁考试杀手头像框',
  },

  // ==================== PathFlow 双引擎成就 ====================
  {
    id: 'path_pioneer',
    title: '路径先驱',
    description: '首次完成推荐学习路径',
    icon: '🧭',
    condition: (state) => {
      const sessions = state.flowSessions || []
      return sessions.some(s => s.completed && s.learnedNodeIds && s.learnedNodeIds.length > 0)
    },
    reward: '解锁自适应学习徽章',
  },
  {
    id: 'flow_master',
    title: '心流大师',
    description: '心流得分达到 90 分',
    icon: '✨',
    condition: (state) => {
      const sessions = state.flowSessions || []
      return sessions.some(s => (s.flowScore || 0) >= 90)
    },
    reward: '解锁心流大师称号',
  },
  {
    id: 'zpd_explorer',
    title: '发展区探索者',
    description: '探索 20 个 ZPD 节点',
    icon: '🎯',
    condition: (state) => {
      const history = state.bktHistory || []
      const uniqueNodes = new Set(history.map(h => h.nodeId))
      return uniqueNodes.size >= 20
    },
    reward: '解锁ZPD探索徽章',
  },
  {
    id: 'gate_crusher',
    title: '关卡突破者',
    description: '突破 10 个掌握关卡',
    icon: '⚡',
    condition: (state) => {
      const params = state.bktParams || {}
      let masteredCount = 0
      Object.values(params).forEach(p => {
        if ((p.pL || 0) >= 0.85) masteredCount++
      })
      return masteredCount >= 10
    },
    reward: '解锁关卡突破者称号',
  },
  {
    id: 'habit_hero',
    title: '习惯英雄',
    description: '习惯强度达到 0.9',
    icon: '🔥',
    condition: (state) => {
      const habit = state.habitStrength
      return habit && (habit.habitScore || 0) >= 0.9
    },
    reward: '解锁习惯英雄头像框',
  },
]

export default ACHIEVEMENTS
