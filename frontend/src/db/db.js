import Dexie from 'dexie'

/**
 * StudyTrace Dexie 数据库定义
 * IndexedDB 主存储，28 个表覆盖所有业务数据
 */
export class StudyTraceDB extends Dexie {
  constructor() {
    super('StudyTraceDB')

    this.version(1).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred',
      flashcards:       'id, noteId, *tags, state, nextReview, starred',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed',
      pendingImages:    'id, createdAt',
    })

    // v2: 新增试卷相关表（考试复习闭环）
    this.version(2).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred',
      flashcards:       'id, noteId, *tags, state, nextReview, starred',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt',
      pendingExamRequests:  'id, createdAt',
    })

    // v3: PathFlow 双引擎 — 新增 10 个表
    this.version(3).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred',
      flashcards:       'id, noteId, *tags, state, nextReview, starred',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt',
      pendingExamRequests:  'id, createdAt',
      // PathFlow v3 新增
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
    })

    // v4: 内在动机引擎 — 周目标 + 仪式
    this.version(4).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred',
      flashcards:       'id, noteId, *tags, state, nextReview, starred',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      // v4 新增
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
    })

    // v5: FSRS-5 参数持久化
    this.version(5).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred',
      flashcards:       'id, noteId, *tags, state, nextReview, starred',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      // v5 新增
      fsrsParams:      'cardId',
    })

    // v6: 功能1 — 智能学习计划
    this.version(6).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred',
      flashcards:       'id, noteId, *tags, state, nextReview, starred',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      // v6 新增
      studyTasks:        'id, weekStart, date, status, priority',
    })

    // v7: 科目-课程-章节体系 + 知识点关联 + 扩展索引
    this.version(7).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
      flashcards:       'id, noteId, *tags, state, nextReview, starred, knowledgePointIds',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId, linkType',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      studyTasks:        'id, weekStart, date, status, priority',
      // v7 新增
      subjects:         'id, name',
      courses:          'id, subjectId, name',
      chapters:         'id, courseId, name',
    })

    // v8: 新增 Dashboard 高效查询索引 + 分页查询支持
    this.version(8).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
      flashcards:       'id, noteId, *tags, state, nextReviewDate, nextReview, starred, knowledgePointIds',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, examDate, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId, linkType',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds, nextReviewDate, graduated, mastered',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      studyTasks:        'id, weekStart, date, status, priority',
      subjects:         'id, name',
      courses:          'id, subjectId, name',
      chapters:         'id, courseId, name',
    })
    // v9: 统一闪卡字段 nextReview → nextReviewDate
    this.version(9).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
      flashcards:       'id, noteId, *tags, state, nextReviewDate, starred, knowledgePointIds',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, examDate, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId, linkType',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds, nextReviewDate, graduated, mastered',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      studyTasks:        'id, weekStart, date, status, priority',
      subjects:         'id, name',
      courses:          'id, subjectId, name',
      chapters:         'id, courseId, name',
    })

    // v10: 扩展 reviewLogs 索引 + nextReviewDate 迁移
    this.version(10).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
      flashcards:       'id, noteId, *tags, state, nextReviewDate, starred, knowledgePointIds',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime, source, wrongAnswerId, sessionId, attemptedAt, [wrongAnswerId+sessionId]',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, examDate, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId, linkType',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds, nextReviewDate, graduated, mastered',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      studyTasks:        'id, weekStart, date, status, priority',
      subjects:         'id, name',
      courses:          'id, subjectId, name',
      chapters:         'id, courseId, name',
    }).upgrade(async (trans) => {
      const count = await trans.table('flashcards').count()
      let migrated = 0
      let skipped = 0
      await trans.table('flashcards').toCollection().modify(card => {
        if (card.nextReviewDate) {
          // 已有 nextReviewDate，跳过
          return
        }
        if (!card.nextReview) {
          // 无 nextReview 旧字段
          skipped++
          return
        }
        // 验证日期合法性
        const dateStr = String(card.nextReview)
        if (isNaN(Date.parse(dateStr)) || dateStr.length < 10) {
          console.warn('[DB v10] 无效 nextReview 日期，跳过:', dateStr)
          skipped++
          return
        }
        card.nextReviewDate = dateStr
        migrated++
      })
      console.log('[DB v10] nextReviewDate 迁移完成。总计 ' + count + ' 条，迁移 ' + migrated + ' 条，跳过 ' + skipped + ' 条')
    })

    // v11: 修复已运行旧 v10 的非法 nextReviewDate
    this.version(11).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
      flashcards:       'id, noteId, *tags, state, nextReviewDate, starred, knowledgePointIds',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime, source, wrongAnswerId, sessionId, attemptedAt, [wrongAnswerId+sessionId]',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, examDate, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId, linkType',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds, nextReviewDate, graduated, mastered',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      studyTasks:        'id, weekStart, date, status, priority',
      subjects:         'id, name',
      courses:          'id, subjectId, name',
      chapters:         'id, courseId, name',
    }).upgrade(async (trans) => {
      const count = await trans.table('flashcards').count()
      let fixed = 0
      let unchanged = 0
      await trans.table('flashcards').toCollection().modify(card => {
        const currentDate = card.nextReviewDate
        if (!currentDate) {
          // 尝试从旧字段修复
          if (card.nextReview && isNaN(Date.parse(String(card.nextReview)))) {
            card.nextReviewDate = null
          } else if (card.nextReview) {
            card.nextReviewDate = card.nextReview
            fixed++
          }
          return
        }
        // 已有值，检查合法性
        if (isNaN(Date.parse(String(currentDate))) || String(currentDate).length < 10) {
          // 非法日期：尝试用旧字段修复
          if (card.nextReview && !isNaN(Date.parse(String(card.nextReview)))) {
            card.nextReviewDate = card.nextReview
            fixed++
          } else {
            card.nextReviewDate = null
            fixed++
          }
        } else {
          unchanged++
        }
      })
      console.log('[DB v11] 修复完成。总计 ' + count + ' 条，修复 ' + fixed + ' 条，不变 ' + unchanged + ' 条')
    })

    // v12: 严格 ISO UTC 日期校验
    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
    function isValidISODate(v) {
      if (v === null || v === undefined) return false
      if (typeof v !== 'string') return false
      if (!ISO_DATE_RE.test(v)) return false
      const d = new Date(v)
      if (isNaN(d.getTime())) return false
      // 检查日历日期合法性（2026-02-30 不合法）
      const parts = v.split('T')[0].split('-')
      const y = parseInt(parts[0], 10)
      const m = parseInt(parts[1], 10)
      const day = parseInt(parts[2], 10)
      const expectedMonthDays = new Date(y, m, 0).getDate()
      return day <= expectedMonthDays
    }

    this.version(12).stores({
      notes:            'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
      flashcards:       'id, noteId, *tags, state, nextReviewDate, starred, knowledgePointIds',
      folders:          'id, parentId, name',
      graphNodes:       'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
      graphLinks:       'id, source, target',
      reviewLogs:       'id, flashcardId, reviewTime, source, wrongAnswerId, sessionId, attemptedAt, [wrongAnswerId+sessionId]',
      feynmanSessions:  'id, noteId, flashcardId, createdAt',
      reflections:      'id, noteId, type, createdAt',
      exams:            'id, examDate, noteId, createdAt',
      achievements:     'id, conditionType, unlocked',
      cycleLogs:        'id, noteId, createdAt',
      contentLinks:     'id, sourceType, sourceId, targetType, targetId, linkType',
      tags:             'id, name',
      studyDays:        'date',
      goals:            'id, type, period',
      graphSnapshots:   'id, name, createdAt',
      graphTabs:        'id, name',
      nodeComments:     'id, nodeId',
      masteryMilestones: 'id, noteId, milestoneType',
      wrongAnswers:     'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds, nextReviewDate, graduated, mastered',
      pendingImages:    'id, createdAt',
      examPapers:           'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
      pendingExamRequests:  'id, createdAt',
      flowSessions:    'id, startedAt, endedAt, flowScore',
      flowSnapshots:   'id, sessionId, timestamp',
      energyProfile:   'id, userId, timeSlot, energyLevel',
      habitStrength:   'id, computed, streakDays, breakDays',
      bktParams:       'nodeId, pL0, pT, pG, pS',
      bktHistory:       'id, nodeId, updatedAt, pL, eventType',
      difficultyConfig: 'nodeId, currentLevel, targetBand',
      pathRecommendations: 'id, generatedAt, sessionId',
      masteryGates:    'nodeId, currentGate',
      goalPlans:       'id, examId, targetScore',
      weeklyGoals:     'id, weekStart, completed',
      selectedDailyNode: 'id, date',
      rituals:         'id, active, createdAt',
      ritualCompletions: 'id, ritualId, completedAt',
      fsrsParams:      'cardId',
      studyTasks:        'id, weekStart, date, status, priority',
      subjects:         'id, name',
      courses:          'id, subjectId, name',
      chapters:         'id, courseId, name',
    }).upgrade(async (trans) => {
      const count = await trans.table('flashcards').count()
      let ok = 0, fixed = 0, skipped = 0
      await trans.table('flashcards').toCollection().modify(card => {
        const current = card.nextReviewDate
        if (current === null || current === undefined) {
          // 缺失：尝试旧字段
          if (card.nextReview && isValidISODate(String(card.nextReview))) {
            card.nextReviewDate = card.nextReview
            fixed++
          } else {
            card.nextReviewDate = null
            skipped++
          }
          return
        }
        if (isValidISODate(current)) {
          ok++
          return
        }
        // 非法：尝试用旧字段修复
        if (card.nextReview && isValidISODate(String(card.nextReview))) {
          card.nextReviewDate = card.nextReview
          fixed++
        } else {
          console.warn('[DB v12] 非法 nextReviewDate 卡片: ' + (card.id || 'unknown'))
          card.nextReviewDate = null
          fixed++
        }
      })
      const finalCount = await trans.table('flashcards').count()
      if (finalCount !== count) throw new Error('v12 升级后记录数不匹配: ' + count + ' -> ' + finalCount)
      console.log('[DB v12] 严格日期校验完成。总计 ' + count + ' 条，合法 ' + ok + ' 条，修复 ' + fixed + ' 条，跳过 ' + skipped + ' 条')
    })
  }
}

/** 全局数据库实例 */
export const db = new StudyTraceDB()
