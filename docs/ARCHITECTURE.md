# 架构文档

## 前端架构

```
pages/          → 页面组件（ExamTake、Focus、Feynman…）
components/     → 可复用组件（ExamCard、QuestionRenderer…）
store/slices/   → 15 个 Zustand Slice（按功能域拆分）
services/       → API 客户端（apiClient.js + aiClient.js）
utils/          → 纯工具函数（id.js, format.js, date.js, bktFormulas.js…）
db/             → IndexedDB 定义 + 数据迁移
config/         → 环境变量配置
```

### 状态管理

15 个 Zustand Slice 通过 `useStore.js` 组合：

| Slice | 职责 |
|-------|------|
| `notesSlice` | 笔记/文件夹管理 |
| `flashcardSlice` | 闪卡/FSRS-5 排期复习 |
| `knowledgeSlice` | 知识图谱节点/边/历史 |
| `learningSlice` | 费曼/反思/标签/考试 |
| `analyticsSlice` | 热力图/连续天数/学习统计 |
| `examPaperSlice` | 试卷生成/批改/回写 |
| `plannerSlice` | 学习计划/周视图 |
| `wrongAnswerSlice` | 错题管理/扫描/FSRS-5 闭环 |
| `flowSlice` | 心流引擎/能量档案 |
| `bktSlice` | BKT 掌握度追踪/Worker 通信 |
| `pathSlice` | 自适应学习路径/ZPD 推荐 |
| `appSlice` | 主题/导入导出/缓存清理 |
| `aiSlice` | AI 配置 |
| `authSlice` | 认证 |
| `gamificationSlice` | 成就系统 |

### API 层

- `apiClient.js` — 通用 HTTP 客户端（自动拼接 base URL、错误封装）
- `aiClient.js` — AI 端点封装（10 个方法：quiz、generateExam、feynmanReview 等）
- 所有 AI 调用经后端代理，不直接调用 DeepSeek API

## 后端架构

```
backend/
├── src/
│   ├── index.js         → Express 入口
│   ├── routes/          → 路由定义（/api/ai/*）
│   ├── services/        → AI 服务（KeyPool 密钥轮换）
│   └── config/          → 配置（ai.js: 默认模型 deepseek-v4-flash）
├── .env.example         → 环境变量模板
```

## 数据持久化

| 层 | 用途 | 容量 |
|---|------|------|
| Zustand 内存 | 运行时状态 | - |
| localStorage | 配置/UI 偏好 | <1MB |
| IndexedDB (Dexie) | 业务数据（笔记、闪卡、图谱） | ~不限 |

## 技术栈

前端：React 18 + Vite 5 + Zustand + Dexie + Tailwind CSS + D3/xyflow
后端：Express + DeepSeek API
测试：Vitest + Testing Library + fake-indexeddb
