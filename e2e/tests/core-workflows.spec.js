import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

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
      await page.goto(route)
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
  const { pairingTokenFile, vaultBaseURL } = testInfo.config.metadata.studyTraceE2e
  const pairingToken = readFileSync(pairingTokenFile, 'utf8').trim()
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
  const toggle = page.getByRole('button', { name: '学习提醒' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')

  await page.reload()
  await page.getByRole('button', { name: '通知', exact: true }).click()
  await expect(page.getByRole('button', { name: '学习提醒' })).toHaveAttribute('aria-pressed', 'false')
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
          batchId: 'e2e-scan-batch',
          totalQuestions: 1,
          questions: [{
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
  await expect(page.getByText('已选择 1/5 张图片')).toBeVisible()
  await page.locator('select:visible').last().selectOption('数学')

  await page.getByRole('button', { name: '开始识别' }).click()
  await expect(page.getByRole('heading', { name: '识别结果确认' })).toBeVisible()
  expect(postedPayload.subject).toBe('数学')
  expect(postedPayload.images).toHaveLength(1)
  expect(postedPayload.images[0]).toMatch(/^data:image\//)

  await expect(page.getByText(questionText, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '仅加入错误题目' }).click()

  await expect.poll(() => hasWrongAnswerInIndexedDb(page, questionText)).toBe(true)
  await page.reload()
  await expect(page.getByText(questionText, { exact: true })).toBeVisible()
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

  const restoreContext = await browser.newContext({ baseURL: 'http://127.0.0.1:3337' })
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
