# 变更日志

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
