# StudyTrace 智学笔记

AI 驱动的自适应学习管理系统，集成笔记、闪卡、知识图谱、费曼学习法、番茄钟、心流专注等模块。

## 快速开始

```bash
git clone <repo>
cd StudyTrace
npm run install:all     # 安装前后端依赖
cp backend/.env.example backend/.env   # 配置 API Key
npm run dev             # 启动开发环境（前端 :3000 + 后端 :3001）
```

## 项目结构

| 目录 | 说明 |
|------|------|
| `frontend/` | React + Vite 前端（Zustand 状态管理、Dexie/IndexedDB 持久化） |
| `backend/` | Express 后端（DeepSeek API 代理、KeyPool 密钥轮换） |
| `frontend/src/store/slices/` | 15 个 Zustand Slice（可组合状态切片） |
| `frontend/src/services/` | 统一 API 客户端（`apiClient` + `aiClient`） |
| `frontend/src/utils/` | 公共工具函数（`id.js`, `format.js`, `date.js`, `bktFormulas.js` 等） |
| `frontend/src/db/` | IndexedDB（Dexie）定义、迁移、容量监控 |

## 关键命令

- `npm run dev` — 启动开发服务器
- `npm run build` — 构建前端
- `npm run install:all` — 安装所有依赖

详见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
