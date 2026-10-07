# 计划执行书：统一 AI 模型至 DeepSeek V4.1 Flash（文本 + 视觉合一）

| 项目 | 内容 |
| --- | --- |
| 文档编号 | ST-PLAN-20260922 |
| 交付对象 | Claude Code（DeepSeek 后端），独立执行 |
| 提出人 | 楠 |
| 日期 | 2026-09-22 |
| 执行模式 | **夜间无人值守**：楠已就本计划全部决策项完成授权（见【楠的决策记录】），执行中不再向楠提问 |
| 前置状态 | 安全整改已完成（`c36ab34`），后端测试 72/72、前端 691/691 基线 |

## 【楠的决策记录】（2026-09-22 22:33 确认，执行方无权更改）

| # | 决策项 | 楠的决定 |
| --- | --- | --- |
| D1 | thinking 策略 | **结构化输出端点关闭，长文生成端点保留默认**（见 Step 3 分类清单） |
| D2 | GIF 白名单 | **不放宽**，维持 PNG/JPG/WebP 三种（本次迁移不碰 `aiLimits.js`） |
| D3 | Step 4 验收测试图 | **使用网上公开的初中试卷扫描图**（V4.1 支持 image URL）；楠睡醒后可补自己的作业图二次复核 |
| D4 | 识别质量劣化兜底 | **继续使用新模型，不回退**；完整保留劣化证据（两版原始输出对比）写进报告，等楠醒来决策后续 |

## 【目标】

将 StudyTrace 后端的**文本生成**与**图片识别**两条 AI 链路统一到 DeepSeek V4.1 Flash（原生多模态），消除 `deepseek-vl2` 独立视觉模型依赖，降低运维与调用成本。全程可回退。

## 【已验证事实】（2026-09-22 多源核实，勿凭印象推翻）

| 事实 | 来源 |
| --- | --- |
| V4.1 Flash（2026-09-10 发布）原生多模态，视觉从头训练，无独立 vision 端点 | DeepSeek 官网、HuggingFace model card 转述、百度百科 |
| API 模型 ID 为 `deepseek-flash`；**本项目 2026-09-21 实测 DeepSeek 服务端已返回 served model "deepseek-flash"**（`deepseek-chat` 请求） | 本机 curl 实测 + chat-deep.ai |
| 旧名 `deepseek-v4-flash`、`deepseek-v4-flash-vision-exp` 仍兼容路由到 V4.1 Flash，但属退役名 | 百度百科、chat-deep.ai |
| ⚠️ 未验证：`deepseek-vl2` 是否仍被路由（Step 0 实测确认） | — |
| 图片支持 JPEG/PNG/GIF/WebP，data URL 单张上限 32MiB，每张计费上限 1024 input tokens | chat-deep.ai（2026-09-11 校对版） |
| **thinking mode 默认开启（high effort），reasoning tokens 按 output 计费**；可用 `{"thinking":{"type":"disabled"}}` 关闭 | chat-deep.ai；Step 0 需实测本项目的请求格式是否接受该参数 |
| 定价低于 V4 Flash：闲时输入 $0.15/1M（cache-miss）、输出 $0.6/1M | chat-deep.ai、量子湃实测文 |

**已知质量风险**：量子湃实测显示 V4.1 Flash 读图存在**单位级/细节精度问题**（如 €548M 读成 548 亿），但 DocVQA 基准 95.6 分对「试卷扫描图 → 结构化题目」场景是利好。→ 必须做真实试卷图对比验收（Step 4）。

## 【现状证据】

| 位置 | 现状 |
| --- | --- |
| `backend/.env:14` | `DEEPSEEK_MODEL=deepseek-chat`（实际已被路由到 V4.1 Flash） |
| `backend/.env:17` | `DEEPSEEK_VISION_MODEL=deepseek-vl2`（错题识别在用，唯一视觉链路） |
| `backend/src/routes/ai.js:5` | fallback `deepseek-v4-flash`（退役名） |
| `backend/src/routes/ai.js`（/ai/wrong-answer 内） | `model: process.env.DEEPSEEK_VISION_MODEL \|\| 'deepseek-vl2'`（显式覆盖） |
| `backend/.env.example:14,17` | 与上述同步，需一起更新 |

结论：文本链路事实上已经在 V4.1 Flash 上，**本计划的核心是把视觉链路从 `deepseek-vl2` 迁过来，并把显式模型覆盖拆掉，做到一处配置管全部**。

## 【范围】

**内**：模型名统一、视觉链路迁移、thinking 策略、配置/代码/文档同步、端到端验收。
**外**：不改任何业务 prompt、不改 KeyPool/缓存/限流逻辑（安全整改产物一律不动）、不做前端改动。

## 【执行步骤】（每步独立验收，通过才进下一步；任一步失败即停，勿跳步）

### Step 0：模型路由实测（只读，不改任何文件）

1. 用 `backend/.env` 的 Key 依次向 `https://api.deepseek.com/chat/completions` 发最小请求（`max_tokens: 5`），模型名分别用：`deepseek-chat`、`deepseek-v4-flash`、`deepseek-flash`、`deepseek-vl2`，记录各自 HTTP 状态与响应中的 `model` 字段。
2. 追加一次带图片的最小多模态请求（1 张 1×1 PNG data URL）给 `deepseek-flash`，确认 OpenAI vision 格式（`image_url`）可直接使用。
3. 追加一次带 `{"thinking":{"type":"disabled"}}` 的请求，确认参数被接受。

**验收标准**：4 个模型名的实测结果记录成表；`deepseek-flash` 文本+图片+thinking 参数三测全通过。
**不通过处理**：`deepseek-vl2` 已 4xx 属预期内（消险依据）；`deepseek-flash` 图片/thinking 任一失败 → 停止，把实测结果原样报告楠，勿继续。

### Step 1：配置统一

1. `backend/.env`：`DEEPSEEK_MODEL=deepseek-flash`；删除 `DEEPSEEK_VISION_MODEL` 行。
2. `backend/.env.example` 同步（占位注释写明「文本与视觉统一模型」）。

**验收标准**：`grep -c "DEEPSEEK_VISION_MODEL" backend/.env` 为 0；`node --check backend/src/index.js` 通过。
**回退**：恢复两行旧值即可（旧名仍被路由，回退零风险）。

### Step 2：代码统一

1. `/ai/wrong-answer`：删除 `model: process.env.DEEPSEEK_VISION_MODEL || 'deepseek-vl2'` 覆盖，随全局模型走。
2. 全仓检索 `DEEPSEEK_VISION_MODEL`、`deepseek-vl2`、`deepseek-v4-flash` 残留引用，逐一处理（`ai.js:5` fallback 改 `deepseek-flash`；文档提及处更新或标注退役）。
3. `/ai/health` 返回体中追加 `servedModel` 字段：发一次 1-token 请求取响应 `model` 字段并缓存 10 分钟（仅管理员测试连接时触发，不在常规探活路径）。

**验收标准**：`grep -rn "DEEPSEEK_VISION_MODEL\|deepseek-vl2" backend/src backend/.env*` 零命中；后端测试全绿。
**回退**：单 commit，`git revert` 即可。

### Step 3：thinking 策略（已授权 D1，直接执行，无需再确认）

按 D1 分类落地，实现方式：封装进 `utils/aiPolicy.js` 的 `normalizeRequestOptions`（每端点一个 `thinking` 开关），不要散落在各 route。参数格式以 Step 0 实测为准。

| 端点 | 输出形态 | thinking |
| --- | --- | --- |
| `/ai/wrong-answer`、`/ai/grade-exam`、`/ai/generate-exam`、`/ai/flashcards`、`/ai/generate-graph`、`/ai/mindmap`、`/ai/feynman-review` | 结构化 JSON | **disabled** |
| `/ai/quiz`、`/ai/weekly-insight` | 自由文本生成 | 保留默认 |

**验收标准**：抽 3 个端点实测——关 thinking 的响应不含 reasoning 内容、耗时明显下降；后端测试全绿。
**回退**：aiPolicy.js 单文件 revert。

### Step 4：端到端质量验收（关键步骤，不可跳过；已授权 D3/D4）

1. **测试图来源（D3）**：使用网上公开的初中试卷/作业扫描图（含手写作答的优先，贴近真实场景），以 image URL 或下载后转 data URL 方式调用 `/ai/wrong-answer`（注意本机上限：单图 ≤4MB、PNG/JPG/WebP）。选 1~2 张固定下来，把图片来源 URL 记进报告。
2. 用迁移后配置跑识别，检查：题数是否与图中可见题数一致、题型判定、学生答案提取、标签质量、confidence 分布。
3. 跑一次 `/ai/generate-graph` 确认文本链路无回归。
4. 全量回归：后端 72/72、前端 691/691、生产构建。

**验收标准（客观化，无人值守可判定）**：识别请求 HTTP 200 且返回合法 JSON；识别题数 ≥ 图中题数的一半且无明显张冠李戴（学生答案与正确答案字段非全部雷同）；全量测试全绿。
**劣化处理（D4，已授权）**：若发现漏题/答案张冠李戴等质量问题——**不回退、不换模型**，继续完成迁移；将新链路原始输出全文（含问题点标注）写进报告的「质量观察」一节，等楠醒来决策。`deepseek-vl2` 若 Step 0 已确认 4xx，则无从对比属正常，报告中注明即可。

### Step 5：文档收尾

CHANGELOG.md 增补条目；`docs/ARCHITECTURE.md` 如提及模型栈则同步。提交 commit：`feat(ai): unify text & vision on DeepSeek V4.1 Flash (deepseek-flash)`。

## 【风险表】

| 风险 | 等级 | 缓解 |
| --- | --- | --- |
| V4.1 Flash 读图细节精度（第三方实测有单位级错误案例） | 中 | Step 4 真实试卷图对比；错题识别本身带 confidence + 「待人工确认」机制兜底 |
| `deepseek-vl2` 随时可能下线（退役趋势明确） | 高（不迁移的风险） | 本计划本身就是消险；Step 0 留存实测证据 |
| thinking 默认开启导致费用/延迟上涨 | 中 | Step 3 显式关闭策略（D1 已授权），封装在 aiPolicy 单点 |
| GIF 被现有 MIME 白名单（PNG/JPG/WebP）拒收 | 低 | **D2 已决策：不放宽**。拍作业场景用不到 GIF，维持 9-21 安检现状 |
| 服务端模型路由策略变化（无 immutable 保证） | 低 | `/ai/health` 暴露 servedModel；Step 0 的回归脚本可随时重跑 |

## 【夜间无人值守守则】

1. **不再向楠提问**：本计划全部决策项已在【楠的决策记录】中授权，按表执行即可。
2. **遇计划外情况分级处理**：
   - 阻塞型（验收不通过、构建失败、Step 0 关键前提不成立）→ **停止后续步骤**，写清楚现场证据，等楠醒来；
   - 开放型小问题（命名、注释措辞等）→ 选**最保守方案**执行，并在报告「待楠复核」一节登记，不要自作主张扩大改动面。
3. **改动面纪律**：只碰本计划列出的文件；`git status` 里出现计划外文件改动时，先查原因再决定是否保留。
4. **只本地 commit，不 push**：所有提交留在本地 `main`，推送由楠醒来后决定。
5. **密钥纪律**：全程不打印、不复制 `backend/.env` 中的 Key 内容到任何日志/报告/commit message。

## 【完成定义 DoD】

- [ ] Step 0 实测记录表（4 模型名 + 图片 + thinking）
- [ ] `.env` / `.env.example` / 代码 / 文档四处模型名统一，`deepseek-vl2` 零残留
- [ ] thinking 策略按 D1 落地（结构化关 / 生成留）
- [ ] 公开试卷图端到端识别通过客观验收标准（D3）
- [ ] 后端 72/72、前端 691/691、构建通过
- [ ] 独立 commit（仅本地不 push），附回退说明（改回 `.env` 两个变量即回退）
- [ ] 报告含「待楠复核」一节：质量观察（D4 证据）、夜间守则第 2 条登记项、建议楠醒后用自己的作业图二次复核

## 【给执行方的三句话】

1. **先测后改**：Step 0 的路由实测是所有后续动作的数据地基，跳过它等于闭眼迁移。
2. **别动安全整改**：KeyPool、缓存哈希、限流、认证、输入上限这批 2026-09-21 刚落地的代码一律不碰——GIF 白名单也已决策**不放宽**（D2），`aiLimits.js` 同样不碰。
3. **决策已锁死**：所有原需楠拍板的点都在【楠的决策记录】里了，遇到记录之外的开放型问题选最保守方案并登记，阻塞型问题直接停——**不要猜楠会怎么选**。
