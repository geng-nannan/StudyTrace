# 架构文档

## 前端架构

```
pages/          → 页面组件（Dashboard、Notes、Review、WrongAnswers…）
components/     → 可复用组件（ReviewQueue、NoteCompletionGuide…）
store/slices/   → 14 个 Zustand Slice（按功能域拆分）
services/       → API 客户端（apiClient.js + aiClient.js）
utils/          → 纯工具函数（id.js, format.js, date.js, fsrs.js…）
db/             → IndexedDB 定义 + 数据迁移
domain/         → 纯函数业务逻辑（wrongAnswerStatus.js, reviewGrading.js）
config/         → 环境变量配置
```

### 状态管理

14 个 Zustand Slice 通过 `useStore.js` 组合：

| Slice | 职责 |
|-------|------|
| `notesSlice` | 笔记/文件夹管理 |
| `flashcardSlice` | 闪卡/FSRS-5 排期复习 |
| `knowledgeSlice` | 知识图谱节点/边/历史 |
| `learningSlice` | 费曼/反思/标签/考试/闭环 |
| `analyticsSlice` | 热力图/连续天数/学习统计 |
| `examPaperSlice` | 试卷生成/批改/回写 |
| `plannerSlice` | 学习计划/周视图 |
| `wrongAnswerSlice` | 错题管理/扫描/FSRS-5 闭环 |
| `bktSlice` | BKT 掌握度追踪 |
| `pathSlice` | 自适应学习路径/ZPD 推荐 |
| `appSlice` | 主题/按需加载/导入导出/缓存清理 |
| `aiSlice` | AI 配置 |
| `authSlice` | 认证 |
| `gamificationSlice` | 成就系统 |

### 按需加载与分页

- 页面切换时仅加载该页所需的 slice 数据（通过 `useEnsureSliceLoaded` 触发）
- Dashboard 使用独立的 `dashboardSummary` 轻量状态，仅查询 count + limit 条目
- 大型表（wrongAnswers、examPapers）首次加载分页限量：
  - 错题：首批 50 条，支持 loadMore/reload
  - 试卷：首批 30 条
  - reviewLogs：最近 500 条
  - bktHistory：最近 500 条
- 搜索、筛选、排序优先在 IndexedDB 通过 Dexie 查询执行
- 用户主动导出时通过 `prepareDataExport` 全量加载

### 数据持久化

```
IndexedDB (Dexie) → 业务数据唯一正式存储
localStorage      → 仅存配置/UI 偏好（<1MB），不再双写业务数组
Zustand 内存       → 运行时状态，从 IndexedDB 异步填充
```

业务数据不再通过 `loadDataSync` 在 store 创建时同步加载。
旧 localStorage 副本保留不动，仅停止继续写入。

### 图片 Blob 隔离

- Zustand 仅存图片元数据（id/fileName/mimeType/size/subject/status/createdAt）
- 完整 Blob 仅保存在 IndexedDB `pendingImages` 表
- AI 处理时按 ID 单张读取、转换 base64、释放引用
- Object URL 在组件卸载时全部 revoke

### 错题复习统一入口

- `/review` 为唯一到期复习执行入口
- WrongAnswers 页面仅保留浏览/搜索/筛选/录入/订正/状态统计
- 复习按 `/review?type=wrongAnswer` 跳转至统一复习流程
- 所有错题复习日志统一写入 `wrongAnswerReviewLog`，掌握规则一致

### 作答与判定

- 纯函数模块 `reviewGrading.js`：isObjectiveQuestion / normalizeAnswer / gradeObjectiveAnswer
- 客观题：先作答、后揭示、系统自动判定 isCorrect
- 主观题：先作答、自评标记 selfAssessed
- 掌握需 3 次不同 session 的真实正确记录，同一天不累计

### API 层

- `apiClient.js` — 通用 HTTP 客户端（自动拼接 base URL、错误封装）
- `aiClient.js` — AI 端点封装（10 个方法：quiz、generateExam、feynmanReview 等）
- 所有 AI 调用经后端代理，不直接调用 DeepSeek API

## 后端架构

```
backend/
├── src/
│   ├── index.js         → Express 入口（含 CSP、CORS、限流、生产模式静态托管）
│   ├── routes/
│   │   ├── ai.js        → AI 代理路由（/api/ai/*，内含 KeyPool 密钥轮换实现）
│   │   ├── adaptive.js  → 自适应引擎（/api/adaptive-difficulty/adjust 等；多数端点暂无前端调用）
│   │   ├── local-notes.js → Obsidian vault Markdown 笔记读写（/api/local-notes）
│   │   ├── config.js    → 配置接口（/api/config，Obsidian vault 路径等）
│   │   └── health.js    → 健康检查
│   └── utils/           → 工具（safeNotePath.js、corsPolicy.js 等）
├── test/                → 后端测试（50 条，含 CORS 策略）
├── .env.example         → 环境变量模板
```

> 说明：早期文档中的 `src/services/`（KeyPool）与 `src/config/` 目录实际不存在，
> KeyPool 实现位于 `routes/ai.js` 内。

## 安全

- CSP 安全头通过 helmet 设置（default-src 'self'、无 unsafe-inline script-src）
- CORS 白名单校验
- AI 接口按权重分级限流
- 生产启动通过轻量脚本，不启动 Vite 开发服务器

## 技术栈

前端：React 18 + Vite 5 + Zustand + Dexie + Tailwind CSS + D3/xyflow
后端：Express + DeepSeek API
测试：Vitest + Testing Library + fake-indexeddb
