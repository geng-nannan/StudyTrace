# StudyTrace 发布验收与 v1.1.0 计划书

- 日期：2026-11-08
- 项目根目录：`/Volumes/项目盘/StudyTrace`
- 代码冻结候选：`c84ec6b`
- 本地版本：`1.1.0`
- 分支：本地 `main`，领先 `origin/main` 144 个提交
- 当前自动化门禁：`npm run verify` 11/11 通过，耗时 7 分 39 秒
- 后端测试：406/406 通过
- 执行者：其他 AI；外部服务、公开推送和发布由楠批准
- 当前阶段：代码验收完成，进入外部验收与发布准备

## 0. 首要指令

本计划只做发布验收、交付清理、外部联调和发布准备。除修复发布阻断缺陷外，不新增功能，不重构架构，不升级 major 依赖。

先读本计划，再读取当前源码、测试、README、CHANGELOG 和验收报告。所有结论以当前提交和实际命令为准，不沿用旧报告中的测试数量、通过状态或外部验收结果。

未经楠明确批准，禁止：

- push 任何分支到 GitHub。
- 合并 PR、改 `main`、打 tag、创建或修改 release。
- 操作 Supabase Dashboard 或线上数据。
- 更换、上传或撤销 DeepSeek Key。
- 收集真实学生数据、邀请外部用户或公开链接。
- 删除、移动 `vault_puzzle/` 或其他未知文件。

未实际执行的检查写“未验证”，不得写成“通过”。

## 1. 当前基线

### 1.1 已独立复核

- 前端 lint、typecheck：通过。
- 后端 lint：通过。
- 前端全量测试 + 覆盖率门禁：通过。
- 后端测试：406/406。
- 前端生产构建：通过。
- Chromium E2E：通过。
- build smoke、runtime smoke：通过。
- 后端语法检查：通过。
- 生产依赖审计：high/critical 为 0。
- 秘密扫描：通过。
- `npm run verify`：11/11 全绿。
- 上轮阻断已关闭：
  - 七页首屏 TDZ。
  - Auth recovery URL 与按钮状态断链。
  - 焦点归还到 body。
  - adaptive 认证入口漏限流。
  - 超时测试悬挂。
  - Review 测试时序级联。
  - Notes 首屏图标桶冷启动超时。

### 1.2 当前工作树

未跟踪：

- `deliverables/StudyTrace-P0执行报告-2026-11-08.md`
- `deliverables/StudyTrace-全面提升执行计划书-2026-11-08.md`
- `deliverables/StudyTrace-测试确定性整改-2026-11-08.md`
- `deliverables/StudyTrace-验收驳回整改报告-2026-11-08.md`
- `deliverables/StudyTrace-发布验收与v1.1.0计划书-2026-11-08.md`
- `vault_puzzle/`

工作树不得被 `git add -A` 一把清空。逐个决定是否纳入版本控制。

### 1.3 仍未验证

- Supabase 真实邮件投递与回跳。
- Supabase 线上 RLS 实际状态。
- 真实 DeepSeek 上游识别与评分质量。
- Windows 实机安装与启动。
- GitHub Actions 首次运行。
- VoiceOver/NVDA 读屏。
- 真实浏览器完整键盘走查。
- 深色模式真实对比度。
- 真机触屏尺寸。
- 浏览器内 BKT Worker 往返。

## 2. 目标与非目标

### 2.1 目标

- 冻结可发布候选提交。
- 验证新用户可从干净目录安装、启动和恢复数据。
- 完成 Supabase 邮件与 RLS 外部验收。
- 完成真实 DeepSeek 受控样本验证。
- 完成真实浏览器可访问性检查。
- 让 GitHub Actions 在 PR 上首跑并通过。
- 形成可审计的 GO/NO-GO 发布决策。
- 仅在获批后完成 v1.1.0 tag 与 release。

### 2.2 非目标

- 不新增学习功能。
- 不进行 P2 性能优化或大文件拆分。
- 不启动学生试用。
- 不建设公网部署、Docker 或多实例架构。
- 不修复已知但非发布阻断的体验建议。
- 不移动或重写已公开的 `v1.0.0` tag。

## 3. 发布门禁

### 3.1 必须通过

| 门禁 | 通过条件 | 负责人 |
|---|---|---|
| G1 自动门禁 | 当前候选上 `npm run verify` 11/11 | 执行 AI |
| G2 干净安装 | 干净目录按 README 安装、构建、启动成功 | 执行 AI |
| G3 生产 smoke | 127.0.0.1:3001 页面、配对、API、备份可用 | 执行 AI |
| G4 Supabase 邮件 | 7 步邮件与改密流程全过 | 楠 |
| G5 Supabase RLS | 双用户隔离实测通过 | 楠 + 执行 AI 记录 |
| G6 GitHub Actions | Draft PR 上 11 门禁全绿 | 楠批准后执行 |
| G7 秘密与隐私 | 无密钥、令牌、真实学生数据进入提交或日志 | 执行 AI |
| G8 DeepSeek Key | 新 Key 已轮换，旧 Key 不再使用 | 楠 |
| G9 发布决策 | GO/NO-GO 记录由楠签字 | 楠 |

### 3.2 可延后但必须披露

- Windows 实机验证。
- 读屏完整走查。
- 真实移动设备触控验收。
- 真实 OCR 总体准确率声明。
- 第三方许可证自动扫描。

这些项目未完成时，README 或 release notes 必须明确写“未验证”，不得暗示已通过。

## 4. 执行顺序

```text
G1 自动门禁复核
        ↓
ST-REL-01 冻结候选 + ST-REL-02 工作树清理
        ↓
ST-REL-03 文档/版本一致性
        ↓
ST-REL-04 干净 clone + 生产 smoke
        ↓
ST-REL-05 Supabase 邮件与 RLS（楠操作）
ST-REL-06 真实 DeepSeek 受控验证（楠授权）
ST-REL-07 真实浏览器可访问性
        ↓
ST-REL-08 Draft PR + Actions 首跑（楠批准 push）
        ↓
ST-REL-09 GO/NO-GO 决策
        ↓
ST-REL-10 v1.1.0 tag 与 release（楠批准）
        ↓
ST-REL-11 发布后干净环境复核
```

外部验收可与文档清理并行。任何代码修复都会产生新候选 SHA，必须从 G1 全部重跑。

## 5. 任务卡

### ST-REL-01：冻结候选提交

**优先级：最高。**

执行步骤：

1. 确认当前 HEAD 与计划书记录一致；若已前进，记录新 SHA，不强行回退代码。
2. 确认工作树没有已跟踪文件改动。
3. 输出 `git rev-parse HEAD`、`git status --short --branch`。
4. 创建本地发布分支 `release/1.1.0`；不得基于落后的 `origin/main`。
5. 不 push。

验收标准：分支从本地候选创建；工作树状态清楚；没有 reset、rebase、checkout 覆盖用户改动。

停止条件：候选 SHA 与自动门禁记录不一致，且无法解释来源。

### ST-REL-02：工作树与交付文档清理

执行步骤：

1. 逐份审阅 5 份未跟踪计划/报告。
2. 检查是否含：
   - API Key、token、Cookie、完整 Authorization。
   - 绝对路径中的用户名。
   - 学生姓名、学校、试卷原图、学习记录。
   - 不应公开的内部日志。
3. 决定每份文档：纳入 `deliverables/`、改写后纳入、或保持本地不提交。
4. 不提交测试截图、coverage、dist、日志、临时 JSON。
5. `vault_puzzle/` 保持不动。
6. 检查 `.gitignore` 仍覆盖 `.env`、`.auth-token`、coverage、dist、logs 和 verify artifacts。

验收标准：`git status` 只剩明确决定保留的本地文件；待提交清单不含秘密或真实学习数据。

禁止：`git add -A`、批量删除未跟踪文件、移动未知目录。

### ST-REL-03：版本、CHANGELOG、README 一致性

执行步骤：

1. 确认版本唯一来源为 `frontend/package.json`，全站显示 `1.1.0`。
2. CHANGELOG 记录：
   - 本轮 P0/P1 修复。
   - 测试确定性整改。
   - 视觉与可访问性改动。
   - 尚未发布，不写“已上线”。
3. README 核对：
   - Node 版本。
   - 安装步骤。
   - 127.0.0.1 与端口。
   - macOS/Windows 状态。
   - Windows 未实测说明。
   - 备份与隐私边界。
4. `docs/ARCHITECTURE.md` 测试数字改为当前事实或去掉易漂移数字。
5. 检查页面、诊断、导出元数据只读统一版本来源。
6. 不移动 `v1.0.0` tag。

验收标准：版本、README、CHANGELOG、产品文档与代码事实一致；无“全部平台已验证”等虚假表述。

### ST-REL-04：干净目录安装与生产 smoke

执行步骤：

1. 从本地仓库克隆到全新临时目录，不复制当前 `node_modules` 或 `dist`。
2. 严格照 README 执行安装。
3. 启动轻量生产模式。
4. 验证：
   - `/` 返回 200。
   - 静态入口资源 200。
   - 未认证 `/api/ai/health` 返回 401。
   - 本机配对后 API 可用。
   - 新建笔记、刷新后仍在。
   - 导出备份。
   - 清空后导入恢复。
   - 无 `.env`、`.auth-token`、vault 绝对路径出现在页面或公开响应。
5. 记录实际命令、退出码和耗时级别；不伪造秒数。
6. 临时目录中的秘密文件结束后清理，不复制回项目。

验收标准：全新目录可完成安装、启动和核心数据闭环。

### ST-REL-05：Supabase 邮件与 RLS

**外部操作由楠完成；执行 AI 只准备清单、记录证据。**

#### 邮件

1. Redirect URLs 至少：
   - `http://127.0.0.1:3000/auth`
   - `http://localhost:3000/auth`
   - `http://127.0.0.1:3001/auth`
   - 正式域名确定后再加 `https://<生产域名>/auth`
2. Site URL 与当前主环境一致。
3. 密码策略：至少 8 位，包含字母和数字；不强制特殊字符。
4. 不为了联调关闭 leaked password protection。
5. 真实邮件 7 步：
   - 提交忘记密码。
   - 点邮件链接。
   - 出现新密码表单。
   - 设置合格新密码成功。
   - 新密码可登录，旧密码失败。
   - 复用链接显示失效与重发入口。
   - DevTools 无密码明文、无 recovery token、无完整 callback URL。
6. 记录时间、浏览器、结果；截图必须隐去邮箱和 token。

#### RLS

1. 使用两个独立测试账号 A/B。
2. 分别验证 `profiles`、`sync_log`：
   - A 只能读自己的行。
   - A 不能写 B。
   - 未登录 anon 不能读写。
3. 核对线上是否启用 RLS，不只阅读 SQL 文件。
4. 核对是否还有未纳入计划的其他公开表。
5. 不把 service role key 放进前端、日志或报告。

验收标准：7 步邮件全过；双用户隔离有实际证据；任何失败都保持 NO-GO。

### ST-REL-06：真实 DeepSeek 受控验证

前置条件：

- 楠批准调用和费用。
- DeepSeek Key 已轮换，确认旧 Key 不再使用。

执行步骤：

1. 使用受控样本，不使用真实学生个人信息。
2. 覆盖：
   - 图片方向正确与错误。
   - 手写/印刷体。
   - 红笔订正。
   - 材料题 `passageText`。
   - 单卷与“原卷 + 答题卡”。
   - 得分点、regrade。
3. 检查：
   - 题数与样本一致。
   - 材料原文不丢。
   - 原始作答与订正分开。
   - 分数由得分点反算。
   - 失败显式报错。
4. 记录模型、promptVersion、样本数、失败明细。
5. 不计算或宣传没有金标准支撑的总体准确率。

验收标准：受控样本可重复；失败样本保留；费用与模型记录清楚。

### ST-REL-07：真实浏览器可访问性

执行步骤：

1. Chromium 真实浏览器，不用 jsdom 结论代替。
2. 键盘走查：
   - Auth。
   - 移动“更多”面板。
   - 扫描与结果确认。
   - 错题手动录入。
   - Review 知识点自评。
   - Settings 滑块。
3. 检查：
   - 焦点始终可见。
   - 弹窗打开后焦点进入，Tab 不逃逸。
   - Esc 关闭后回到触发按钮，不回 body。
   - Toast 可被正确播报。
   - 深色模式文字对比度。
   - 320/375/768px 无横向溢出。
4. 有条件时做 VoiceOver 走查；没有就明确写未验证。
5. 保存结果到 `docs/A11Y.md`，截图不含真实学习内容。

验收标准：核心键盘路径可完成任务；无 critical/serious；未验证项如实披露。

### ST-REL-08：GitHub Actions 首跑

**必须由楠明确批准 push。**

推荐流程：

1. 从冻结候选建 `release/1.1.0`。
2. 只推该分支，不直接推 main。
3. 创建 Draft PR。
4. 让 `verify.yml` 在 `pull_request` 上运行。
5. 记录 run URL、commit SHA、11 步结果。
6. 失败时修最小问题，产生新 SHA，完整重跑。
7. 全绿前不合并、不 tag、不 release。

验收标准：远程 Actions 11/11 绿；成功结果与本地候选对应。

禁止：直接 force push main、跳过 hooks、用 `|| true` 掩盖失败、为提高通过率降低门槛。

### ST-REL-09：GO/NO-GO 决策

必须输出以下记录：

```text
候选 SHA：
版本：
自动门禁：
干净安装：
生产 smoke：
Supabase 邮件：
Supabase RLS：
DeepSeek 受控验证：
真实浏览器可访问性：
GitHub Actions：
DeepSeek Key 轮换：
未验证项：
已知限制：
决定：GO / NO-GO
批准人：楠
时间：
```

执行 AI 无权自行填 GO。任一发布阻断失败即 NO-GO。

### ST-REL-10：v1.1.0 tag 与 release

仅在楠批准 GO 后执行。

1. 合并 PR 到远程 main。
2. 从合并提交创建 annotated tag `v1.1.0`。
3. 不移动现有 `v1.0.0` tag。
4. Release notes 只写已验证内容和已知限制。
5. 附升级/安装说明和备份提醒。
6. 发布后不做静默改 tag。

验收标准：远程 main、tag、release、CHANGELOG、版本号指向一致。

### ST-REL-11：发布后复核

1. 从 GitHub 重新 clone。
2. 按 README 安装。
3. 启动轻量生产模式。
4. 完成页面、配对、笔记、错题、备份 smoke。
5. 确认 Actions 与 release 对应同一 SHA。
6. 记录发布后问题入口。

验收标准：公开仓库真实可安装；不是只在本地工作树可用。

## 6. 外部操作责任边界

| 操作 | 楠 | 执行 AI |
|---|---|---|
| Supabase Dashboard | 执行 | 提供精确 checklist |
| Supabase 测试账号 | 创建/授权 | 设计 A/B 验证与记录模板 |
| DeepSeek Key 轮换 | 执行 | 不读取、不输出 Key |
| DeepSeek 计费调用 | 批准 | 在批准范围内执行 |
| GitHub push/PR | 批准 | 准备分支与命令 |
| 合并/tag/release | 批准 | 在获批后执行 |
| 真实学生数据 | 决定 | 默认不使用 |
| Windows 实机 | 提供设备或确认未验证 | 记录状态 |

## 7. 验证命令

```bash
git -C "/Volumes/项目盘/StudyTrace" status --short --branch
git -C "/Volumes/项目盘/StudyTrace" rev-parse HEAD
git -C "/Volumes/项目盘/StudyTrace" diff --check HEAD
npm --prefix "/Volumes/项目盘/StudyTrace" run verify
npm --prefix "/Volumes/项目盘/StudyTrace" run verify:lists
npm --prefix "/Volumes/项目盘/StudyTrace" run build
```

E2E 由 `npm run verify` 统一执行；不要绕过 `verifyAll.mjs` 另造一套门禁。

常驻服务由楠使用 `轻量启动.command`；执行 AI 不得用 `nohup` 假装持久部署。

## 8. 发布检查表

- [ ] 候选 SHA 冻结并记录。
- [ ] 工作树干净或有明确保留清单。
- [ ] 报告与文档无秘密、无真实学生数据。
- [ ] 版本 1.1.0 单一来源一致。
- [ ] CHANGELOG 与 release notes 一致。
- [ ] README 安装、端口、平台状态准确。
- [ ] `npm run verify` 11/11。
- [ ] 后端 406/406 或更新后的实际全绿。
- [ ] 干净 clone 安装成功。
- [ ] 生产 smoke 成功。
- [ ] Supabase 邮件 7 步通过。
- [ ] Supabase RLS 双用户通过。
- [ ] DeepSeek Key 已轮换。
- [ ] DeepSeek 受控样本验证完成或明确未验证。
- [ ] 真实浏览器键盘/对比度验收完成或明确未验证。
- [ ] Draft PR Actions 11/11。
- [ ] GO/NO-GO 由楠批准。
- [ ] v1.0.0 tag 未被改动。
- [ ] 发布后干净 clone 复核。

## 9. 汇报模板

```text
任务 ID：
状态：未开始 / 进行中 / 待复核 / 已完成 / 阻塞 / NO-GO
候选 SHA：
修改/新增文件：
实际命令：
实际结果：
测试数量：
外部证据位置：
commit hash：
回退方式：
未验证项：
已知限制：
剩余风险：
需要楠决策：
```

不得只写“全绿”“已验证”“应该没问题”。

## 10. 可交给执行 AI 的启动提示词

```text
你是 StudyTrace v1.1.0 发布验收执行 AI。项目根目录为 /Volumes/项目盘/StudyTrace。
先完整阅读 deliverables/StudyTrace-发布验收与v1.1.0计划书-2026-11-08.md，再读取当前源码、测试、README、CHANGELOG 与验收报告。

当前代码候选为 c84ec6b，本地版本 1.1.0，npm run verify 已 11/11 通过；你必须重新以当前 HEAD 核验，不沿用旧数字。

从 ST-REL-01 开始。先冻结候选、清理工作树、验证干净安装和生产 smoke；外部 Supabase、DeepSeek、GitHub 操作只准备证据与清单，由楠执行或明确批准。

不得 push、合并、tag、release、操作 Supabase Dashboard、读取或输出密钥、使用真实学生数据、触碰 vault_puzzle/。

每个任务独立提交并报告候选 SHA、实际命令、测试数量、外部证据、未验证项与回退方式。

发布结论只能是 GO 或 NO-GO；GO 必须由楠批准。任何外部验证失败或未完成，保持 GO 条件未满足，不得用本地全绿替代外部验收。
```
