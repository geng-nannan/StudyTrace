# 变更日志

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
