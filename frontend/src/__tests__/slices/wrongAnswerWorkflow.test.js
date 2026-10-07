/**
 * WrongAnswer Slice 工作流测试
 * 覆盖：新增字段、重做记录、掌握状态、毕业逻辑、手动录入、删除兼容、旧数据读取
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'
import { db } from '../../db/db.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    WRONG_ANSWERS: 'smartstudy_wrong_answers_v1',
    PENDING_IMAGES: 'smartstudy_pending_images_v1',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    wrongAnswers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    pendingImages: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    reviewLogs: {
      put: vi.fn(() => Promise.resolve()),
      add: vi.fn(() => Promise.resolve()),
      where: vi.fn(() => ({ equals: vi.fn(() => ({ first: vi.fn(() => Promise.resolve(null)) })) })),
    },
  },
}))

function createTestStore() {
  return create((set, get) => ({
    ...createWrongAnswerSlice(set, get),
    checkAchievements: vi.fn(),
    ensureTagsExist: vi.fn(),
    addReviewLog: vi.fn(),
    addFlashcard: vi.fn(),
    addContentLink: vi.fn(),
  }))
}

describe('wrongAnswerSlice workflow', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
    vi.clearAllMocks()
  })

  // ==================== Test 1 ====================
  it('addWrongAnswer includes all new fields', () => {
    const data = {
      subject: 'math',
      questionType: 'calculation',
      questionText: 'What is 2+2?',
      options: ['2', '3', '4', '5'],
      studentAnswer: '3',
      correctAnswer: '4',
      isCorrect: false,
      explanation: '2+2=4 是基础加法',
      tags: ['加法', '基础'],
      knowledgePointIds: ['kp1'],
      sourceName: '期中考试卷',
      sourceDate: '2025-01-15',
      pageNumber: 3,
      questionNumber: 5,
      correctionText: '订正：2+2=4',
      correctionSteps: ['Step 1: 识别加法', 'Step 2: 计算'],
      attempts: [{ studentAnswer: '3', isCorrect: false }],
      recurrenceCount: 2,
      lastAttemptAt: '2025-01-16T00:00:00Z',
      masteredAt: null,
      variantPracticeIds: ['vp1'],
      confidence: 0.8,
      sourceImageId: 'img-001',
      sourceBatchId: 'batch-2025-01',
      sourceType: 'exam_paper',
      sourcePaperId: 'paper-001',
      errorType: 'calculation',
      reviewed: true,
    }

    const record = store.getState().addWrongAnswer(data)

    // — 注意：id/createdAt/updatedAt 由 slice 内部生成，只验证存在 —
    expect(record.id).toBeTruthy()
    expect(record.createdAt).toBeTruthy()
    expect(record.updatedAt).toBeTruthy()

    // 基础字段
    expect(record.subject).toBe('math')
    expect(record.questionType).toBe('calculation')
    expect(record.questionText).toBe('What is 2+2?')
    expect(record.options).toEqual(['2', '3', '4', '5'])
    expect(record.studentAnswer).toBe('3')
    expect(record.correctAnswer).toBe('4')
    expect(record.isCorrect).toBe(false)
    expect(record.explanation).toBe('2+2=4 是基础加法')

    // 标签/知识点
    expect(record.tags).toEqual(['加法', '基础'])
    expect(record.knowledgePointIds).toEqual(['kp1'])

    // 来源信息（Phase 3 新增字段）
    expect(record.sourceName).toBe('期中考试卷')
    expect(record.sourceDate).toBe('2025-01-15')
    expect(record.pageNumber).toBe(3)
    expect(record.questionNumber).toBe(5)
    expect(record.sourceImageId).toBe('img-001')
    expect(record.sourceBatchId).toBe('batch-2025-01')
    expect(record.sourceType).toBe('exam_paper')
    expect(record.sourcePaperId).toBe('paper-001')

    // 订正/重做相关
    expect(record.correctionText).toBe('订正：2+2=4')
    expect(record.correctionSteps).toEqual(['Step 1: 识别加法', 'Step 2: 计算'])
    expect(record.attempts).toHaveLength(1)
    expect(record.recurrenceCount).toBe(2)
    expect(record.lastAttemptAt).toBe('2025-01-16T00:00:00Z')
    expect(record.masteredAt).toBeNull()

    // 变体/信心
    expect(record.variantPracticeIds).toEqual(['vp1'])
    expect(record.confidence).toBe(0.8)

    // Flashcard 关联初始为空
    expect(record.flashcardId).toBeNull()

    // Phase 4 归因
    expect(record.errorType).toBe('calculation')

    // 确认状态
    expect(record.reviewed).toBe(true)

    // ensureTagsExist 应被调用（tags 非空）
    const { ensureTagsExist } = store.getState()
    expect(ensureTagsExist).toHaveBeenCalledWith(['加法', '基础'])

    // store 中应有 1 条记录
    expect(store.getState().wrongAnswers).toHaveLength(1)
  })

  // ==================== Test 2 ====================
  it('recordReattempt adds attempt and updates lastAttemptAt', () => {
    const record = store.getState().addWrongAnswer({
      subject: 'math',
      questionText: '2+2=?',
      correctAnswer: '4',
    })

    const attemptData = {
      studentAnswer: '4',
      isCorrect: true,
      timeTaken: 60,
      rating: 'good',
      usedHint: false,
    }

    const attempt = store.getState().recordReattempt(record.id, attemptData)
    const updated = store.getState().wrongAnswers[0]

    // 返回值正确
    expect(attempt.studentAnswer).toBe('4')
    expect(attempt.isCorrect).toBe(true)
    expect(attempt.timeTaken).toBe(60)
    expect(attempt.rating).toBe('good')
    expect(attempt.usedHint).toBe(false)
    expect(attempt.attemptedAt).toBeTruthy()

    // 原记录被更新
    expect(updated.attempts).toHaveLength(1)
    expect(updated.attempts[0].studentAnswer).toBe('4')
    expect(updated.recurrenceCount).toBe(1)
    expect(updated.lastAttemptAt).toBeTruthy()
    expect(typeof updated.lastAttemptAt).toBe('string')

    // correctCount = 1（正确且未使用 hint）
    expect(updated.correctCount).toBe(1)

    // 第二次重做：使用 hint 且错误
    const attempt2 = store.getState().recordReattempt(record.id, {
      studentAnswer: '2',
      isCorrect: false,
      timeTaken: 20,
      rating: 'again',
      usedHint: true,
    })
    expect(attempt2.usedHint).toBe(true)

    const updated2 = store.getState().wrongAnswers[0]
    expect(updated2.attempts).toHaveLength(2)
    expect(updated2.recurrenceCount).toBe(2)
    // correctCount 不变（因为 isCorrect=false）
    expect(updated2.correctCount).toBe(1)
  })

  // ==================== Test 3 ====================
  it('setMastered sets masteredAt correctly', () => {
    const record = store.getState().addWrongAnswer({ subject: 'math' })

    // 初始：masteredAt 应为 null（来自 addWrongAnswer 默认值）
    expect(record.masteredAt).toBeNull()

    // 设为掌握
    store.getState().setMastered(record.id, true)
    const mastered = store.getState().wrongAnswers[0]
    expect(mastered.masteredAt).toBeTruthy()
    expect(typeof mastered.masteredAt).toBe('string')

    // 取消掌握
    store.getState().setMastered(record.id, false)
    const unmastered = store.getState().wrongAnswers[0]
    expect(unmastered.masteredAt).toBeNull()
  })

  // ==================== Test 4 ====================
  it('shouldGraduate returns true when conditions met', () => {
    const item = {
      reviewed: true,
      attempts: [
        { isCorrect: false, usedHint: false, timeTaken: 10 },
        { isCorrect: true,  usedHint: false, timeTaken: 60 },  // 延迟复试 ✓
        { isCorrect: true,  usedHint: false, timeTaken: 45 },  // 最近 2 次正确 ✓，未使用 hint ✓
      ],
    }
    expect(store.getState().shouldGraduate(item)).toBe(true)
  })

  // ==================== Test 5 ====================
  it('shouldGraduate returns false when no delayed retest', () => {
    // 所有尝试 timeTaken <= 30，不满足延迟复试条件
    const item = {
      reviewed: true,
      attempts: [
        { isCorrect: true, usedHint: false, timeTaken: 20 },
        { isCorrect: true, usedHint: false, timeTaken: 15 },
      ],
    }
    expect(store.getState().shouldGraduate(item)).toBe(false)

    // 边缘情况：所有尝试都不满足延迟复试条件
    const item2 = {
      reviewed: true,
      attempts: [
        { isCorrect: true,  usedHint: true,  timeTaken: 60 },  // usedHint=true
        { isCorrect: false, usedHint: false, timeTaken: 45 },  // isCorrect=false
      ],
    }
    expect(store.getState().shouldGraduate(item2)).toBe(false)
  })

  // ==================== Test 6 ====================
  it('shouldGraduate returns false if last attempt used hint', () => {
    // 有延迟复试，最近 2 次都正确，但最后一次 usedHint=true
    const item = {
      reviewed: true,
      attempts: [
        { isCorrect: true, usedHint: false, timeTaken: 60 },
        { isCorrect: true, usedHint: true,  timeTaken: 45 },
      ],
    }
    expect(store.getState().shouldGraduate(item)).toBe(false)
  })

  // ==================== Test 7 ====================
  it('addManualWrongAnswer creates record with sourceType=manual', () => {
    const data = {
      subject: 'physics',
      questionText: '速度公式是什么？',
      correctAnswer: 'v = s / t',
      sourceType: 'manual',  // 即使传入，addManualWrongAnswer 也应强制为 'manual'
    }

    const record = store.getState().addManualWrongAnswer(data)

    expect(record.sourceType).toBe('manual')
    expect(record.subject).toBe('physics')
    expect(record.questionText).toBe('速度公式是什么？')

    // 不传 sourceType 也应自动设为 'manual'
    const record2 = store.getState().addManualWrongAnswer({
      subject: 'chemistry',
      questionText: 'H2O 是什么？',
      correctAnswer: '水',
    })
    expect(record2.sourceType).toBe('manual')

    // 记录应加入 store
    expect(store.getState().wrongAnswers).toHaveLength(2)
  })

  // ==================== Test 8 ====================
  it('setErrorType updates errorType', () => {
    const record = store.getState().addWrongAnswer({ subject: 'math' })

    // 初始应为 null
    expect(record.errorType).toBeNull()

    // 设为概念性错误
    store.getState().setErrorType(record.id, 'concept')
    expect(store.getState().wrongAnswers[0].errorType).toBe('concept')

    // 改为计算错误
    store.getState().setErrorType(record.id, 'calculation')
    expect(store.getState().wrongAnswers[0].errorType).toBe('calculation')

    // 清空归因
    store.getState().setErrorType(record.id, null)
    expect(store.getState().wrongAnswers[0].errorType).toBeNull()
  })

  // ==================== Test 9 ====================
  it('deleteWrongAnswer does not fail when linked flashcard exists', async () => {
    const record = store.getState().addWrongAnswer({ subject: 'math' })

    // 模拟已经关联闪卡
    store.getState().updateWrongAnswer(record.id, { flashcardId: 'flashcard-xyz' })
    expect(store.getState().wrongAnswers[0].flashcardId).toBe('flashcard-xyz')

    // 删除不应抛异常
    const result = await store.getState().deleteWrongAnswer(record.id)
    expect(result.ok).toBe(true)
    expect(store.getState().wrongAnswers.find(w => w.id === record.id)).toBeUndefined()
    expect(store.getState().wrongAnswers).toHaveLength(0)
  })

  // ==================== Test 10 ====================
  it('old wrong answer without new fields is still readable', () => {
    // 模拟从旧版 localStorage 加载的记录（缺少新字段）
    const oldRecord = {
      id: 'old-wa-001',
      subject: 'math',
      questionType: 'choice',
      questionText: 'What is 2+2?',
      options: ['2', '3', '4', '5'],
      studentAnswer: '3',
      correctAnswer: '4',
      isCorrect: false,
      explanation: '2+2=4',
      tags: ['加法'],
      // 缺少以下新字段：
      // knowledgePointIds, sourceName, sourceDate, pageNumber, questionNumber,
      // correctionText, correctionSteps, attempts, recurrenceCount, lastAttemptAt,
      // masteredAt, variantPracticeIds, confidence, sourceImageId, sourceBatchId,
      // sourceType, sourcePaperId, flashcardId, errorType, reviewed
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      reviewed: undefined,  // 旧数据可能没有此字段
    }

    // 直接注入旧记录
    store.setState({ wrongAnswers: [oldRecord] })
    const loaded = store.getState().wrongAnswers[0]

    // 基本字段正常读取
    expect(loaded.id).toBe('old-wa-001')
    expect(loaded.subject).toBe('math')
    expect(loaded.questionText).toBe('What is 2+2?')
    expect(loaded.correctAnswer).toBe('4')
    expect(loaded.tags).toEqual(['加法'])

    // 新字段应为 undefined（优雅降级，不抛错）
    expect(loaded.flashcardId).toBeUndefined()
    expect(loaded.errorType).toBeUndefined()
    expect(loaded.sourcePaperId).toBeUndefined()
    expect(loaded.knowledgePointIds).toBeUndefined()
    expect(loaded.correctionText).toBeUndefined()
    expect(loaded.masteredAt).toBeUndefined()
    expect(loaded.confidence).toBeUndefined()

    // reviewed 不存在应为 undefined（旧数据没有该字段的情况）
    expect(loaded.reviewed).toBeUndefined()

    // 仍可正常被 addWrongAnswer 追加的新记录读取
    const newRecord = store.getState().addWrongAnswer({
      subject: 'physics',
      questionText: 'New question',
      correctAnswer: 'answer',
    })
    expect(newRecord.id).toBeTruthy()
    expect(store.getState().wrongAnswers).toHaveLength(2)

    // 旧记录可在 wrongAnswers 数组中正常遍历和筛选
    const mathRecords = store.getState().wrongAnswers.filter(w => w.subject === 'math')
    expect(mathRecords).toHaveLength(1)
    expect(mathRecords[0].id).toBe('old-wa-001')
  })

  it('离线图片持久化成功后才把无 Blob 元数据加入 Store', async () => {
    let finishPut
    db.pendingImages.put.mockImplementationOnce(() => new Promise(resolve => {
      finishPut = resolve
    }))
    const file = new File(['image-bytes'], 'question.jpg', { type: 'image/jpeg' })

    const addPromise = store.getState().addPendingImage(file, '数学')
    expect(store.getState().pendingImages).toEqual([])

    finishPut()
    const record = await addPromise
    const [metadata] = store.getState().pendingImages
    expect(metadata.id).toBe(record.id)
    expect(metadata.fileName).toBe('question.jpg')
    expect(metadata.blob).toBeUndefined()
  })

  it('离线图片写入失败时不留下无法恢复的元数据', async () => {
    db.pendingImages.put.mockRejectedValueOnce(new Error('quota exceeded'))
    const file = new File(['image-bytes'], 'question.jpg', { type: 'image/jpeg' })

    await expect(store.getState().addPendingImage(file, '数学')).rejects.toThrow('quota exceeded')
    expect(store.getState().pendingImages).toEqual([])
  })

  it('离线图片删除失败时保留 Store 元数据以便重试', async () => {
    store.setState({
      pendingImages: [{ id: 'img-1', fileName: 'question.jpg', status: 'pending' }],
    })
    db.pendingImages.delete.mockRejectedValueOnce(new Error('delete failed'))

    await expect(store.getState().removePendingImage('img-1')).rejects.toThrow('delete failed')
    expect(store.getState().pendingImages).toHaveLength(1)
  })
})
