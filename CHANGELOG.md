# 变更日志

## 2026-10-30 — 复习模式：阅读材料原文（passageText）全链路

[ST-REVIEW-20261030] 语文/英语阅读题常出现「只存了题目、没存原文」——错题本里只剩一句「阅读下面的文字，完成…」，复习时根本无从作答。补一条材料字段，从识别到复习打通。

- **数据字段**：错题记录新增 `passageText`（材料原文），与 `questionText` 分开存；无索引字段，**不需要 IndexedDB 版本升级**，历史记录读出来是 `undefined`，各处按空值降级
- **AI 识别自动提取**：`/ai/wrong-answer`（单卷）与 `/ai/wrong-answer-paired`（原卷+答题卡）的 prompt 新增 §2.6 —— 材料逐字完整转录进 `passageText`，**同一段材料覆盖的每道题都要各带一份**（学生单独复习第二题时也要有材料）；没有材料的题返回空字符串，不许复制题干凑数
- **核验与精确评分带上材料**：`/ai/verify-answer`、`/ai/regrade` 接受 `passageText` 并注入 user message，避免「答案对不对」在缺材料的情况下判偏
- **复习页**：错题卡片顶部新增材料区块——有材料时默认展开、可收起、可「修正材料」；缺材料且判定为需要材料（语文/英语整科，或题干含「阅读下面/文言文/语段」等措辞）时给「补录材料原文」就地录入，保存后直接写回该错题，不推进本轮进度
- **录入与详情页**：手动录入表单新增「材料原文（选填）」（并随 AI 核验一起提交）；识别结果确认面板可在 ✎ 编辑里直接改材料，改材料**不作废已有判分**（`passageText` 不在 `EDITABLE_GRADING_FIELDS` 内）；`/wrong-answers/:id` 详情页同样可查看与修正
- **顺带修掉的复习缺陷**：
  - 闪卡「你的回答」文本框此前无 `value` 绑定，**输入内容完全不被保存**；改为受控输入，查看答案时把你的回答与正确答案并排对照
  - `restoreSession()` 的返回值除带 `sessionId` 的回跳外被直接丢弃 —— 中途退出再进来会从第 1 题重来。现在未完成的会话优先续做（带 `type/id` 的专项入口类型不匹配时才另开一轮），并在卡片顶部提示「已接着上次的进度继续」
  - `createSession()` 先按 10 项上限裁剪再过滤类型，前面全是知识点项时过滤后可能剩 0 项、误显示「今天的复习已经完成」；改为先过滤再裁剪
  - 切换题目时清空上一题遗留的作答/材料编辑状态，避免答案串题
- **回归**：后端 306/306、前端 975/975、生产构建通过

## 2026-09-22 — AI 模型统一至 DeepSeek V4.1 Flash（文本 + 视觉）

[ST-PLAN-20260922] 本机实测：服务端现仅支持 `deepseek-flash` 与 `deepseek-v4-pro`，旧视觉模型 `deepseek-vl2` 已返回 400 —— 迁移前错题识别链路实际不可用。

- **模型名统一**：`DEEPSEEK_MODEL=deepseek-flash`（V4.1 Flash 原生多模态）；`backend/.env` 与 `.env.example` 删除独立 `DEEPSEEK_VISION_MODEL` 配置，退役名 `deepseek-v4-flash` 从代码 fallback 中清除
- **视觉链路**：`/ai/wrong-answer` 移除 `deepseek-vl2` 显式覆盖，随全局模型走；图片仍以 OpenAI `image_url` data URL 格式提交
- **thinking 策略**：7 个结构化 JSON 端点（错题识别/试卷批改/试卷生成/闪卡/图谱/思维导图/费曼评分）显式关闭思考，`/ai/quiz`、`/ai/weekly-insight` 保留服务端默认；同 body 实测关闭后耗时降至 1/1.8~1/5.7、响应无 reasoning 内容
- **可观测性**：`/api/ai/health?probe=1`（管理员测试连接）向上游取一次 `servedModel` 并缓存 10 分钟，用于发现服务端路由漂移；常规探活仍零上游调用
- **回归**：后端 88/88、前端 692/692、生产构建通过；真实试卷图端到端识别通过（题数与图中一致、无误配答案）
- **已知阻塞项（待决策）**：`aiLimits.scanPayload` 的单字段 64KB 上限同样作用于 `images[]`，导致任何 >48KB 的真实照片在调用上游前被 413 拦截（与本次迁移无关的既有缺陷）；详见 `deliverables/AI模型统一验收报告-2026-09-22.md`

## 2026-08-28 — 缺口修复批次

经两轮 AI 交叉审查（缺口筛查 + 逐条核验）后集中修复：

- **依赖归位**：`@phosphor-icons/react` 从根 package.json 移入 `frontend/package.json`（原先为幽灵依赖，fresh clone 按 README 安装会构建失败）
- **AI 配置 UI 修正**：删除从未接入设置导航的死组件 `AiSettings`；高级设置中误导性的"API Key"明文输入改为服务端配置说明（AI 密钥由 `backend/.env` 管理），保留学习助手 API 地址与连接测试
- **云同步 push/pull 对齐**：`authSlice.buildCloudPayload` 移除 pull 端从不回填的派生字段（番茄钟汇总、心流摘要、考试统计），消除"上传后重新登录不能回填"的不对称；设置页新增「云账户」标签（AccountSettings 接入导航），同步范围说明与真实 payload 一致
- **Windows 启动脚本**：`start.bat` 由 GBK 转为 UTF-8 + 统一 CRLF（原编码与 `chcp 65001` 矛盾导致中文乱码），Node 版本要求对齐 README 的 18+
- **文档对齐**：README 填入真实 clone 地址、移除"番茄钟"宣传（无产品入口）、补云同步范围说明；PRODUCT.md 措辞与代码事实对齐；ARCHITECTURE.md 后端目录树按实际结构重写（KeyPool 在 routes/ai.js，无 services 目录）；过时的 AI 执行书移入 `docs/archive/`；`docs/README.md` 加历史文档标注；adaptive 路由注释与实现对齐
- **仓库卫生**：`.gitignore` 补充 `.workbuddy/`、`.omx/`
- **ClickEffects（点击特效）**：补 7 条单元测试（Provider 契约/节流/undo-redo/开关/自动清理/maxHistory）；修复 reducer 缺失 `CLEANUP` case（效果永不清理、DOM 与内存堆积）和 `maxHistory` 不生效两处 bug，随本批次正式提交

## 2026-08-21 ~ 08-27 — v1.0.0 之后（补记）

- `93a0441` feat(ui): unify shared interface icons — CuteIcon 统一图标（+4 条测试）
- `109c6ee` feat(graph): connect knowledge graph to learning actions
- `bec7a70` chore(scripts): track cross-platform launch scripts (Mac/Windows)
- `fb1998a` docs: open-source ready README with MIT license

## 2026-07-31 — v1.0.0 封版

### 收尾固化（5 个主题提交）
- **后端生产化**：CORS 白名单抽为可测模块（corsPolicy.js + 50 个后端测试）、CSP 收紧（script-src 无 unsafe-inline、object-src 'none'）、生产模式单进程托管 frontend/dist、诊断日志不再打印 API key 前缀
- **数据库迁移**：IndexedDB v8–v12（Dashboard 查询索引、闪卡字段 nextReview→nextReviewDate 统一、错题状态兼容、标签写入事务安全）
- **错题生命周期统一**：reviewGrading.js 纯函数（客观题判定/答案归一化）、FSRS 回归修复、复习日志合并、Beta-RC 边界回归测试
- **按需加载与分页**：tracked loaders（防重复/防并发）、Dashboard 轻量 summary、错题首批 50 条/试卷 30 条分页、页面级 useEnsureSliceLoaded
- **运维收尾**：轻量启动/停止脚本、启动错误兜底（boot-error.js）、清理 vite 临时文件、.gitignore 防护

### 封版基线
- 功能冻结，打 tag v1.0.0
- 测试基线：前端 677 通过 / 后端 50 通过；生产构建正常（dist ≈ 1.5 MB）

## 2026-07-29

### Phase 6–9 — 错题闭环与体验简化
- **错题**：统一收录确认、兼容生命周期状态、复测真实结果持久化、恢复/导入时保留生命周期
- **Dashboard**：复习轮次与时长对齐、resolveNextAction 按钮路由、队列上限 10/20
- **UX**：移除不持久的"标记已学会"按钮、精简 Notes 首次引导、移除重复 AdvancedSettings
- **知识库**：默认 12 节点移至 demoKnowledge.js，新用户从空白开始
- **测试**：新用户空数据/队列过滤/会话上限验收测试、错题学习闭环 E2E

## 2026-07-27

### Phase 4 — API 架构重构
- **新建** `frontend/src/services/apiClient.js` 统一 HTTP 客户端
- **新建** `frontend/src/services/aiClient.js` AI 端点封装（10 个方法）
- **修复** AiAssistant.jsx 双路径 bug（`/api/api/ai/quiz` → `/ai/quiz`）
- **修复** Feynman.jsx、AIChat.jsx、ScanModal.jsx 等 9 处直连 DeepSeek → aiClient
- **修复** WeeklyReport.jsx 密钥泄露（删除直接调用 DeepSeek）
- **修复** Settings.jsx 直连 DeepSeek 连接测试
- **修复** `examPaperSlice.js`、`wrongAnswerSlice.js` 括号语法错误
- **修复** esbuild 构建失败

### Phase 5 — 代码合并
- **新建** `utils/id.js` — 统一 generateId（消除 10 处重复）
- **新建** `utils/format.js` — 统一 formatTime/formatDate（消除 6+ 处重复）
- **新建** `utils/date.js` — 统一 getMonday/getWeekDateList（消除 3 处重复）
- **重构** `bkt.worker.js` — 从 `bktFormulas.js` 导入公式（消除 5 个函数重复）
- **清理** `learningSlice.js` — 合并重复 COLORS 数组

### 基础设施
- .gitignore 扩展、文件权限 600
- 删除 ~196 MiB 冗余文件（node_modules.windows-bak、dist、coverage）
- 删除 3 死文件 + 7 未使用依赖
- 清理旧知识图谱页面及路由

## 此前版本

- P0 筑基阶段：IndexedDB/Dexie 数据层、8→15 Slice 拆分、Vitest 测试框架、117 个测试
