/**
 * ST-P1-06 视觉审计截图（不是断言测试，是取证工具）。
 *
 * 默认跳过：`npx playwright test visual-audit --grep-invert xxx` 跑不到它，
 * 需要显式打开 STUDYTRACE_VISUAL_AUDIT=1 才会执行。
 *
 * 用法：
 *   cd e2e && STUDYTRACE_VISUAL_AUDIT=1 npx playwright test tests/visual-audit.spec.js
 *
 * 产物：frontend/visual-audit/<phase>/<page>-<viewport>-<theme>.png
 *   phase 由 STUDYTRACE_VISUAL_PHASE 指定（before / after）。
 */
import { test, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

/**
 * 截图前把渲染收敛到确定状态：等字体就绪 + 连续两帧提交。
 * 不用固定 sleep（那只是碰运气）：字体没加载完的截图会漏字形，
 * 一帧没提交完的截图会截到过渡中的中间态。
 */
async function settle(page) {
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

const enabled = process.env.STUDYTRACE_VISUAL_AUDIT === '1'
const phase = process.env.STUDYTRACE_VISUAL_PHASE || 'after'
const outputRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../frontend/visual-audit',
  phase
)

const PAGES = [
  { name: 'dashboard', path: '/dashboard' },
  { name: 'notes', path: '/notes' },
  { name: 'wrong-answers', path: '/wrong-answers' },
  { name: 'review', path: '/review' },
  { name: 'settings', path: '/settings' },
  { name: 'analytics', path: '/analytics' },
]

const VIEWPORTS = [
  { name: 'desktop-1280', width: 1280, height: 900 },
  { name: 'narrow-375', width: 375, height: 812 },
]

const THEMES = ['light', 'dark']

/**
 * 示例数据：只写进 e2e 的临时浏览器上下文（IndexedDB + localStorage），
 * 不碰任何真实学习数据。没有数据时各页面只渲染空态，截图看不出共享组件差异。
 */
const SAMPLE = {
  notes: [
    { id: 'note-1', title: '二次函数的图像与性质', content: '# 顶点式\n\n y = a(x-h)² + k', folderId: null, tags: ['数学'], createdAt: '2026-11-01T02:00:00.000Z', updatedAt: '2026-11-02T02:00:00.000Z' },
    { id: 'note-2', title: '英语时态小结', content: '一般现在时 / 现在进行时 / 现在完成时', folderId: null, tags: ['英语'], createdAt: '2026-11-02T02:00:00.000Z', updatedAt: '2026-11-03T02:00:00.000Z' },
  ],
  wrongAnswers: [
    { id: 'wa-1', subject: '数学', questionType: 'choice', questionText: '若二次函数 y=x²-4x+3 与 x 轴交于 A、B 两点，则 AB 的长度为？', options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'], studentAnswer: 'A', correctAnswer: 'B', isCorrect: false, status: 'corrected', tags: ['数学'], knowledgePointIds: [], attempts: [], recurrenceCount: 1, consecutiveCorrect: 0, reviewCount: 1, confidence: 1, createdAt: '2026-11-01T02:00:00.000Z', updatedAt: '2026-11-03T02:00:00.000Z', nextReviewDate: '2026-11-04T02:00:00.000Z' },
    { id: 'wa-2', subject: '英语', questionType: 'fill', questionText: 'He ____ (go) to school every day.', studentAnswer: 'go', correctAnswer: 'goes', isCorrect: false, status: 'corrected', tags: ['英语'], knowledgePointIds: [], attempts: [], recurrenceCount: 2, consecutiveCorrect: 1, reviewCount: 2, confidence: 1, createdAt: '2026-11-02T02:00:00.000Z', updatedAt: '2026-11-04T02:00:00.000Z', nextReviewDate: '2026-11-05T02:00:00.000Z' },
  ],
  flashcards: [
    { id: 'fc-1', front: '二次函数顶点式是什么？', back: 'y = a(x-h)² + k', state: 1, nextReviewDate: '2026-11-04T02:00:00.000Z', tags: ['数学'], createdAt: '2026-11-01T02:00:00.000Z' },
  ],
  reviewLogs: [
    { id: 'rl-1', flashcardId: 'fc-1', rating: 3, reviewTime: '2026-11-03T02:00:00.000Z', source: 'flashcard' },
    { id: 'rl-2', wrongAnswerId: 'wa-1', sessionId: 'sess-a', isCorrect: true, rating: 'good', attemptedAt: '2026-11-03T03:00:00.000Z', reviewedAt: '2026-11-03T03:00:00.000Z', source: 'wrongAnswer', wrongAnswerId_seq: 1 },
  ],
}

const SAMPLE_TABLES = {
  notes: SAMPLE.notes,
  wrongAnswers: SAMPLE.wrongAnswers,
  flashcards: SAMPLE.flashcards,
  reviewLogs: SAMPLE.reviewLogs,
}

test.describe('视觉审计截图', () => {
  test.skip(!enabled, '设置 STUDYTRACE_VISUAL_AUDIT=1 才执行（取证工具，不是回归门禁）')
  test.setTimeout(180_000)

  test.beforeAll(() => {
    fs.mkdirSync(outputRoot, { recursive: true })
  })

  for (const viewport of VIEWPORTS) {
    for (const theme of THEMES) {
      test(`${viewport.name} · ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
        // 主题是 class 驱动的：先在 localStorage 里定好，避免首屏闪一次浅色
        await page.addInitScript((t) => {
          try { window.localStorage.setItem('studytrace-theme', t) } catch { /* 忽略 */ }
        }, theme)

        // 页面数据以 IndexedDB 为准，localStorage 注入不生效，
        // 这里走应用自带的 importAllData（整表替换，写进临时 e2e 库）
        await page.goto('/dashboard', { waitUntil: 'networkidle' })
        await page.evaluate(async (payload) => {
          const mod = await import('/src/store/useStore.js')
          const store = mod.useStore
          const result = await store.getState().importAllData(JSON.stringify(payload))
          if (!result || result.success === false) throw new Error('种子数据导入失败')
          store.getState().loadNotesFromDB?.()
          store.getState().loadWrongAnswersFromDB?.()
          store.getState().loadFlashcardsFromDB?.()
          store.getState().loadBKTFromDB?.()
          store.getState().loadDashboardSummaryFromDB?.()
        }, { tables: SAMPLE_TABLES })
        await settle(page)

        for (const target of PAGES) {
          await page.goto(target.path, { waitUntil: 'networkidle' })
          // 强制主题（有些页面读 store 的 theme 字段）
          await page.evaluate((t) => {
            document.documentElement.classList.toggle('dark', t === 'dark')
          }, theme)
          await settle(page)
          const file = path.join(outputRoot, `${target.name}-${viewport.name}-${theme}.png`)
          await page.screenshot({ path: file, fullPage: true })
          expect(fs.existsSync(file)).toBe(true)
        }
      })
    }
  }
})
