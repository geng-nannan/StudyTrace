/**
 * 扫描提示词守卫（SC-08 / SC-10）
 *
 * 提示词是这套功能里最容易「改一句话就悄悄退化」的地方，而且退化不会让任何测试变红：
 * 模型会老老实实按新措辞少写内容，语法检查和既有用例全绿。
 * 因此这里把几条被实测证明必要的措辞钉死：
 *
 * 1. 「留空 / 无法辨认就放弃」是最危险的措辞——模型会滥用它，把能认出的字也丢掉。
 *    正确写法是「尽力辨认优先」+「实在认不出用「□」占位」，而不是「看不清就不写」。
 * 2. 红笔订正是订正，不是学生作答：必须单独进 correctionText，判分只看原始作答。
 * 3. 单批模式曾同时要求「必须给评分」和「待人工确认」，模型在两者间摇摆；
 *    现在明确「你必须给分」，而 reviewed 交给前端与用户决定。
 * 4. 不得出现无据的准确率数字。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const AI_ROUTE = path.join(__dirname, '..', 'src', 'routes', 'ai.js')
const PAIRED_PROMPTS = path.join(__dirname, '..', 'src', 'prompts', 'paired.js')
// 提示词拆分后，守卫同时扫路由与提示词资产，避免搬家就把措辞漏出检查范围
const source = [fs.readFileSync(AI_ROUTE, 'utf8'), fs.readFileSync(PAIRED_PROMPTS, 'utf8')].join('\n')

test('SC-10：提示词不得含无据准确率数字', () => {
  for (const claim of ['95%', '25%', '~95', '准确率约', '准确度会从']) {
    assert.ok(
      !source.includes(claim),
      `ai.js 出现了无据准确率表述「${claim}」——这类数字无法复现，不得写进提示词或文案`,
    )
  }
})

test('学生作答：把「尽力辨认」写成首要目标，并明确不因图像质量一般而放弃', () => {
  assert.ok(source.includes('尽力辨认是首要目标'))
  assert.ok(source.includes('不要因为图像质量一般而放弃作答'))
})

test('学生作答：必须给出内容，实在认不出用「□」占位而不是整段留空', () => {
  assert.ok(source.includes('必须给出学生作答内容'))
  assert.ok(source.includes('不要整段留空'))
  assert.ok(source.includes('「□」占位'))
})

test('学生作答：不允许出现会被模型滥用的「放弃式」措辞', () => {
  // 这些短语一旦作为作答策略出现，模型就会把「有点难认」当成「无法辨认」
  const traps = [
    /无法辨认[^。\n]{0,10}(留空|放弃|不写|跳过)/,
    /看不清[^。\n]{0,10}(留空|放弃|不写|跳过)/,
    /不(确定|清楚)[^。\n]{0,10}就(留空|不写|跳过)/,
  ]
  for (const trap of traps) {
    assert.ok(!trap.test(source), `出现了会被滥用的放弃式措辞：${trap}`)
  }
})

test('红笔订正：进 correctionText，且明确不计入学生原始作答', () => {
  assert.ok(source.includes('记入 correctionText 字段'))
  assert.ok(source.includes('**不计入学生原始作答**'))
})

test('红笔订正：判对错、给分只看原始作答', () => {
  assert.ok(source.includes('判对错、给分只看原始作答'))
  assert.ok(source.includes('仍判 isCorrect = false'))
})

test('红笔订正：整题只有一种笔色时不强行拆分', () => {
  assert.ok(source.includes('不要强行拆分'))
})

test('红笔订正：配对模式同样声明红笔不算作答、不参与判分', () => {
  assert.ok(source.includes('不算学生的作答、不参与判分'))
})

test('SC-08：解答题被要求给出逐点评分，且不许因为「可能不准」留空', () => {
  assert.ok(source.includes('解答题同样要给出逐点评分（scorePoints + score）'))
  assert.ok(source.includes('不要因为「可能不准」而留空或只写评语'))
})

test('SC-08：reviewed 明确交给前端与用户，模型只负责看图作答', () => {
  assert.ok(source.includes('reviewed 字段交给前端与用户决定'))
  assert.ok(source.includes('只按你在图上看到的事实作答'))
  // 不能再出现「让模型自己决定是否待人工确认」的相反指令
  assert.ok(!/reviewed[^。\n]{0,10}(置|设|填)[^。\n]{0,6}false/.test(source))
})

test('answerSource：提示词里有来源标记说明章节', () => {
  assert.ok(source.includes('参考答案来源标记'))
})

test('answerSource：三个枚举值都在提示词里出现，模型才能照着填', () => {
  for (const value of ['ai_derived', 'paper_printed', 'user_provided']) {
    assert.ok(source.includes(value), `提示词缺少 answerSource 枚举值 ${value}`)
  }
})

test('SC-06：作答置信度与说明是和题干置信度分开要求的字段', () => {
  assert.ok(source.includes('studentConfidence'))
  assert.ok(source.includes('studentNote'))
})

test('SC-14：扫描路由的观测日志带 batchId 与 promptVersion，且不打印图片内容', () => {
  assert.ok(source.includes('promptVersion=${SCAN_PROMPT_VERSION}'))
  assert.ok(source.includes('[/ai/wrong-answer] batchId='))
  // 绝不把 Base64 或凭证写进日志
  const unsafeLogs = source.match(/console\.(log|warn|error)\([^)]*base64/i) || []
  assert.deepEqual(unsafeLogs, [], `发现可能打印 Base64 的日志：${unsafeLogs.join(' | ')}`)
})
