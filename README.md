# StudyTrace

> 把笔记和错题整理到知识点，自动安排每天该复习的内容。

StudyTrace 是面向初高中学生的知识整理与错题复习工具。
它帮助学生收集笔记和错题、建立章节与知识点关联，并根据遗忘和掌握情况生成每日复习任务。

## 核心流程

1. 录入笔记或错题
2. 关联章节和知识点
3. 完成今日复习
4. 重新作答和订正
5. 达到掌握标准

## 快速开始（生产模式）

```bash
git clone <repo>
cd StudyTrace
npm run install:all
cp backend/.env.example backend/.env
# 编辑 .env 填入 DeepSeek API Key

# 轻量模式（推荐）：单 Node 进程，同时提供 API 和前端
bash "轻量启动.command"
```

> 开发者模式（热更新、详细日志）：
> ```bash
> npm run dev
> ```

## 项目结构

| 目录 | 说明 |
|------|------|
| `frontend/` | React + Vite 前端 |
| `backend/` | Express 后端（DeepSeek API 代理） |
| `frontend/src/store/slices/` | Zustand 状态切片 |
| `frontend/src/services/` | API 客户端 |
| `frontend/src/db/` | IndexedDB（Dexie）定义与迁移 |

详见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
