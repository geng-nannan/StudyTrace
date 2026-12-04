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

> 本项目是纯 Web 应用（React + Express），数据保存在浏览器 IndexedDB 中。
> 下文的命令与端口均在 macOS 14 + Node v24.18.0 上**实测**；Windows 脚本**未在 Windows 实机验证**（见 [平台状态](#平台状态)）。

### 环境要求

- [Node.js](https://nodejs.org/) `>=24.0.0`（含 npm）。根 `package.json` 已通过 `engines` 声明该约束；本项目仅在 **Node v24.18.0 + npm 11.16.0** 上实测，Node 18/20/22 未经验证
- 一个 [DeepSeek API Key](https://platform.deepseek.com/)（仅 AI 功能需要，按量计费；不填也能启动，AI 入口会明确报错）

### 第一步：获取代码

```bash
git clone https://github.com/geng-nannan/StudyTrace.git
cd StudyTrace
```

### 第二步：安装依赖

```bash
npm run install:all
```

`install:all` 会依次安装 **根 / `frontend` / `backend` 三层**依赖。三层缺一不可：

| 层级 | 何时需要 | 缺了会怎样（实测） |
|------|----------|--------------------|
| 根 | 跑 `npm run dev` / `npm run build` / `npm run verify` | `npm run dev` 报 `sh: concurrently: command not found` |
| `frontend` | 开发模式、生产构建、前端测试 | 前端起不来，`npm run build` 失败 |
| `backend` | 所有模式（API 服务） | 后端 `Cannot find module 'express'` |
| `e2e` | **只有**跑端到端测试时需要 | `npm run verify` 最后一步失败 |

端到端测试的依赖不在 `install:all` 里（会让日常安装多下载一个浏览器内核），需要时单独执行：

```bash
npm run install:e2e   # 装 e2e 依赖并下载 Playwright Chromium
```

### 第三步：配置环境变量

```bash
# 后端
cp backend/.env.example backend/.env
# 用编辑器打开 backend/.env，填入你的 DeepSeek API Key
```

不填 Key 也能完整启动并浏览界面，只是 AI 功能不可用。

### 第四步：启动（按你的系统选一种）

> 本机访问统一用 `127.0.0.1`。开发模式下 Vite 只监听 IPv4 回环
> （`frontend/vite.config.js` 的 `server.host`），用 `localhost` 可能被解析到
> IPv6 `[::1]` 而连不上；本机系统代理对 `localhost` 的处理也各不相同
> —— 这是「页面能开、接口 Failed to fetch」的常见来源。
>
> 安装依赖时如果公司代理要求认证，npm 会报 `FETCH_ERROR` / `Proxy connection ended before receiving CONNECT response`
> （不同于断网时的 `ECONNREFUSED` / `ENOTFOUND`）。此时给 npm 配好代理并放行镜像域名，或临时 `export NO_PROXY=registry.npmjs.org` 后重试；
> 失败是原子的，不会留下半装好的 `node_modules`。

#### 🍎 macOS

在访达中**双击**任意启动脚本即可：

| 脚本 | 模式 | 端口 | 说明 |
|------|------|------|------|
| `轻量启动.command` | 轻量生产（单进程） | **3001** | **推荐**。后端同时提供 API 和构建后的前端页面；缺少或过期的构建会自动 `npm run build`；已运行且健康检查通过时不会重复启动 |
| `快速启动.command` | 开发（Vite + 后端） | 前端 **3000**，后端 **3001** | 跳过依赖安装，直接启动（需已装根/前端/后端依赖） |
| `start.command` | 开发（Vite + 后端） | 前端 **3000**，后端 **3001** | 完整启动：检查 Node → 首次自动创建 `backend/.env` → 按需 `npm install` → 启动 → 打开浏览器 |
| `轻量停止.command` / `停止服务.command` | — | — | 分别停止轻量模式 / 开发模式的服务（按 PID 文件 + 工作目录 + 命令行三重校验，不会误杀其他程序） |

> 如果双击提示"无法打开"，请在终端执行一次：`chmod +x *.command`

- 轻量生产模式启动后访问 **http://127.0.0.1:3001**
- 开发模式启动后访问 **http://127.0.0.1:3000**（前端页面），API 在 http://127.0.0.1:3001

#### 🪟 Windows（**未在 Windows 实机验证**）

以下描述来自脚本源码，未在 Windows 上执行过：

| 脚本 | 模式 | 端口 |
|------|------|------|
| `start.bat` | 开发（Vite + 后端） | 前端 3000，后端 3001 |
| `快速启动.bat` | 开发（Vite + 后端） | 前端 3000，后端 3001 |

两个 `.bat` 都启动**开发模式**（Vite 开发服务器 + 后端），**没有**对应轻量生产模式的 Windows 脚本；Windows 上要用轻量生产模式请手动执行下面的「轻量生产模式」命令。

#### 命令行等价命令（两个平台通用）

```bash
# 开发模式：Vite 热更新 + nodemon 后端
npm run dev

# 轻量生产模式：先构建，再由后端单进程托管
npm run build
npm run start:production
```

### 本机配对（所有模式都需要一次）

后端默认是**本地配对模式**：`/api/*` 除 `/health` 外都要求一个本机配对令牌。首次启动时后端会自动生成 `backend/.auth-token`（权限 0600，不入 git），并在启动日志里提示：

```text
- 配对令牌：backend/.auth-token（复制到前端 设置 → 高级 → 服务配对 完成一次配对）
```

把该文件内容粘到页面的「设置 → 高级 → 服务配对」即可，之后浏览器会记住。**未配对时页面能打开，但 AI/接口会返回 `401 AUTH_REQUIRED`** —— 这不是安装失败。

### 健康检查

```bash
curl --noproxy '*' http://127.0.0.1:3001/health
# {"status":"ok","timestamp":...}
```

### 端口一览

| 模式 | 前端 | 后端 API | 脚本 |
|------|------|----------|------|
| 开发 `npm run dev` | 3000 | 3001 | `start.command` / `快速启动.command` / `start.bat` / `快速启动.bat` |
| 轻量生产 `npm run start:production` | — | 3001（同时托管前端） | `轻量启动.command` |

端口可用环境变量覆盖：后端认 `PORT`（`backend/.env` 或 shell 变量），开发模式下 Vite 认 `--port`（`frontend/vite.config.js` 默认 3000，代理目标默认 `http://127.0.0.1:3001`，可用 `VITE_API_PROXY_TARGET` 覆盖）。

### 平台状态

| 平台 | 状态 |
|------|------|
| macOS | 已在 macOS 14 + Node v24.18.0 实测：干净目录按本文安装 → `npm run dev`（3000/3001）→ `npm run build` + 轻量生产（3001） |
| Windows | **未在 Windows 实机验证**。`.bat` 脚本仅经源码审阅，端口与脚本内容一致，但未实际运行 |

### 构建产物

`npm run build` 输出到 `frontend/dist`（已 gitignore）。后端只有在该目录存在时才托管静态页面；`NODE_ENV=production` 且目录缺失时启动日志会给出「请先执行 npm run build」的警告。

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
- [无障碍说明](docs/A11Y.md)

## 参与贡献

- [贡献指南](CONTRIBUTING.md) — 提交前必读：11 道门禁、覆盖率与提交信息纪律、缺口台账
- [安全策略](SECURITY.md) — 报告安全问题的私下渠道、威胁模型、已知未关闭问题
- [行为准则](CODE_OF_CONDUCT.md)

## 许可证

[MIT](LICENSE)
