# StudyTrace · 智学笔记

> 把笔记和错题整理到知识点，自动安排每天该复习的内容。

StudyTrace 是面向初高中学生的**知识整理与错题复习工具**。它帮助学生收集笔记和错题、建立章节与知识点关联，并根据遗忘曲线和掌握情况生成每日复习任务，让学习有迹可循、复习有的放矢。

## 核心流程

1. 录入笔记或错题
2. 关联章节和知识点
3. 完成今日复习
4. 重新作答和订正
5. 达到掌握标准

## 功能特性

- 📝 **笔记管理** — 按章节组织笔记，支持本地 Markdown（Obsidian）模式
- 🔁 **智能复习** — 基于遗忘曲线的每日复习安排，支持闪卡与错题闭环
- 🧠 **知识图谱** — 可视化知识点关联，定位薄弱环节
- ✍️ **错题本** — 错题录入、重做、订正全流程管理
- 📚 **学习闭环** — 费曼学习法、反思日志、学习计划与考试管理
- 📊 **学习统计** — 热力图、连续天数、知识点掌握度追踪
- 🤖 **AI 辅助** — 接入 DeepSeek API，生成试卷、讲解知识点、智能分析
- ☁️ **云账户（可选）** — 登录后**仅**同步用户画像、学习统计（连续天数/热力图/学习时长）、每日目标、成就、能量档案与习惯强度（自建 Supabase 的 `profiles` 表）；笔记正文、闪卡、错题、复习记录不上云，仅保存在本地浏览器，请定期导出备份

## 快速开始

> 本项目是纯 Web 应用（React + Express），**Mac 和 Windows 均可运行**，数据保存在浏览器 IndexedDB 中。

### 环境要求

- [Node.js](https://nodejs.org/) 24（含 npm）——本项目仅在 Node v24.18.0 上实际验证过，Node 18/20/22 未经验证
- 一个 [DeepSeek API Key](https://platform.deepseek.com/)（AI 功能需要，按量计费）

### 第一步：获取代码

```bash
git clone https://github.com/geng-nannan/StudyTrace.git
cd StudyTrace
```

### 第二步：安装依赖

```bash
npm run install:all
```

### 第三步：配置环境变量

```bash
# 后端
cp backend/.env.example backend/.env
# 用编辑器打开 backend/.env，填入你的 DeepSeek API Key
```

### 第四步：启动（二选一，按你的系统）

#### 🍎 macOS

在访达中**双击**任意启动脚本即可：

| 脚本 | 说明 |
|------|------|
| `轻量启动.command` | **推荐**：轻量生产模式，单进程同时提供 API 和前端 |
| `快速启动.command` | 跳过依赖安装，直接启动（需已安装依赖） |
| `start.command` | 完整启动：检查 Node → 安装依赖 → 启动 → 打开浏览器 |
| `轻量停止.command` / `停止服务.command` | 停止服务 |

> 如果双击提示"无法打开"，请在终端执行一次：`chmod +x *.command`

启动后浏览器访问 http://localhost:3001 。

#### 🪟 Windows

双击 `start.bat`（完整启动）或 `快速启动.bat`（跳过依赖安装）。

启动后浏览器访问 http://localhost:3001 。

### 开发者模式（热更新 + 详细日志）

```bash
npm run dev
```

前端 http://localhost:3000 ，后端 API http://localhost:3001 。

## 项目结构

| 目录 | 说明 |
|------|------|
| `frontend/` | React + Vite 前端 |
| `backend/` | Express 后端（DeepSeek API 代理 + 生产模式静态托管） |
| `frontend/src/store/slices/` | Zustand 状态切片（14 个，按功能域拆分） |
| `frontend/src/services/` | API 客户端 |
| `frontend/src/db/` | IndexedDB（Dexie）定义与迁移 |
| `docs/` | 架构与开发文档 |

## 技术栈

- **前端**：React 18 + Vite + Tailwind CSS + Zustand + Dexie.js（IndexedDB）
- **后端**：Express + Node.js
- **AI**：DeepSeek API（知识图谱、智能讲解、试卷生成）

## 数据与 AI

- 笔记、错题与复习记录默认保存在本机（浏览器 IndexedDB）。云模式**仅**额外同步用户画像（称呼/年级/科目/格言）、学习统计（连续天数、最长连续、里程碑、学习时长、热力图）、每日目标、成就、能量档案与习惯强度到你自建 Supabase 的 `profiles` 表；笔记正文、闪卡、错题、复习记录不会上传。
- 使用 AI 时，错题图片与笔记正文会经本机后端发送给 DeepSeek（API Key 只存在后端）；「答题卡 + 原卷」模式下你放进「原卷」和「答题卡」两个槽位的照片都会发送；不触发 AI 功能就不会发送。详见 [产品说明](docs/PRODUCT.md#数据与-ai)。
- 按需生成的学习洞察只发送最近 7 天汇总指标；学习计划发送知识点名称、科目和考试日期；反思建议会发送当前反思正文；复习回顾只发送条目类型和知识点名称，不发送题目正文或答案。
- AI 失败会明确报错；闪卡生成失败会退回本地草稿并标注来源，不会伪装成 AI 结果。
- 所有 AI 入口统一使用 `deepseek-flash`；`GET /api/ai/health?probe=1` 可核对上游实际服务模型是否漂移。

## 文档

- [架构文档](docs/ARCHITECTURE.md)
- [产品说明](docs/PRODUCT.md)

## 许可证

[MIT](LICENSE)
