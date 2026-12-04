# 安全策略

## 报告安全问题

**不要开公开 Issue。** 请用以下任一方式私下报告：

- GitHub Private Vulnerability Reporting（仓库 Security 标签页 → Report a vulnerability）
- 直接联系项目所有者 [@geng-nannan](https://github.com/geng-nannan)

报告时请包含：受影响版本 / 提交、复现步骤、影响范围。**不要在报告里贴真实的 API Key 或配对令牌。**

期望响应：7 天内确认收到，30 天内给出修复或缓解方案。

## 支持的版本

| 版本 | 状态 |
|------|------|
| v1.0.0（最新公开 tag） | ✅ 接受安全报告 |
| main 分支（本地未发布） | ✅ 接受安全报告 |
| 更早的 tag | ❌ 不再修复 |

注意：截至 2026-12-04，公开的最新 tag 仍是 v1.0.0；`main` 分支上的 1.1.0 尚未打 tag、未推送。`CHANGELOG.md` 明确区分了「已发布」与「本地未发布」。

## 本项目的威胁模型

理解这个模型能帮你判断一个报告算不算漏洞。

**默认部署形态是「单机、单用户、只听回环」：**

- 后端默认绑定 `127.0.0.1`（`backend/src/index.js:34`），局域网/公网暴露必须显式设置 `STUDYTRACE_HOST`
- 认证是本机配对令牌：后端首次启动用 `crypto.randomBytes(32)` 生成，写入 `backend/.auth-token`，文件权限 `0600`，已被 `.gitignore` 排除
- `/api/ai`、`/api/local-notes`、`/api/config` 全部需要认证；鉴权中间件刻意前置于 body parser
- 笔记正文、闪卡、错题、复习记录**只存浏览器 IndexedDB，不上云**
- DeepSeek API Key 只存在后端 `backend/.env`（0600，被 gitignore），前端从不接触
- 零遥测、零第三方统计脚本

**在这个模型下，以下情况不算漏洞：**

- 能在本机读到 `backend/.auth-token` 或 `.env` 的人本来就拥有全部权限（等价于 root）
- 用户自己把 `STUDYTRACE_HOST` 设成 `0.0.0.0` 后暴露在不可信网络上（文档已警告）
- 浏览器扩展、本机恶意软件能读 IndexedDB

**算漏洞的：**

- 未认证请求能触达受保护端点，或未认证就产生上游 AI 调用
- 能从其他用户/会话读到别人的数据（云模式下）
- 路径遍历逃出 vault 目录、符号链接穿透到任意文件
- 密钥泄露到前端、日志、错误响应或 git 历史
- XSS / 注入类问题

## 已知的、未关闭的安全相关问题

这些是公开已知的，报告前请先看一眼，避免重复：

| 编号 | 说明 |
|------|------|
| NCL-09 | vault 读路径 `lstat` 与 `open` 之间存在 TOCTOU 窗口（未做 fd 级 `O_NOFOLLOW`）。仅在 vault 目录本身不可信时成立，当前判为「条件性」 |
| NCL-41 | 本机配对令牌无轮换机制，删除 `.auth-token` 文件不吊销已有会话 |
| — | `clearAllData` 不清除 `studytrace_pairing_token`（该键不在 `smartstudy_` 前缀内） |

完整清单见 `docs/缺口台账-2026-10-04.csv`。

**云模式（Supabase）另有独立风险面**，包括 RLS 配置与邮件认证。在公网使用云同步前，请先按 `docs/Supabase-RLS与邮件验收清单.md` 逐项核验。

## 安全相关的实现约束

改动涉及这些地方时，请特别注意（都已有守卫测试）：

- **不要读裸 `process.env.HOST`**：macOS/zsh 预设 `HOST=<机器名>.local`，用它当监听地址会绑定主机名触发 mDNS 解析导致启动挂起，或绑到局域网地址绕开「默认只听回环」的基线。用项目专属变量 `STUDYTRACE_HOST`
- **鉴权必须在 body parser 之前**
- **错误响应不得回显上游原文、绝对路径或堆栈**（`utils/errorResponse.js` 负责脱敏）
- **秘密扫描覆盖范围依赖 `.gitignore`**：新增敏感文件类型时同步更新 `.gitignore`，否则 `npm run secrets:ci` 扫不到

## 资源上限（ST-SEC-003）

字段 64KB；body 2MB（错题识别端点 20MB）；图片 ≤5 张、PNG/JPG/WebP、单张 4MB、批次 12MB；AI 并发 4 / 队列 20。放宽任何一项前先想清楚 DoS 面。
