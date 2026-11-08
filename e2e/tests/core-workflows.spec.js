import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { gotoStable } from './navigation.js'

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

async function hasWrongAnswerInIndexedDb(page, questionText) {
  return page.evaluate(text => new Promise(resolve => {
    const request = indexedDB.open('StudyTraceDB')
    request.onerror = () => resolve(false)
    request.onsuccess = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('wrongAnswers')) {
        database.close()
        resolve(false)
        return
      }
      const query = database.transaction('wrongAnswers', 'readonly').objectStore('wrongAnswers').getAll()
      query.onsuccess = () => {
        const found = query.result.some(record => record.questionText === text)
        database.close()
        resolve(found)
      }
      query.onerror = () => {
        database.close()
        resolve(false)
      }
    }
  }), questionText)
}

async function getWrongAnswerFromIndexedDb(page, questionText) {
  return page.evaluate(text => new Promise(resolve => {
    const request = indexedDB.open('StudyTraceDB')
    request.onerror = () => resolve(null)
    request.onsuccess = () => {
      const database = request.result
      if (!database.objectStoreNames.contains('wrongAnswers')) {
        database.close()
        resolve(null)
        return
      }
      const query = database.transaction('wrongAnswers', 'readonly').objectStore('wrongAnswers').getAll()
      query.onsuccess = () => {
        database.close()
        resolve(query.result.find(record => record.questionText === text) || null)
      }
      query.onerror = () => {
        database.close()
        resolve(null)
      }
    }
  }), questionText)
}

test.beforeEach(async ({ page }) => mockVaultConfig(page))

test('a new note survives leaving the route before manual save', async ({ page }) => {
  const title = `E2E ${randomUUID()}`

  await page.goto('/dashboard')
  await page.getByRole('button', { name: '写一条知识' }).click()
  await expect(page).toHaveURL(/\/notes$/)

  const guideDismiss = page.getByRole('button', { name: '知道了' })
  if (await guideDismiss.isVisible()) await guideDismiss.click()

  await page.getByPlaceholder('输入笔记标题...').fill(title)
  await page.getByPlaceholder('记录你的学习笔记...').fill('验证离开编辑页时，未手动保存的新笔记仍会写入本地数据库。')

  await page.getByRole('link', { name: '今日' }).click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await page.getByRole('link', { name: '知识库' }).click()
  await expect(page.getByText(title, { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByText(title, { exact: true })).toBeVisible()
})

test('key pages fit narrow viewports without document-level horizontal overflow', async ({ page }) => {
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 900 })
    for (const route of ['/settings', '/notes', '/wrong-answers', '/exams']) {
      // 应用首屏可能自行重定向；goto 会被打断（WebKit 直接抛错）。等 URL 稳定即可。
      await gotoStable(page, route)
      await expect(page.locator('body')).toBeVisible()
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
      }))
      expect(dimensions.content, `${route} at ${width}px`).toBeLessThanOrEqual(dimensions.viewport)
    }
  }
})

test('Obsidian notes use authenticated HTTP and survive reload from a temporary vault', async ({ page }, testInfo) => {
  const title = `Vault E2E ${randomUUID()}`
  const content = '通过本地认证 HTTP 路由写入临时 vault，并在重新加载后读回。'
  const { pairingTokenFile, vaultPortFile } = testInfo.config.metadata.studyTraceE2e
  const pairingToken = readFileSync(pairingTokenFile, 'utf8').trim()
  // 后端端口由系统分配（ST-P1-07），必须从 run 回写的端口文件读，不能写死
  const vaultBaseURL = `http://127.0.0.1:${readFileSync(vaultPortFile, 'utf8').trim()}`
  expect(pairingToken).toBeTruthy()
  const serverHealth = await page.request.get(`${vaultBaseURL}/healthz`)
  expect(await serverHealth.json()).toEqual({
    status: 'ok', tokenPathSet: true, tokenFileMatchesExpected: true,
    tokenFileLength: pairingToken.length, cloudAuthConfigured: false,
  })
  const backendProbe = await page.request.get(`${vaultBaseURL}/api/config/vault`, {
    headers: { Authorization: `Bearer ${pairingToken}` },
  })
  expect(backendProbe.status(), await backendProbe.text()).toBe(200)

  await page.unroute('**/api/config/vault')
  await page.addInitScript(token => {
    localStorage.setItem('studytrace_pairing_token', token)
  }, pairingToken)
  await page.goto('/notes')
  const configProbe = await page.evaluate(async token => {
    const response = await fetch('/api/config/vault', {
      headers: { Authorization: `Bearer ${token}` },
    })
    return {
      status: response.status,
      body: await response.text(),
      storedTokenMatches: localStorage.getItem('studytrace_pairing_token') === token,
    }
  }, pairingToken)
  expect(configProbe.storedTokenMatches).toBe(true)
  expect(configProbe.status, configProbe.body).toBe(200)

  await page.getByRole('button', { name: '切换到本地模式' }).click()
  await expect(page.getByRole('button', { name: '本地模式（Obsidian）' })).toBeVisible()
  await page.getByRole('button', { name: '＋ 新建' }).click()
  await page.getByPlaceholder('输入笔记标题...').fill(title)
  await page.getByPlaceholder('记录你的学习笔记...').fill(content)
  await page.getByRole('button', { name: '创建笔记' }).click()
  await expect(page.getByRole('button', { name: '保存修改' })).toBeVisible()
  await page.getByRole('button', { name: '取消' }).click()
  await expect(page.getByText(title, { exact: true })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: '切换到本地模式' }).click()
  await expect(page.getByText(title, { exact: true })).toBeVisible()
})

test('the notification toggle persists a boolean when browser permission is denied', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: class NotificationStub {
        static permission = 'denied'
      },
    })
  })

  await page.goto('/settings')
  await page.getByRole('button', { name: '通知', exact: true }).click()
  // ST-P1-05 后 Toast 的关闭按钮带「关闭通知：学习提醒已关闭」可访问名，
  // 会与开关名产生子串歧义，这里必须精确匹配开关本身。
  const toggle = page.getByRole('button', { name: '学习提醒', exact: true })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  await page.reload()
  await page.getByRole('button', { name: '通知', exact: true }).click()
  await expect(page.getByRole('button', { name: '学习提醒', exact: true })).toHaveAttribute('aria-pressed', 'false')
})

test('an uploaded exam image can be reviewed and saved to the wrong-answer bank', async ({ page }) => {
  const questionText = `OCR E2E ${randomUUID()}`
  let postedPayload

  await page.route('**/api/ai/wrong-answer', async route => {
    postedPayload = route.request().postDataJSON()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          schemaVersion: 2,
          batchId: 'e2e-scan-batch',
          promptVersion: 'scan-v2',
          mode: 'single',
          totalQuestions: 1,
          questions: [{
            index: 0,
            questionId: 'e2e-scan-batch-q-0',
            questionType: 'choice',
            questionText,
            options: ['A. 错误答案', 'B. 正确答案'],
            studentAnswer: 'A',
            correctAnswer: 'B',
            isCorrect: false,
            score: 0,
            maxScore: 5,
            explanation: '核对后加入错题库。',
            tags: ['E2E'],
          }],
        },
      }),
    })
  })

  await page.goto('/wrong-answers')
  await page.getByRole('button', { name: '开始扫描' }).click()
  await page.locator('input[type="file"][accept="image/jpeg,image/png"]').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    // A valid 1x1 PNG keeps the test deterministic and avoids storing a binary fixture.
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/FJkAAAAASUVORK5CYII=', 'base64'),
  })
  // 单张扫描模式下槽位标题被覆盖为「试卷照片」，计数渲染在槽位头部
  await expect(page.getByTestId('slot-count-试卷照片')).toHaveText('1/5')
  await page.locator('select:visible').last().selectOption('数学')

  await page.getByRole('button', { name: '开始识别' }).click()
  await expect(page.getByRole('heading', { name: '识别结果确认' })).toBeVisible()
  expect(postedPayload.subject).toBe('数学')
  expect(postedPayload.images).toHaveLength(1)
  expect(postedPayload.images[0]).toMatch(/^data:image\//)

  await expect(page.getByText(questionText, { exact: true })).toBeVisible()
  // AI 判「答错」只是模型判断，必须由用户显式勾选并点「加入已确认错题」才入库（SC-01 / A02）。
  // 未勾选时按钮就是禁用的——这正是「默认勾选 + 全部加入」缺陷的修复点。
  await expect(page.getByRole('button', { name: '加入已确认错题' })).toBeDisabled()
  await page.getByRole('button', { name: /全选当前可见/ }).click()
  await page.getByRole('button', { name: '加入已确认错题' }).click()

  await expect.poll(() => hasWrongAnswerInIndexedDb(page, questionText)).toBe(true)

  const saved = await getWrongAnswerFromIndexedDb(page, questionText)
  expect(saved.confirmationStatus).toBe('confirmed')
  expect(saved.captureIntent).toBe('wrong_answer')
  expect(saved.reviewed).toBe(true)
  expect(saved.isCorrect).toBe(false)

  await page.reload()
  await expect(page.getByText(questionText, { exact: true })).toBeVisible()
})

test('answer-sheet + paper mode keeps the two photo sets apart and stores the question-number mapping', async ({ page }) => {
  const questionText = `Paired E2E ${randomUUID()}`
  let postedPayload

  await page.route('**/api/ai/wrong-answer-paired', async route => {
    postedPayload = route.request().postDataJSON()
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        data: {
          batchId: 'e2e-paired-batch',
          mode: 'answer_sheet',
          totalQuestions: 1,
          matchedCount: 1,
          missingAnswerCount: 0,
          unmatchedNumberCount: 0,
          unmatchedAnswerCount: 0,
          gradingFailedCount: 0,
          sheetFailed: false,
          originImageCount: 1,
          sheetImageCount: 1,
          questions: [{
            questionType: 'fill',
            questionNumber: '12',
            pageNumber: 3,
            questionText,
            // 题目来自原卷（第一轮），作答来自答题卡（第二轮）
            studentAnswer: '3.5',
            correctAnswer: '3.5',
            // 配对模式不预判对错：第一轮看不到答题卡，判 false 会凭空造出错题
            isCorrect: null,
            score: 0,
            maxScore: 5,
            matchStatus: 'matched',
            matchNote: '题号已对应',
            explanation: '原卷题目 + 答题卡作答合并。',
            tags: ['E2E'],
          }],
          unmatchedAnswers: [],
        },
      }),
    })
  })

  await page.goto('/wrong-answers')
  await page.getByRole('button', { name: '开始扫描' }).click()
  await page.getByRole('button', { name: '答题卡 + 原卷' }).click()

  const png = {
    mimeType: 'image/png',
    // A valid 1x1 PNG keeps the test deterministic and avoids storing a binary fixture.
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/FJkAAAAASUVORK5CYII=', 'base64'),
  }
  const fileInputs = page.locator('input[type="file"][accept="image/jpeg,image/png"]')
  await fileInputs.nth(0).setInputFiles({ name: 'origin.png', ...png })
  await fileInputs.nth(1).setInputFiles({ name: 'sheet.png', ...png })

  // 两个槽位分别计数：原卷最多 3 张、答题卡最多 2 张
  await expect(page.getByTestId('slot-count-① 原卷（题目）')).toHaveText('1/3')
  await expect(page.getByTestId('slot-count-② 答题卡（你的作答）')).toHaveText('1/2')
  await page.locator('select:visible').last().selectOption('数学')

  await page.getByRole('button', { name: '开始识别（原卷 + 答题卡）' }).click()
  await expect(page.getByRole('heading', { name: '识别结果确认' })).toBeVisible()

  // 两类照片必须分开上传，绝不能混成一批（混批正是题目/答案混淆的根因）
  expect(postedPayload.subject).toBe('数学')
  expect(postedPayload.originImages).toHaveLength(1)
  expect(postedPayload.sheetImages).toHaveLength(1)
  expect(postedPayload.images).toBeUndefined()

  // 界面上把「题目↔作答」的对应关系讲清楚
  await expect(page.getByText(/题目来自原卷、作答来自答题卡/).first()).toBeVisible()
  await expect(page.getByText(questionText, { exact: true })).toBeVisible()
  await expect(page.getByText('第12题 · 原卷第3页')).toBeVisible()
  // 未判定 = 「待核对」三态里的中间态，绝不是「答错」（SC-01 / A01）
  await expect(page.getByRole('button', { name: '待核对', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // 待核对不是「做错」：未判定的题不得作为已确认错题入库（SC-01 / A02）
  await expect(page.getByRole('button', { name: '加入已确认错题' })).toBeDisabled()
  // 但用户必须能把「还没核对」如实存下来，而不是被逼着一律标成错题
  await page.getByRole('button', { name: /全选当前可见/ }).click()
  await page.getByRole('button', { name: '保存待核对草稿' }).click()

  await expect.poll(() => getWrongAnswerFromIndexedDb(page, questionText).then(r => r?.sourceType)).toBe('answer_sheet')

  const saved = await getWrongAnswerFromIndexedDb(page, questionText)
  expect(saved.questionNumber).toBe('12')
  expect(saved.pageNumber).toBe(3)
  expect(saved.studentAnswer).toBe('3.5')
  expect(saved.sourceBatchId).toBe('e2e-paired-batch')

  // P0 回归（SC-01）：AI 没判定的题存成草稿后，判定必须仍是「未知」。
  // 旧实现走 `isCorrect: data.isCorrect ?? false`，null 被写成 false，
  // 于是从没核对过的题直接变成「做错」并进了复习队列。
  expect(saved.isCorrect ?? null).toBe(null)
  expect(saved.confirmationStatus).toBe('unreviewed')
  expect(saved.captureIntent).toBe('draft')
  expect(saved.reviewed).toBe(false)
  expect(saved.status).toBe('draft')
})

test('a downloaded backup restores notes in a fresh browser context', async ({ page, browser }, testInfo) => {
  const title = `Backup E2E ${randomUUID()}`

  await page.goto('/dashboard')
  await page.getByRole('button', { name: '写一条知识' }).click()
  const guideDismiss = page.getByRole('button', { name: '知道了' })
  if (await guideDismiss.isVisible()) await guideDismiss.click()
  await page.getByPlaceholder('输入笔记标题...').fill(title)
  await page.getByPlaceholder('记录你的学习笔记...').fill('用于验证备份下载与恢复的本地笔记。')
  await page.getByRole('button', { name: '创建笔记' }).click()
  await expect(page.getByRole('button', { name: '保存修改' })).toBeVisible()

  await page.goto('/settings')
  await page.getByRole('button', { name: '数据备份与恢复', exact: true }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出全部数据' }).click()
  const download = await downloadPromise
  const backupPath = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(backupPath)

  // 不自己拼 baseURL：端口由系统分配，继承测试夹具的 use.baseURL
  const restoreContext = await browser.newContext()
  try {
    const restorePage = await restoreContext.newPage()
    await mockVaultConfig(restorePage)
    await restorePage.goto('/settings')
    await restorePage.getByRole('button', { name: '数据备份与恢复', exact: true }).click()
    const fileChooserPromise = restorePage.waitForEvent('filechooser')
    await restorePage.getByRole('button', { name: '导入数据' }).click()
    await (await fileChooserPromise).setFiles(backupPath)
    await expect(restorePage.getByText('✅ 数据导入成功！请刷新页面查看。', { exact: true })).toBeVisible()

    await restorePage.goto('/notes')
    await expect(restorePage.getByText(title, { exact: true })).toBeVisible()
  } finally {
    await restoreContext.close()
  }
})
