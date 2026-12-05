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
| `wrongAnswerSlice` | 错题管理/扫描/FSRS-5 闭环（按写冲突拆成 `store/slices/wrong-answer/{review,shared,stats}.js` 三个模块，对外仍是同一个 slice） |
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
│   ├── index.js         → Express 入口（CSP、CORS、限流、鉴权挂载、生产模式静态托管）
│   ├── middleware/
│   │   └── auth.js      → 统一认证（本地配对令牌 / 云 Supabase JWT）+ host 管理员闸门
│   ├── lib/
│   │   └── deepseek.js  → 上游传输层，含 KeyPool 密钥轮换与排队
│   ├── prompts/
│   │   ├── scan.js      → 扫描系统指令（外置，152 行）
│   │   └── paired.js    → 原卷+答题卡双来源指令
│   ├── routes/
│   │   ├── ai.js        → AI 路由门面（33 行，仅 use() 挂载下列子路由）
│   │   ├── ai/
│   │   │   ├── scan.js     → 错题识别（/ai/wrong-answer、/wrong-answer-paired）
│   │   │   ├── grading.js  → 核验与重评（/ai/verify-answer、/ai/regrade）
│   │   │   ├── exam.js     → 试卷生成与批改（/ai/generate-exam、/ai/grade-exam）
│   │   │   ├── generate.js → 图谱/闪卡/思维导图/周报等生成类端点
│   │   │   ├── meta.js     → 健康检查与上游探测（/ai/health）
│   │   │   └── shared.js   → 子路由共用校验与工具（无路由）
│   │   ├── adaptive.js  → 自适应引擎（/api/adaptive-difficulty/adjust 等）
│   │   ├── local-notes.js → Obsidian vault Markdown 笔记读写（/api/local-notes）
│   │   ├── config.js    → 配置接口（/api/config，Obsidian vault 路径等）
│   │   └── health.js    → 健康检查 + 诊断信息收集
│   └── utils/           → 纯工具（aiLimits、corsPolicy、safeNotePath、grading、scanValidation 等）
├── test/                → 后端测试（387 条，见下方「测试」）
└── .env.example         → 环境变量模板
```

> **KeyPool 位置**：早期文档写的是 `src/services/`（不存在），后来又写成
> 「位于 `routes/ai.js` 内」。2026-11-06 后端 AI 路由拆分后，KeyPool 实现在
> `**backend/src/lib/deepseek.js**`；`routes/ai.js` 已收成 33 行门面，不再含任何实现。


## 安全

- CSP 安全头通过 helmet 设置（default-src 'self'、无 unsafe-inline script-src）
- CORS 白名单校验
- AI 接口按权重分级限流
- 生产启动通过轻量脚本，不启动 Vite 开发服务器

### 认证与授权（ST-P0-06 之后）

两种运行模式，由环境变量决定：

| 模式 | 判定 | 凭证 |
|------|------|------|
| 本地配对（默认） | 未配置 `SUPABASE_URL`+`SUPABASE_ANON_KEY` | `backend/.auth-token`（0600，不入 git） |
| 云模式 | 配置了上述两项 | Supabase JWT，经 `/auth/v1/user` 校验 |

**认证只回答「你是谁」，不等于「你能碰 host 资源」**：

- `requireAuth` 通过后把身份写进 `req.session`：`{kind:'local'}` / `{kind:'cloud', userId}` / `{kind:'admin'}`
- host 私域资源（`/api/config`、`/api/local-notes`、`/api/admin/diagnostics`）另过
  `requireHostAdmin`：本地配对恒通过（单机语义不变）；云端默认 403，
  只有 `STUDYTRACE_CLOUD_ADMIN_IDS` allowlist 或独立 `STUDYTRACE_HOST_ADMIN_TOKEN` 放行
- `userId` 只取上游 `/auth/v1/user` 响应体，不解析未验签的 JWT 声明
- Supabase 校验带 `AbortSignal` 超时（默认 5s），上游故障有界失败
- 认证入口有独立限流，位于业务限流之前（未认证流量不再免疫限流）

## 版本号单一真值（ST-P1-02）

**当前版本：1.1.0**（上一公开版本 v1.0.0 / tag `7cf7a1e`）。
1.1.0 于 2026-12-05 由项目所有者授权打 tag 并发布 release；
发布前该提交已通过 CI 全部 11 道门禁。打 tag 与发布由项目所有者授权执行。

| 位置 | 来源 | 当前值 |
|------|------|--------|
| `frontend/package.json` `version` | **唯一真值** | `1.1.0` |
| `backend/package.json` `version` | 必须与前端一致（同一发布单元），由测试守住 | `1.1.0` |
| `frontend/package-lock.json`、`backend/package-lock.json` `version` / `packages[""]` | 随 manifest 同步，避免 `npm ci` 元数据与 package.json 打架 | `1.1.0` |
| 前端界面（侧边栏 `Layout.jsx` / 设置→关于 `Settings.jsx`） | `src/config/version.js` 导出 `APP_VERSION`，构建期由 vite `define` 注入 `__APP_VERSION__` | 读真值 |
| 构建产物 `frontend/dist` | 同上，构建期即固化进 bundle | `1.1.0` |
| 后端 `/api/admin/diagnostics` | 直接读 `backend/package.json` | `1.1.0` |

### 备份文件里两个版本字段的区别

备份 JSON 顶层**同时**有两个版本字段，语义完全不同，不要混用：

| 字段 | 含义 | 谁写 | 谁读 | 变化时机 |
|------|------|------|------|----------|
| `version` | **备份 schema 版本**：决定导入方如何解析这份 JSON 的结构（`tables` 布局、字段映射） | `appSlice.exportAllData` 里的字面量 | 导入方的结构校验 | 只有**备份结构本身变化**时递增；升级应用版本不改它。当前为 `'2.0'` |
| `appVersion` | **导出时的应用版本**：纯元数据，用于排障与对账（例如「这份备份是 1.1.0 导出的」） | `APP_VERSION`（`src/config/version.js`，即 package.json 真值） | 仅供人看与展示 | 每次发版自动跟着变 |

两条对应的硬约束：

- `version` **不得**被写成 `APP_VERSION`——应用版本升级不能让导入方以为结构变了。
- `appVersion` **不参与**结构校验，也**不因版本不同拒绝导入**；缺该字段的旧备份照常导入
  （`importAllData` 只会把它当来源元数据回传，缺省为 `undefined`）。

这两条由 `frontend/src/__tests__/regression/releaseConsistency.test.js`（字段并存、
version 仍是字面量）与 `frontend/src/__tests__/integration/backupAppVersion.test.js`
（导出含字段、旧备份可导入、版本不同不拒绝、列表往返等价）共同守住。

修复前的实际状况是三个前端位置各写一个号：侧边栏 `v2.0.0`、关于页 `1.1.0`、
诊断输出 `2.0.0`，而 package.json 是 `1.0.0`。现在源码里不再允许出现版本号字面量。

三道守卫：

| 守卫 | 拦住什么 |
|------|----------|
| `frontend/src/__tests__/regression/versionSingleSource.test.js` | 前端源码硬编码版本、界面绕过 `config/version.js` |
| `backend/test/versionSingleSource.test.js` | 前后端 manifest 版本漂移、诊断接口写死兜底值 |
| `frontend/src/__tests__/regression/version110.test.js` + `versionRender110.test.jsx` | manifest/lockfile 未同步到 1.1.0、CHANGELOG/ARCHITECTURE 口径不一致、宣称已发布，以及「设置→关于」真实渲染出来的版本值 |

## 测试

| 层 | 数量 | 命令 |
|----|------|------|
| 后端 | **438** 条（`node --test`） | `npm --prefix backend test` |
| 前端 | **1298** 用例 / 135 个文件（Vitest + jsdom） | `npx --prefix frontend vitest run --root frontend` |
| E2E | 由 `npm run verify` 统一执行（Playwright，经 `verifyAll.mjs`） | `npm --prefix . run verify` |

> 以上数字为 2026-12-04 实测（后端 438/438 全绿；前端 1298/1298 全绿，含本轮新增的
> `bktMasteryProjection.test.js` 8 条——掌握度投影到 `graphNodes.mastery`；
> `reorderPersist.test.js` 7 条——自定义排序落库与刷新恢复；
> `a11y/iconButtonNames.test.js` 3 条——关闭类图标按钮可访问名守卫；
> **axe 覆盖 6 → 17 页（全量）**：新增 Flashcards / Reflections / Analytics / Feynman /
> Planner / ExamPapers / ExamTake / ExamResult / AdaptivePath / WrongAnswerDetail / ClickEffectsDemo）。
> 此前 2026-11-28 的记录是前端 1299/1299、124 个文件。文件数由同文件守卫按磁盘实际数量核对，数字过期会直接红；
> 用例数由 `vitest run` 汇总输出决定，改动测试后需要同步本行。
> E2E 条数不在此处硬编码——它随用例增删漂移，以 `npm run verify` 的实际输出为准。
> 文档里的历史数字（后端 50、前端 677 等）是 v1.0.0 封版语境，已不代表当前规模。
> 数字随提交变动，引用前请以实际运行结果为准。

## 技术栈

前端：React 18 + Vite 5 + Zustand + Dexie + Tailwind CSS + D3/xyflow
后端：Express + DeepSeek API
测试：Vitest + Testing Library + fake-indexeddb