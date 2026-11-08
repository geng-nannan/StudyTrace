# 错题扫描契约 v2（冻结）— ST-SCAN-20261011-R1 实施基线

本文件是并行实施三个工作流时必须共同遵守的**冻结接口**。任何一方不得单方面改动本文件定义的字段名、枚举值或函数签名；需要变更时先改本文件并由主理人复核。

对应改进书条目：SC-01 ~ SC-11、SC-13、SC-14。SC-12 不在本次范围。

## 0. 硬约束

- 不新增依赖（后端仅 express/axios 等既有依赖；前端不新增 npm 包）。
- 不改 `db.js` 的既有表结构版本；新字段写在既有记录对象上，向后兼容。
- 不改变 `addWrongAnswer` / `addManualWrongAnswer` / `createDraftWrongAnswer` / `confirmWrongAnswerEntry` 的既有语义与默认值（A06 兼容约束）。扫描走**新增**入口。
- 旧记录没有新字段时，一律按 `legacy` 处理：保留原有可复习资格，不得猜成「已人工核对」，也不得凭空降级。
- 中文文案里不得出现无据的准确率数字（如「约 95%」「25%」）。
- 所有 prompt 字符串必须用 `node --check` 验证（模板字符串反引号陷阱）。

## 1. 状态维度（记录字段）

| 字段 | 枚举 | 默认 | 语义 |
| --- | --- | --- | --- |
| `recognitionStatus` | `completed` / `partial` / `failed` | `completed` | 识别完成度，不代表内容正确 |
| `matchStatus` | `matched` / `candidate` / `conflict` / `missing_answer` / `unmatched_number` / `sheet_failed` | — | 题号对应结果（前三个为 v2 新增，后三个沿用 v1） |
| `matchMethod` | `exact` / `sub_question_fallback` / `none` | `none` | 对应方式；`sub_question_fallback` 必须配 `matchStatus='candidate'` |
| `confirmationStatus` | `unreviewed` / `confirmed` / `edited` | 见 §3 | 人工内容确认 |
| `verdict`(判定) | `unknown` / `correct` / `incorrect` / `partial` | `unknown` | 由 `isCorrect` 承载：`null` = unknown |
| `gradingStatus` | `not_requested` / `completed` / `unavailable` / `failed` | `not_requested` | 评分状态 |
| `captureIntent` | `draft` / `wrong_answer` / `practice` / `discarded` | `draft` | 收录意图 |
| `answerSource` | `ai_derived` / `paper_printed` / `user_provided` | `ai_derived` | 参考答案来源 |

`isCorrect` 三态语义不变：`true` 答对、`false` 答错、`null` **未判定**。`null` 永不允许被写成 `false`。

## 2. 后端：`schemaVersion: 2`

`POST /api/ai/wrong-answer` 与 `POST /api/ai/wrong-answer-paired` 的 `data` 对象新增字段（其余 v1 字段保持不变，纯增量）：

```js
data: {
  schemaVersion: 2,
  batchId,                 // 已有；单批也应新增返回，便于保存侧做稳定 ID
  promptVersion: 'scan-v2',
  mode: 'single' | 'answer_sheet',
  // ...v1 字段全部保留（questions / unmatchedAnswers / 各计数）
}
```

### 2.1 `questions[]` 新增/变更字段

```js
{
  // —— v1 既有字段全部保留 ——
  index, questionNumber, pageNumber, questionType, questionText, options,
  studentAnswer, correctionText, answerPageNumber, correctAnswer, maxScore,
  explanation, tags, reviewed, _source,

  // —— v2 新增 ——
  questionId,              // 稳定 ID：`${batchId}-q-${index}`（单批也用同一规则）
  questionNumberRaw,       // 模型原样输出（未规范化）
  questionNumberNormalized,// 规范化后的完整号（见 §2.4）；识别不出为 null
  mainNumber,              // 主号，如 '12'
  subQuestionPath,         // 小题路径，如 '1'（来自 '12(1)'）；无则 null
  referencePoints,         // 原卷参考评分要点：[{ point, weight }]，**不含 hit**
  scorePoints: [],         // 学生得分点：配对模式恒为 []
  gradingStatus,           // 配对基础版恒 'not_requested'
  gradingFailed: false,    // 配对基础版恒 false（不评分就谈不上失败）
  score: null,             // 配对基础版恒 null（绝不写 0）
  scoreRate: null,         // 配对基础版恒 null
  verdict: null,           // 配对基础版恒 null
  isCorrect: null,         // 配对模式恒 null（含重试路径）
  answerSource,            // 'paper_printed' 当模型明确抄自卷面答案，否则 'ai_derived'
  originConfidence,        // 原卷轮该题置信度
  studentConfidence,       // 答题卡轮该条作答置信度；无对应作答时 null
  studentNote,             // 答题卡轮该条 note；无则 ''
  matchStatus, matchMethod, matchNote,
  matchCandidates: []      // [{ questionNumber, studentAnswer, pageNumber, confidence, note }]
}
```

**单批模式**（`/ai/wrong-answer`）沿用 v1 的评分行为（它能看到题干与作答），但必须：
- 补 `questionId`、`promptVersion`、`answerSource`、`gradingStatus`、`studentConfidence`（= 该题自身 confidence）、`recognitionStatus`。
- `gradingStatus` 取值：解答题有评分点/分数 → `completed`；`gradingFailed` → `failed`；选择填空无评分点但已判定 → `completed`；`score === null` 且非解答题 → `unavailable`。
- `score === null` 时 `isCorrect` 保持 `false` 之外的语义：`gradingFailed` 为 true 时 `isCorrect` 一律为 `null`（未判定），**不得**用 `false` 冒充。

### 2.2 配对模式评分分离（SC-03，P0）

- 原卷轮的 `scorePoints` 必须归入 `referencePoints`，**绝不进入 `scorePoints`**。
- 原卷轮**不得**调用 `normalizeGrading` 产出学生成绩；`isCorrect`、`score`、`scoreRate`、`verdict`、`scorePoints`、`gradingFailed` 按 §2.1 的固定值输出。
- 结构补全重试：可以重跑原卷轮补 `referencePoints`，但**禁止**写入 `isCorrect` / `score` / `scoreRate` / `verdict` / `scorePoints` / `gradingFailed`。重试前后配对题的判定必须恒为 `null`。
- 重试判据改为「`referencePoints` 缺失的解答题数量」，不再用 `gradingFailed`。

### 2.3 题号对应（SC-04 / SC-05，P1）

新增纯函数模块 `backend/src/utils/questionMatch.js`，导出：

```js
normalizeQuestionNumber(value)  // 全角→半角、去「第/题/、/．」与空白；**不剥括号**
mainQuestionNumber(value)       // 首段连续数字
subQuestionPath(value)          // '12(1)'→'1'，'12(1)(2)'→'1|2'，无括号→null
parseQuestionNumber(value)      // { raw, normalized, main, sub } ；main 为空时 normalized=null
matchAnswerToQuestion(question, answers, used, otherExactNumbers)
  // → { answer, matchStatus, matchMethod, matchNote, candidates }
```

规则（必须同时满足 A07 / A08）：
1. **精确匹配**：主号与完整号都相等 → `matchStatus='matched'`, `matchMethod='exact'`。
2. **中文数字**：`十二`→`12`、`一`→`1`、`二十三`→`23`；`十二(1)`→ `12(1)`。支持「十」「十X」「X十」「X十Y」形式。转换失败保留原值并在 `matchNote` 说明。
3. **小题兜底**：只在当前题的主号下兜底，`matchStatus='candidate'`, `matchMethod='sub_question_fallback'`；兜底不得抢走 `otherExactNumbers` 里已被其他题精确点名的作答。
4. **多小问**：原卷 `12` 面对答题卡 `12(1)`/`12(2)` 两条时，第一条走兜底成为 `matched`(candidate)，其余进入 `matchCandidates` 且**不得静默丢弃**（必须出现在 `unmatchedAnswers` 或 `matchCandidates`）。
5. **冲突**：同一 `questionNumber` 在答题卡上有 ≥2 条作答、且都被同一题消费 → `matchStatus='conflict'`，`matchCandidates` 填全部候选，不自动选定。已有 `used` 记账语义保留（按作答对象记账）。
6. `parseQuestionNumber` 对 `null` / `''` / 非字符串返回 `{ raw:'', normalized:null, main:'', sub:null }`。

### 2.4 质量提示透传（SC-06，P1）

`matchCandidates`、`studentConfidence`、`studentNote` 必须来自**答题卡轮**的作答对象；`originConfidence` 来自原卷轮。任一字段缺失时用 `null`/`[]`/`''`，不得回落到原卷轮的值。

### 2.5 输出校验（SC-09，P1）

新增 `backend/src/utils/scanValidation.js`，导出 `validateScanQuestions(raw, { maxCount = 60 } = {})`：
- 非数组 → `{ ok:false, code:'AI_OUTPUT_INVALID' }`；超 `maxCount` 截断并在 `warnings` 记录。
- 逐项类型收敛：`questionText` 非字符串 → `''`；`options` 非数组 → `[]`（并截断到 10 项、每项 ≤2000 字）；`questionType` 不在 `choice|fill|essay` → `choice`；`pageNumber` 必须为正整数，否则 `null`；`confidence` 不在 `[0,1]` → `null`；`tags` 非数组 → `[]`（截断 5 项、每项 ≤32 字）；`maxScore` 非正有限数 → `null`。
- 丢弃完全空项（无 `questionText` 且无 `correctAnswer`），计入 `warnings.dropped`。
- 全部被丢弃且原始非空 → `{ ok:false, code:'AI_OUTPUT_INVALID' }`。
- 返回值 `{ ok:true, questions, warnings }`。

两个路由都必须经过该校验；异常不得 500，必须走 `AI_OUTPUT_INVALID`(502) 或逐项收敛。

### 2.6 图片体积契约统一（SC-09）

配对模式除各自 `validateImages` 外，必须再校验**两组解码字节之和** ≤ `LIMITS.images.maxDecodedBytesTotal`，超出返回 413 + `code:'IMAGES_TOO_LARGE_TOTAL'`。

### 2.7 取消与观测（SC-11 / SC-14）

- 两个路由在每轮调用前后检查 `signal.aborted`，并在日志中记录 `batchId`、阶段、耗时 ms、题数、错误码。**不得记录** Base64、Authorization、题干全文。
- 新增日志前缀统一为 `[/ai/wrong-answer]` / `[/ai/wrong-answer-paired]`，追加 `batchId=...` 字段。

### 2.8 错误码表（SC-13）

| HTTP | code | 触发 |
| --- | --- | --- |
| 401 | `AUTH_REQUIRED` | 未认证（既有） |
| 429 | `RATE_LIMITED` | 限流（新增：限流响应体带 `code`） |
| 502 | `AI_OUTPUT_INVALID` | 模型输出不可用（既有） |
| 502 | `ORIGIN_NO_QUESTIONS` | 原卷识别不到题目（既有） |
| 413 | `TOO_MANY_IMAGES` / `IMAGE_TOO_LARGE` / `IMAGES_TOO_LARGE_TOTAL` | 图片限制 |
| 504 | `AI_TIMEOUT` | 上游超时（新增 code，文案不变） |
| 503 | `AI_BUSY` | 排队已满（既有） |

## 3. 前端：切片 API（冻结签名）

`frontend/src/store/slices/wrongAnswerSlice.js` 新增：

```js
/**
 * 原子保存一个扫描批次。全部成功才落地；任一失败整批不落地。
 * @param {Object}   p
 * @param {Array}    p.items   - 待保存记录（已含 id / 三态判定 / confirmationStatus）
 * @param {string}   p.intent  - 'draft' | 'wrong_answer' | 'practice'
 * @param {string}   p.batchId
 * @returns {Promise<{ ok:boolean, savedIds:string[], error?:string, code?:string }>}
 */
saveScanBatch({ items, intent, batchId })
```

行为契约（A03 / A05）：
1. **稳定 ID**：调用方传入 `item.id`（形如 `${batchId}-wa-${index}`）。同 ID 已存在时**覆盖更新**，不新增第二条；重复点击最多一条。
2. **原子**：用一次 `db.transaction('rw', db.wrongAnswers, db.tags, async () => {...})` 写入全部记录与新增标签。事务抛错 → 不改内存 `wrongAnswers`、不调用 `ensureTagsExist`、返回 `{ ok:false, error, code:'DB_WRITE_FAILED' }`。
3. **成功后才改内存**：事务成功后再 `set({ wrongAnswers })` 并 `ensureTagsExist`。
4. `intent` 决定写入的记录形态（与记录字段映射见 §4）。
5. 返回 `savedIds` 按传入顺序。

其余既有 action 一律不改签名与默认值。

## 4. intent → 记录字段映射（冻结）

| 字段 | `draft` | `wrong_answer` | `practice` |
| --- | --- | --- | --- |
| `confirmationStatus` | `unreviewed` | `confirmed` | `confirmed` |
| `captureIntent` | `draft` | `wrong_answer` | `practice` |
| `status` | `'draft'` | `correctAnswer` 非空 → `'corrected'`，否则 `'confirmed'` | `'confirmed'` |
| `reviewed` | `false` | `true` | `true` |
| `isCorrect` | 原样三态（`null` 保持 `null`） | 必须为 `false` | 必须为 `true` |
| 参与错误统计 | ❌ | ✅ | ❌ |
| 可进复习队列 | ❌ | ✅（沿用 `canEnterWrongAnswerReview`） | ❌ |

`wrongAnswerStatus.js` 新增（不得改动既有函数语义）：

```js
export const CONFIRMATION_STATUS = { UNREVIEWED:'unreviewed', CONFIRMED:'confirmed', EDITED:'edited', LEGACY:'legacy' }
/** 未确认草稿返回 false；legacy（无字段）返回 true 以保留既有资格 */
export function isConfirmedWrongAnswer(wa)
/** true 表示这是新契约之前的遗留记录（无 confirmationStatus 字段） */
export function isLegacyRecord(wa)
/** 新契约下的草稿（不可进复习、不参与错误统计） */
export function isUnconfirmedDraft(wa)
/** 错误统计资格：已确认 wrong_answer 且 isCorrect === false */
export function countsAsError(wa)
```

`canEnterWrongAnswerReview` 增补一条：`isUnconfirmedDraft(wa)` 为 true 时返回 `false`。其余分支保持原样。

## 5. 前端 UI 契约

### 5.1 `ScanModal.jsx`（SC-11 / SC-13）
- 请求必须传 `signal`（`AbortController`）；弹窗关闭时 `abort()`。
- 关闭后到达的旧响应用批次号隔离：仅当响应的 `batchId` 等于当前活动批次才写入状态，否则丢弃。
- 错误映射（按 `code` 优先、HTTP 状态兜底）：
  - `AUTH_REQUIRED` / 401 → 「登录状态已失效，请重新登录后重试」
  - `RATE_LIMITED` / 429 → 「请求过于频繁，请稍后重试」
  - `AI_TIMEOUT` / 504 → 「识别超时，请减少图片数量后重试」
  - `AI_BUSY` / 503 → 「AI 服务排队已满，请稍后重试」
  - `AI_OUTPUT_INVALID` / 502 → 「AI 返回格式异常，请重试」
  - `ORIGIN_NO_QUESTIONS` → 既有文案
  - 图片类 → 既有文案
  - **不得**把 401/403 解释成「上游密钥错误」或引导普通用户改 `.env`。

### 5.2 `ResultReviewPanel.jsx`（SC-01 / SC-07 / SC-10）
- **逐题三态判定控件**：`待核对 / 答对 / 答错`，默认「待核对」（`isCorrect === null`）。`null` 绝不自动变成 `false`。
- **默认不勾选**：`_selected` 默认 `false`；「全选」只选当前可见题。
- **两个保存按钮**（文案固定）：
  - 「保存待核对草稿」→ `saveScanBatch({ intent:'draft' })`，保存所有勾选项（含 `isCorrect === null`）。
  - 「加入已确认错题」→ `saveScanBatch({ intent:'wrong_answer' })`，仅保存 `isCorrect === false` 且已勾选的题；若存在 `isCorrect === false` 但未勾选/未判定，按钮禁用并提示先逐题确认。
  - 「暂不保存」→ 关闭。
- **异步保存反馈**：保存中禁用按钮并显示进行中；`ok === false` 时**不关闭面板**、不清空编辑、用 `toast.error` 显示错误并保留重试入口；`ok === true` 才提示成功并关闭。
- **编辑失效（SC-07 / A10）**：编辑 `questionText` / `options` / `studentAnswer` / `correctAnswer` 后，该题 `gradingStatus` 置 `'invalidated'`，`score`/`scoreRate`/`verdict`/`scorePoints` 清空、`isCorrect` 回 `null`、`confirmationStatus` 置 `'edited'`。
- **原图定位（SC-07）**：题目卡片显示来源标注（原卷第 N 张 / 答题卡第 N 张）与 `answerPageNumber`；配对模式显示 `matchStatus` 徽章与 `matchCandidates` 候选项（可选择把候选作答改为本题作答）。
- **质量提示分离（SC-06）**：置信度显示必须区分「题干置信度」与「作答置信度」；作答置信度低或 `studentNote` 非空时给出作答风险提示，不得用题干高置信度掩盖。
- **删除无据数字（SC-10）**：「实测约 95% 准确」这类表述改为不带数字的提示。

## 6. 验收场景映射

| 场景 | 工作流 | 关键断言 |
| --- | --- | --- |
| A01 | A | 配对题 `isCorrect===null`、`score===null`、`gradingStatus==='not_requested'`；重试后仍为 `null` |
| A02 | B/C | 未判定题不进错误统计；草稿不进复习 |
| A03 | B | 事务失败 → `ok:false`、内存无新增、面板不关闭 |
| A05 | B/C | 重复保存同 `batchId` 只留一条 |
| A07 | A | 十二/全角/12(1)/3与3(2) 规范化与不抢配 |
| A08 | A | 冲突给候选、不猜配 |
| A09 | A/C | 原卷高 confidence + 作答低 confidence 并存 |
| A10 | C | 编辑后评分失效 |
| A11 | A | 畸形输出 → 受控 502 或逐项收敛 |
| A13 | C | 取消传后端、旧响应不覆盖 |
| A16 | C | 错误码 → 用户可执行提示 |
