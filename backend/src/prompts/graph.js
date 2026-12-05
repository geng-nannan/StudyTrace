/**
 * 知识图谱并行生成的 prompt 模板（2026-12-05 从 lib/deepseek.js 抽出）
 *
 * 抽出的原因：`parallelGenerateGraph` 原本 184 行，其中约一半是内联的
 * prompt 文本——函数复杂度高不是逻辑复杂，是文本占了行数。把措辞外置后
 * 逻辑清晰可读，措辞也能像 src/prompts/scan.js 那样被守卫测试钉住。
 *
 * 措辞要点（改动时注意）：
 *   - 必须强调「该主题领域内的概念，而非解释"知识图谱"这个词本身」——
 *     否则模型会输出关于图谱本身的元概念，而不是学科知识点。
 *   - 必须要求「纯 JSON、不要任何额外文字」——多出的解释会让 extractJSON 失败。
 *   - id 前缀按分支区分（a/b/c），合并时要靠它重映射统一 ID。
 */

const GRAPH_SYSTEM_HEAD = '你的任务是为指定主题生成结构化的知识点数据。主题是：「{topic}」'

const GRAPH_JSON_SHAPE = `输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"{prefix}1","label":"具体知识点名称","group":{group}}, ...],
  "links": [{"source":"{prefix}1","target":"{prefix}2","value":2}, ...]
}`

/**
 * @param {string} topic      主题
 * @param {string} levelText  难度描述（如「基础」「中等难度」「高级或应用层面」）
 * @param {string} scopeText  领域定位描述。**必须显式传，不要靠 levelText 推断**——
 *                            2026-12-05 实测踩过：按 levelText 推断只有三个取值
 *                            （入门/核心概念、进阶概念、高阶/前沿内容），而原文双线 task1
 *                            用的是「核心概念」，不在映射里 → 抽出后措辞悄悄变了。
 *                            prompt 措辞是资产，宁可多传一个参数。
 * @param {string} groupText  group 的**描述文字**，原样插入（group=3 或 4）。
 *                            注意它与 groupExample 可能不同：原文两处「高级或应用层面」
 *                            的描述写「3 或 4」，而 JSON 示例里写具体数字 3。
 *                            2026-12-05 踩过：曾把两者合并成一个参数，
 *                            导致 prompt 从「group=3 或 4」变成「group=3」，
 *                            5 条按正则路由的测试当场红。
 * @param {number|string} groupExample JSON 示例里的 group 数字
 * @param {string} prefix     id 前缀（a/b/c），合并时用于重映射
 * @param {number} min        知识点数量下限
 * @param {number} max        知识点数量上限
 */
function graphSystemPrompt({ topic, levelText, scopeText, groupText, groupExample, prefix, min, max }) {
  return `${GRAPH_SYSTEM_HEAD.replace('{topic}', topic)}

请生成该主题的 ${min}-${max} 个${levelText}知识点（group=${groupText}）。这些知识点应该是该主题领域内的${scopeText}，而非解释"知识图谱"这个词本身。

${GRAPH_JSON_SHAPE.replace(/\{prefix\}/g, prefix).replace('{group}', String(groupExample))}`
}

/**
 * @param {string} topic  主题
 * @param {string} level  难度描述，**必须是原文里的完整短语**
 *                        （如「基础概念」「中级知识点」「高级和应用知识点」）——
 *                        2026-12-05 实测：传「基础概念」却拼成「基础概念知识点」会多出三个字，
 *                        prompt 措辞是资产，不能凭重构改掉。
 * @param {string} prefix id 前缀
 * @param {number} min    数量下限
 * @param {number} max    数量上限
 * @param {number} idMax  id 数字上限（如 a1~a15 则传 15）
 */
function graphUserPrompt({ topic, level, prefix, min, max, idMax }) {
  return `主题：「${topic}」—— 请生成该主题的${level}（${min}-${max}个），id 用 ${prefix}1~${prefix}${idMax} 格式。必须直接输出 JSON，不要任何解释。`
}

module.exports = { graphSystemPrompt, graphUserPrompt }
