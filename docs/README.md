# StudyTrace P0 筑基阶段 — 技术文档

> ⚠️ **历史文档（P0 阶段，约 2026-06）**：本文记录的是早期"筑基阶段"的改动快照，
> **不反映项目现状**。当前实际架构：14 个 Zustand slice、IndexedDB v12（40+ 表）、
> 前端测试 680+ 条。现状说明以主 `README.md`、`docs/ARCHITECTURE.md` 与 `CHANGELOG.md` 为准。

## 项目概述

StudyTrace（智学笔记）是一个综合性学习管理应用，涵盖笔记、闪卡、知识图谱、费曼学习法、反思日志、学习闭环、番茄钟等模块。

## P0 筑基阶段改动

### 1. 项目基础设施 (T01)

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `frontend/.env` | 新增 | 基础环境变量（VITE_API_BASE_URL, VITE_APP_TITLE） |
| `frontend/.env.development` | 新增 | 开发模式环境变量 |
| `frontend/.env.production` | 新增 | 生产模式环境变量 |
| `frontend/.env.example` | 新增 | 环境变量文档模板 |
| `frontend/vite.config.js` | 修改 | proxy 目标从硬编码改为读取环境变量 |
| `frontend/vitest.config.ts` | 新增 | Vitest 测试框架配置（jsdom + globals + coverage） |
| `frontend/src/__tests__/setup.js` | 新增 | 测试 setup（jest-dom + fake-indexeddb） |
| `frontend/src/config/env.js` | 新增 | 统一环境变量访问入口（env.apiBase, env.appTitle, env.isDev） |
| `frontend/package.json` | 修改 | 添加 dexie, vitest, testing-library 等依赖 |
| `backend/.env.example` | 替换 | API key 占位符（不含真实密钥） |
| `backend/.env` | 删除 | 原含 3 个真实 API key 的文件已删除 |
| `快速启动.bat` | 修改 | 移除硬编码环境变量注入，添加 .env 文件检查 |

### 2. 数据层重写 (T02) — IndexedDB/Dexie

| 文件 | 改动类型 | 说明 |
|------|----------|------|
| `frontend/src/db/db.js` | 新增 | StudyTraceDB (Dexie) 定义，18 个表 |
| `frontend/src/db/migration.js` | 新增 | localStorage → IndexedDB 全量迁移服务 |
| `frontend/src/db/capacityMonitor.js` | 新增 | 存储容量监控（IndexedDB quota + 各表大小分解） |
| `frontend/src/utils/storage.js` | 重写 | 双持久化层：localStorage (配置<1MB) + IndexedDB (业务数据) |

**Dexie 18 表定义：**
- `notes`, `flashcards`, `folders`, `graphNodes`, `graphLinks`, `reviewLogs`
- `feynmanSessions`, `reflections`, `exams`, `achievements`, `cycleLogs`
- `contentLinks`, `tags`, `studyDays`, `goals`, `graphSnapshots`, `graphTabs`
- `nodeComments`, `masteryMilestones`

**迁移策略：**
- 自动检测迁移标记 `studytrace_migrated_to_idb`
- 未迁移时自动执行 localStorage → IndexedDB 全量迁移
- 特殊转换：studyHeatmap→studyDays, nodeComments flattening, locked/hidden/starred 合入
- 迁移成功后设置标记，localStorage 数据保留作为 fallback

### 3. Store Split (T03) — 8 Slice 组合

原 2203 行 `useStore.js` 拆分为 8 个独立 slice：

| Slice | 文件 | 行数 | 主要职责 |
|-------|------|------|----------|
| NotesSlice | `slices/notesSlice.js` | ~126 | notes, folders, searchQuery, sortBy |
| FlashcardSlice | `slices/flashcardSlice.js` | ~340 | flashcards, reviewLog, SM-2, exam-driven review |
| KnowledgeSlice | `slices/knowledgeSlice.js` | ~309 | graphNodes, graphLinks, undo/redo, snapshots, tabs |
| AiSlice | `slices/aiSlice.js` | ~37 | aiConfig (localStorage only) |
| AnalyticsSlice | `slices/analyticsSlice.js` | ~205 | heatmap, streak, pomodoro, studyTime |
| LearningSlice | `slices/learningSlice.js` | ~554 | reflections, feynman, cycles, contentLinks, tags, exams, mastery |
| GamificationSlice | `slices/gamificationSlice.js` | ~108 | achievements, checkAchievements (跨 slice 调用) |
| AppSlice | `slices/appSlice.js` | ~277 | theme, fontSize, loadAllDataFromDB, import/export, clearAllCache |

**组合入口 `useStore.js`（约 24 行）：**
```javascript
import { create } from 'zustand'
// ... 8 slice imports
const useStore = create((...a) => ({
  ...createNotesSlice(...a),
  ...createFlashcardSlice(...a),
  ...createKnowledgeSlice(...a),
  ...createAiSlice(...a),
  ...createAnalyticsSlice(...a),
  ...createLearningSlice(...a),
  ...createGamificationSlice(...a),
  ...createAppSlice(...a),
}))
export default useStore
export { useStore }
```

**跨 slice 调用机制：** Zustand slice pattern 自然支持 `get().xxxAction()` 跨 slice 调用，无需额外中间件。

### 4. 测试实现 (T04)

> 下表是 2026-09 切片层的历史快照，**不是当前总数**。当前状态的唯一入口是根目录 `npm run verify`。

| 测试文件 | 覆盖范围（历史快照） |
|----------|----------|
| `notesSlice.test.js` | addNote, updateNote, deleteNote, reorder, folders, search, sort, IndexedDB updatedAt |
| `flashcardSlice.test.js` | addFlashcard, processReview, SM-2, starred, undoDelete, 闪卡草稿字节预算与降级标识 |
| `knowledgeSlice.test.js` | graph CRUD, undo/redo, snapshots, tabs, lock/hidden, UI params |
| `aiSlice.test.js` | aiConfig CRUD, loadAiConfigFromDB |
| `analyticsSlice.test.js` | heatmap, streak, goals, pomodoro, studyTime |
| `learningSlice.test.js` | reflections, feynman, cycles, contentLinks, tags, exams, search |
| `gamificationSlice.test.js` | checkAchievements, export/import count, getAllAchievements |
| `appSlice.test.js` | theme, loadAllDataFromDB, import/export, clearAllCache |
| `crossSlice.test.js` | 跨 slice 调用（checkAchievements, ensureTagsExist, clearAllCache） |
| `migration.test.js` | 迁移标记, 数据迁移, 格式转换, 合入操作 |

### 5. 当前测试面与验证方式

**维护入口（唯一）：**

```bash
npm run verify    # 根目录：前端 vitest run → 前端 vite build → 后端 node --test → 后端 node --check
```

CI 使用同一组命令：`.github/workflows/verify.yml`（push 到 main 与 PR 时触发）。

**最近一次验证（2026-09-26，本机 Node v24.18.0）：**

| 阶段 | 命令 | 结果 |
|------|------|------|
| 前端测试 | `cd frontend && npx vitest run` | 57 个文件 / 751 个用例通过 |
| 前端构建 | `cd frontend && npm run build` | 成功（2.69s） |
| 后端测试 | `cd backend && npm test` | 167 个用例通过，0 失败 |
| 后端语法检查 | `find src -name '*.js' -exec node --check {} +` | 通过 |
| 汇总 | `npm run verify` | exit=0 |

**测试层级：** 前端含 slices / services / components / pages / integration / migration / regression 七类；后端含认证、AI 限流与图片、模型统一、健康探测、路径安全、批改等。

**明确未覆盖（不等于通过）：**

- 无真实浏览器端到端（E2E）用例：图片上传→复核→入库、笔记自动保存失败、Supabase 登录、生产静态托管均未自动化验证
- Obsidian 本地笔记模式：已有 12 个 **jsdom 页面组件测试**（`pages/NotesLocalMode.test.jsx`：进入/退出、保存成功时间一致、PUT 与 POST 失败后重试、删除失败不移除、生成复习卡用 vault 笔记内容、知识点写回 vault）。**这不是浏览器 E2E**：真实浏览器 + 真实后端 HTTP + 实际 vault 文件系统的「本地笔记切换」链路仍未验证
- 上游 `servedModel` 未在真实部署环境实测（需凭据）；本机仅以 axios stub 验证探测与漂移判定逻辑

### 6. 清理 (T05，历史记录)

- 删除 3 个 D3KnowledgeGraph 备份文件
- grep 扫描：前端无硬编码 localhost:3001 和 API key
- 构建验证：`npx vite build --mode production` ✓ 编译成功

## 环境变量规范

| 变量 | 用途 | 默认值 | 位置 |
|------|------|--------|------|
| `VITE_API_BASE_URL` | API 基础路径 | `/api` | `frontend/.env` |
| `VITE_API_PROXY_TARGET` | Vite proxy 目标 | `http://localhost:3001` | `frontend/.env` |
| `VITE_APP_TITLE` | 应用标题 | `智学笔记` | `frontend/.env` |
| `DEEPSEEK_API_KEY_*` | AI API 密钥 | （需用户配置） | `backend/.env` |

**规则：** 前端代码统一通过 `import { env } from '../config/env.js'` 读取环境变量，禁止直接使用 `import.meta.env` 或硬编码。

## 数据持久化架构

```
localStorage (<1MB)          IndexedDB (无限容量)
┌────────────────────┐     ┌────────────────────────┐
│ theme              │     │ notes (id, folderId)    │
│ fontSize           │     │ flashcards (id, noteId) │
│ aiConfig           │     │ graphNodes (id, label)  │
│ userProfile        │     │ graphLinks (id, src/tgt)│
│ connectionStyle    │     │ ... 14 more tables      │
│ UI preferences     │     │                        │
│ migration flags    │     │                        │
└────────────────────┘     └────────────────────────┘
```

**双持久化策略：**
- `saveDataSync()` → 写 localStorage（同步，保证 store 立即更新）
- `db.table.put()` → 写 IndexedDB（异步，`.catch()` 不阻塞）
- `loadDataSync()` → store 初始化用（读 localStorage）
- `loadAllDataFromDB()` → mount 后异步加载 IndexedDB 数据
