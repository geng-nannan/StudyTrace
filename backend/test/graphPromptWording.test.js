/**
 * 图谱生成 prompt 的逐字守卫（2026-12-05）
 *
 * 为什么需要：`parallelGenerateGraph` 原本 184 行里约一半是内联 prompt。
 * 抽出到 src/prompts/graph.js 时，最容易出的错不是逻辑错，而是**措辞悄悄变了**
 * ——多一个「知识点」三个字、group 数字不对、id 前缀不对，模型输出就会跑偏，
 * 而这种错在测试里往往表现为「识别质量下降」，很难归因到重构。
 *
 * 本文件把抽出前的 5 个 prompt 原文（system ×5 + user ×5）逐字钉住。
 * 任何人改 prompts/graph.js 的措辞都会让这里红——这是有意的：
 * prompt 是资产，改它要有意识地改，而不是顺手改。
 *
 * 原文取自 2026-12-05 抽出前的 lib/deepseek.js:313-496。
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { graphSystemPrompt, graphUserPrompt } = require('../src/prompts/graph.js')

const TOPIC = '勾股定理'

/** 三线并行 task1：基础 group=1，8-12 个，id a1~a15 */
test('三线 task1 prompt 逐字一致（基础 group=1）', () => {
  const system = graphSystemPrompt({ topic: TOPIC, levelText: '基础', scopeText: '入门/核心概念', groupText: '1', groupExample: 1, prefix: 'a', min: 8, max: 12 })
  const user = graphUserPrompt({ topic: TOPIC, level: '基础概念', prefix: 'a', min: 8, max: 12, idMax: 15 })
  assert.equal(system, `你的任务是为指定主题生成结构化的知识点数据。主题是：「${TOPIC}」

请生成该主题的 8-12 个基础知识点（group=1）。这些知识点应该是该主题领域内的入门/核心概念，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"a1","label":"具体知识点名称","group":1}, ...],
  "links": [{"source":"a1","target":"a2","value":2}, ...]
}`)
  assert.equal(user, `主题：「${TOPIC}」—— 请生成该主题的基础概念（8-12个），id 用 a1~a15 格式。必须直接输出 JSON，不要任何解释。`)
})

/** 三线并行 task2：中等难度 group=2，8-12 个，id b1~b15 */
test('三线 task2 prompt 逐字一致（中等难度 group=2）', () => {
  const system = graphSystemPrompt({ topic: TOPIC, levelText: '中等难度', scopeText: '进阶概念', groupText: '2', groupExample: 2, prefix: 'b', min: 8, max: 12 })
  const user = graphUserPrompt({ topic: TOPIC, level: '中级知识点', prefix: 'b', min: 8, max: 12, idMax: 15 })
  assert.equal(system, `你的任务是为指定主题生成结构化的知识点数据。主题是：「${TOPIC}」

请生成该主题的 8-12 个中等难度知识点（group=2）。这些知识点应该是该主题领域内的进阶概念，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"b1","label":"具体知识点名称","group":2}, ...],
  "links": [{"source":"b1","target":"b2","value":2}, ...]
}`)
  assert.equal(user, `主题：「${TOPIC}」—— 请生成该主题的中级知识点（8-12个），id 用 b1~b15 格式。必须直接输出 JSON，不要任何解释。`)
})

/** 三线并行 task3：高级或应用层面 group=3 或 4，8-12 个，id c1~c15 */
test('三线 task3 prompt 逐字一致（高级或应用层面 group=3）', () => {
  const system = graphSystemPrompt({ topic: TOPIC, levelText: '高级或应用层面的', scopeText: '高阶/前沿内容', groupText: '3 或 4', groupExample: 3, prefix: 'c', min: 8, max: 12 })
  const user = graphUserPrompt({ topic: TOPIC, level: '高级和应用知识点', prefix: 'c', min: 8, max: 12, idMax: 15 })
  assert.equal(system, `你的任务是为指定主题生成结构化的知识点数据。主题是：「${TOPIC}」

请生成该主题的 8-12 个高级或应用层面的知识点（group=3 或 4）。这些知识点应该是该主题领域内的高阶/前沿内容，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"c1","label":"具体知识点名称","group":3}, ...],
  "links": [{"source":"c1","target":"c2","value":2}, ...]
}`)
  assert.equal(user, `主题：「${TOPIC}」—— 请生成该主题的高级和应用知识点（8-12个），id 用 c1~c15 格式。必须直接输出 JSON，不要任何解释。`)
})

/** 双线并行 task1：基础到中级 group=1 或 2，15-25 个，id a1~a30 */
test('双线 task1 prompt 逐字一致（基础到中级 group=1）', () => {
  const system = graphSystemPrompt({ topic: TOPIC, levelText: '基础到中级难度', scopeText: '核心概念', groupText: '1 或 2', groupExample: 1, prefix: 'a', min: 15, max: 25 })
  const user = graphUserPrompt({ topic: TOPIC, level: '基础和中级知识点', prefix: 'a', min: 15, max: 25, idMax: 30 })
  assert.equal(system, `你的任务是为指定主题生成结构化的知识点数据。主题是：「${TOPIC}」

请生成该主题的 15-25 个基础到中级难度知识点（group=1 或 2）。这些知识点应该是该主题领域内的核心概念，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"a1","label":"具体知识点名称","group":1}, ...],
  "links": [{"source":"a1","target":"a2","value":2}, ...]
}`)
  assert.equal(user, `主题：「${TOPIC}」—— 请生成该主题的基础和中级知识点（15-25个），id 用 a1~a30 格式。必须直接输出 JSON，不要任何解释。`)
})

/** 双线并行 task2：高级或应用层面 group=3，15-25 个，id b1~b30 */
test('双线 task2 prompt 逐字一致（高级或应用层面 group=3）', () => {
  const system = graphSystemPrompt({ topic: TOPIC, levelText: '高级或应用层面的', scopeText: '进阶内容', groupText: '3 或 4', groupExample: 3, prefix: 'b', min: 15, max: 25 })
  const user = graphUserPrompt({ topic: TOPIC, level: '高级和应用知识点', prefix: 'b', min: 15, max: 25, idMax: 30 })
  assert.equal(system, `你的任务是为指定主题生成结构化的知识点数据。主题是：「${TOPIC}」

请生成该主题的 15-25 个高级或应用层面的知识点（group=3 或 4）。这些知识点应该是该主题领域内的进阶内容，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"b1","label":"具体知识点名称","group":3}, ...],
  "links": [{"source":"b1","target":"b2","value":2}, ...]
}`)
  assert.equal(user, `主题：「${TOPIC}」—— 请生成该主题的高级和应用知识点（15-25个），id 用 b1~b30 格式。必须直接输出 JSON，不要任何解释。`)
})

test('守卫自检：守卫真能抓住措辞漂移', () => {
  // 自检思路：确认本文件的断言不是恒真的。
  // 2026-12-05 写这个守卫时它**当场抓到了真问题**：
  //   graphSystemPrompt 曾按 levelText 推断后半句（「入门/核心概念」/「进阶概念」/
  //   「高阶/前沿内容」三个取值），而原文双线 task1 用的是「核心概念」，
  //   不在映射里 → 抽出后措辞悄悄变了。现在 scopeText 改为显式传参。
  // 这里验证：给错 scopeText 产出的串必然与原文不同。
  const wrong = graphSystemPrompt({ topic: TOPIC, levelText: '基础到中级难度', scopeText: '高阶/前沿内容', groupText: '1 或 2', groupExample: 1, prefix: 'a', min: 15, max: 25 })
  const right = graphSystemPrompt({ topic: TOPIC, levelText: '基础到中级难度', scopeText: '核心概念', groupText: '1 或 2', groupExample: 1, prefix: 'a', min: 15, max: 25 })
  assert.notEqual(wrong, right, 'scopeText 传错应当产出不同串（否则本守卫测不出问题）')
  assert.ok(right.includes('领域内的核心概念'), '正确的 scopeText 应产出原文措辞')
  assert.ok(!wrong.includes('领域内的核心概念'), '错误的 scopeText 不应产出原文措辞')
})
