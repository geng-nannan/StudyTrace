# 变更日志

> **发布状态说明**：本文件区分「已发布」与「本地未发布」。
> - **已发布**：已打 tag 并推送到远端 GitHub，用户可按 tag 检出。
> - **本地未发布**：只存在于本地分支/主干，尚未打新 tag、未推送 release。
>
> 截至 2026-12-05，最新的公开 tag 是 **v1.1.0**（2026-12-05），上一公开版本为
> **v1.0.0**（`7cf7a1e`，2026-07-31）。
> 版本号由项目所有者决定；打 tag 与发布由项目所有者授权执行，执行 AI 只改本地版本号、
> **不移动已有 tag**。

## 1.1.0 — 2026-12-05

上一公开版本为 v1.0.0（2026-07-31，功能冻结）。本版本由项目所有者授权于 2026-12-05
解除冻结并发布，共 139 个提交；发布前该提交已通过 CI 全部 11 道门禁
（`npm run verify` 与 `.github/workflows/verify.yml` 共用同一份清单）。

版本号单一真值：`frontend/package.json` 的 `version`，构建期注入 `__APP_VERSION__`；
`backend/package.json` 与两份 `package-lock.json` 同步为同一值，由测试守住。
前端界面（侧边栏、设置→关于）、诊断接口 `/api/admin/diagnostics` 的 `version` 字段、构建产物
`frontend/dist` 三处均读同一来源。

本轮内容分三批：

**P0 正确性与安全（六项）**

- **ST-P0-01 阅读材料全链路**：`scanValidation` 此前不返回 `passageText`，扫描路由两个调用点都只能拿到 `undefined` 并落成空串。现在单批识别与「原卷+答题卡」两条路径都在校验、响应、入库前保留材料原文；无材料恒为空串，不复用题干
- **ST-P0-02 重评得分点对齐**：`/ai/regrade` 原先按数组下标合并 `scorePoints`，模型乱序/漏项/多项时 A 点的判定会写给 B 点。改为优先稳定 point 标识、无标识则唯一文本匹配，歧义不再静默按索引套用
- **ST-P0-03 分数与正误一致性**：逐项四舍五入会让合计漂移（4 分题三点全命中得 3.9）。改为余数分配保证合计精确；`grade-exam` 对模型自报的 score/isCorrect 做一致性复核
- **ST-P0-04 BKT 掌握度更新**：`bktSlice` 依赖的 `updateMastery` 从未接线，答题后掌握度不更新。现在复习确认结果写入掌握度并持久化，刷新可恢复
- **ST-P0-05 密码重置闭环**：忘记密码链路断在缺少新密码表单。补齐 `PASSWORD_RECOVERY` 会话恢复、确认密码、无效/过期链接与弱密码提示
- **ST-P0-06 云授权边界**：云 Supabase 用户此前与本地配对令牌共用同一个 `requireAuth` 布尔结果，任何已登录云账号都能读写 host 全局 vault 配置、访问本地笔记与 diagnostics。现在 `requireAuth` 只回答身份，host 私域资源另过 `requireHostAdmin` 闸门；Supabase 校验加 `AbortSignal` 超时，认证入口独立限流

**P0 补项**

- **ST-P0-04b 接通 BKT 主链路**：复习页确认作答的结果真正路由进掌握度更新，而不是只写复习日志
- **正误阈值统一**：主观题得分率 → `isCorrect` 的分档统一到 80%
- **认证韧性**：JWT 成功缓存由 5 分钟缩短到 60 秒并补充管理员 allowlist 说明

**发布前收尾：备份元数据**

- **task-34 备份导出记录 appVersion**：导出的备份 JSON 顶层新增 `appVersion`（值来自 `src/config/version.js` 的 `APP_VERSION`，即 package.json 真值），用于排障时确认备份来源版本。**schema 字段 `version: '2.0'` 语义不变**，仍是决定结构解析的备份 schema 版本，不随应用版本变化。导入侧不校验、不比较 `appVersion`：缺该字段的旧备份照常导入，版本不同也不拒绝。两者区别写进 `docs/ARCHITECTURE.md` 的版本真值表

**P1 可交付性（前五项）**

- **ST-P1-01 安装与启动文档**：干净目录实测暴露 `npm run install:all` 漏装根层（导致 `npm run dev` 报 `concurrently: command not found`）与 Vite 只监听 IPv6 `::1`（`127.0.0.1` 连不上）两个断点；已修并在 README 补齐三层依赖安装、本机配对步骤、端口一览与平台状态。Windows 脚本**未在 Windows 实机验证**
- **ST-P1-02 版本单一来源**：修复前三处前端硬编码互相矛盾（侧边栏 v2.0.0、关于页 1.1.0、诊断 2.0.0，而 package.json 是 1.0.0）。现在唯一真值 = `frontend/package.json`，源码禁止再出现版本号字面量，前端与后端各有守卫测试
- **ST-P1-03 本地 verify 与 CI 门禁同源**：本地 `npm run verify` 与 GitHub Actions 走同一份脚本定义，不再各写一套；GitHub Actions 的实际运行状态**未验证**
- **ST-P1-04 移动端导航与错误恢复**：此前部分功能入口在移动端不可达，现补齐学习界面在窄屏下的可达性与错误恢复路径
- **ST-P1-05 可访问性专项**：键盘可达性、焦点可见性、`prefers-reduced-motion` 覆盖，并引入 axe 自动检查（仅 devDependency）。真实读屏软件**未验证**

**P1 视觉与交互一致性（ST-P1-06）**

- **最小 token 层**：`index.css` 的 `:root` 收敛圆角、阴影、z-index、主按钮内边距到有限几档，页面容器宽度统一；删掉不存在的 `hover:bg-primary-dark` 这类失效类名
- **共享组件**：新增 `components/shared/`（InlineEmptyState / InlineSpinner / FeedbackBanner / CompatibilityCheck），替换各页自写的空态与加载态
- **守卫测试**：`tokenGuards` 禁止新增越档圆角/阴影/z-index 与 `!important`；静态断言按候选根解析 `frontend/src`，不再依赖 cwd
- **截图取证**：`e2e/tests/visual-audit.spec.js` 默认跳过，设 `STUDYTRACE_VISUAL_AUDIT=1` 才执行；截图目录 `frontend/visual-audit/` 已 gitignore，**不进版本控制**。详细盘点见 `docs/VISUAL-AUDIT.md`
- **未覆盖**：Windows / Safari / Firefox 渲染，真实深色模式对比度数值（截图是视觉判断，不是 WCAG 数值验证）

**测试确定性整改**

- **Review 测试去时序依赖**：`ReviewKnowledgeMastery` 与 `ReviewKnowledgeReady` 此前等待异步就绪，在并行负载下首项 5s 超时并级联出「多个已掌握按钮」「多个索引库不可用」等假失败。改为显式等待真实就绪信号，不再依赖固定时序
- **Notes 首屏图标桶**：Notes 首屏曾 20s 超时，根因不是 DB/定时器/act 未 flush，而是一次性编译求值 `@phosphor-icons/react` 的 7000+ 图标桶（本机实测冷 import ≈ 818ms，其中桶占 ≈ 744ms）。改为按图标子路径导入，消除该冷启动成本
- **测试隔离守卫**：新增守卫禁止测试间隐式共享状态，避免单跑绿、全量红的假阴性
- **useModalA11y TDZ**：修复六个页面首屏因 `useModalA11y` 触发的暂时性死区报错；移动端「更多」面板补焦点陷阱，关闭后不把焦点还给 body

**发布验收（ST-REL）**

- 版本口径复核：`frontend/package.json` = `backend/package.json` = 两份 lockfile = `1.1.0`；侧边栏、设置→关于、`/api/admin/diagnostics`、构建产物 `frontend/dist` 均读同一来源
- 澄清备份导出的 `version` 是**备份 schema 版本**（`'2.0'`），不是应用版本，不随发布变化
- ARCHITECTURE 测试数字改为实测事实，并加守卫按磁盘实际文件数核对，数字过期即红

**2026-12-04 ~ 12-05 发布前收尾（13 个提交）**

- **掌握率恒为 0% 修复**：`bktSlice` 写入 `bktParams` 但从不投影到 `graphNodes.mastery`，「知识掌握率」在真实数据上恒显示 0%。现在两者同步，历史数据启动时回填
- **自定义排序真正落库**：`reorder` 此前只改内存数组，刷新即丢。现在写 `order` 字段并落库，刷新可恢复
- **无障碍**：补 9 处 aria-label（移除类带被操作对象名）；ScanModal 三个图片操作按钮从「仅 hover 显形」改为键盘可达（原先键盘用户**无法删图/旋转/校边**）；axe 覆盖 **6 → 17 页全量**，扩面抓出 5 处 serious 缺陷并修掉
- **安全**：`react-router-dom` 6.30.6 → 7.18.7，修 4 个 high 漏洞（开放重定向 ×2 / 构造器注入 / ReDoS）；6.x 已停维护无路可退，升级后 1299 条测试零破坏
- **开源协作**：补齐 `CONTRIBUTING.md` / `SECURITY.md` / `CODE_OF_CONDUCT.md`（此前只有 LICENSE / README / CHANGELOG）
- **性能**：supabase 拆出首屏 chunk，index 从 691 kB → 475 kB（gzip 203 → 148 kB，**-27%**）
- **覆盖率**：给 `functions` 补门槛 42（此前只卡 `lines`，functions 44.94% 无人拦）
- **图标规范**：CuteIcon 补 16 个学科/题型图标；清理 A 类纯装饰与学科/题型 emoji 53 处（226 → 173 行）
- **FeedbackBanner 首次接线**：Settings 数据迁移反馈条从手写 div（无 role）改为 `FeedbackBanner`，带 `role="alert"/"status"`
- **测试稳定性**：修 KeyPool 两条 flaky——根因是 `unref` 定时器在事件循环无其它 ref 句柄时**不触发**，80ms 冷却被跳过一路等到 acquire 超时

## 2026-11-06 ~ 11-08 — 前端与后端结构整理（本地未发布）

- **后端 AI 路由拆分**：`routes/ai.js` 由 1800+ 行拆为 `routes/ai/{scan,grading,exam,generate,meta,shared}.js`，`ai.js` 收成门面；扫描系统指令外置到 `prompts/scan.js`（152 行）
- **状态层拆分**：`wrongAnswerSlice` 1362 → 747 行，按写冲突拆成三块（`store/slices/wrong-answer/`）
- **鉴权时序**：鉴权前移到 body parser 之前，未认证请求不再先解析 2MB 请求体；自适应端点补入参校验
- **KeyPool**：Key 冷却到期会唤醒排队请求，不再白等 120 秒
- **笔记编码**：GBK 笔记不再被 UTF-8 回写毁掉（读时回退 GB18030、写入非 UTF-8 源文件直接 415）；vault 故障不再伪装成空库
- **分析统计**：热力图与学习时长只写 Dexie，去掉 localStorage 镜像
- **自适应引擎**：删除两个零调用端点及其重复算法实现
- **前端清理**：删除 11 个零引用文件（1813 行）；术语统一走 `product` 配置并补费曼/反思入口
- **门禁**：覆盖率门槛真正生效（CI 跑 `--coverage`），本地与 CI 门禁统一，补 lint/typecheck/format 配置
- **源码守卫**：路由挂载清单从 15 条补充为扫目录校验，避免新路由漏挂无人发现

## 2026-10-30 — 复习模式：阅读材料原文（passageText）全链路（本地未发布）

[ST-REVIEW-20261030] 语文/英语阅读题常出现「只存了题目、没存原文」——错题本里只剩一句「阅读下面的文字，完成…」，复习时根本无从作答。补一条材料字段，从识别到复习打通。

- **数据字段**：错题记录新增 `passageText`（材料原文），与 `questionText` 分开存；无索引字段，**不需要 IndexedDB 版本升级**，历史记录读出来是 `undefined`，各处按空值降级
- **AI 识别自动提取**：`/ai/wrong-answer`（单卷）与 `/ai/wrong-answer-paired`（原卷+答题卡）的 prompt 新增 §2.6 —— 材料逐字完整转录进 `passageText`，**同一段材料覆盖的每道题都要各带一份**（学生单独复习第二题时也要有材料）；没有材料的题返回空字符串，不许复制题干凑数
- **核验与精确评分带上材料**：`/ai/verify-answer`、`/ai/regrade` 接受 `passageText` 并注入 user message，避免「答案对不对」在缺材料的情况下判偏
- **复习页**：错题卡片顶部新增材料区块——有材料时默认展开、可收起、可「修正材料」；缺材料且判定为需要材料（语文/英语整科，或题干含「阅读下面/文言文/语段」等措辞）时给「补录材料原文」就地录入，保存后直接写回该错题，不推进本轮进度
- **录入与详情页**：手动录入表单新增「材料原文（选填）」（并随 AI 核验一起提交）；识别结果确认面板可在 ✎ 编辑里直接改材料，改材料**不作废已有判分**（`passageText` 不在 `EDITABLE_GRADING_FIELDS` 内）；`/wrong-answers/:id` 详情页同样可查看与修正
- **顺带修掉的复习缺陷**：
  - 闪卡「你的回答」文本框此前无 `value` 绑定，**输入内容完全不被保存**；改为受控输入，查看答案时把你的回答与正确答案并排对照
  - `restoreSession()` 的返回值除带 `sessionId` 的回跳外被直接丢弃 —— 中途退出再进来会从第 1 题重来。现在未完成的会话优先续做（带 `type/id` 的专项入口类型不匹配时才另开一轮），并在卡片顶部提示「已接着上次的进度继续」
  - `createSession()` 先按 10 项上限裁剪再过滤类型，前面全是知识点项时过滤后可能剩 0 项、误显示「今天的复习已经完成」；改为先过滤再裁剪
  - 切换题目时清空上一题遗留的作答/材料编辑状态，避免答案串题
- **当次回归**：后端 306/306、前端 975/975、生产构建通过（历史数字，保留当次发布语境）

## 2026-10-07 — 扫描、判分与数据安全批次（本地未发布）

- **原卷+答题卡扫描**：新增「答题卡 + 原卷」双来源模式（两轮识别 + 题号对应）
- **判分可信度**：AI 判分先校验再采纳，不可信结果进待复核态
- **数据安全**：备份/恢复走表级事务，不再静默丢表；迁移映射收敛到单一事实源，日期统一走本地历
- **接口错误**：透传后端业务错误码，可操作提示不再变成死代码
- **知识图谱**：写库串行化，笔记 `updatedAt` 保持
- **学习路径**：学习路径/复习队列/闪卡与日期口径对齐
- **扫描限额**：前后端限额对齐；错题删除改为确认式
- **门禁**：E2E 接入门禁，台账脚本与缺口文档入库
- **UX**：登录回跳白名单、搜索先加载数据、遗留番茄钟归位；本地笔记失败不再伪装成功

## 2026-10-02 ~ 10-04 — 后端准入与可取消性（本地未发布）

- **AI 准入控制**：AI 路由补准入控制（并发/队列）、请求取消与 KeyPool 排队
- **测试**：后端补准入、取消、模型一致性与本地笔记测试
- **审计**：关闭非云空间审计发现的剩余项
- **仓库卫生**：探测日志与 e2e 产物移出工作树

## 2026-09-22 — AI 模型统一至 DeepSeek V4.1 Flash（文本 + 视觉）（本地未发布）

[ST-PLAN-20260922] 本机实测：服务端现仅支持 `deepseek-flash` 与 `deepseek-v4-pro`，旧视觉模型 `deepseek-vl2` 已返回 400 —— 迁移前错题识别链路实际不可用。

- **模型名统一**：`DEEPSEEK_MODEL=deepseek-flash`（V4.1 Flash 原生多模态）；`backend/.env` 与 `.env.example` 删除独立 `DEEPSEEK_VISION_MODEL` 配置，退役名 `deepseek-v4-flash` 从代码 fallback 中清除
- **视觉链路**：`/ai/wrong-answer` 移除 `deepseek-vl2` 显式覆盖，随全局模型走；图片仍以 OpenAI `image_url` data URL 格式提交
- **thinking 策略**：7 个结构化 JSON 端点（错题识别/试卷批改/试卷生成/闪卡/图谱/思维导图/费曼评分）显式关闭思考，`/ai/quiz`、`/ai/weekly-insight` 保留服务端默认；同 body 实测关闭后耗时降至 1/1.8~1/5.7、响应无 reasoning 内容
- **可观测性**：`/api/ai/health?probe=1`（管理员测试连接）向上游取一次 `servedModel` 并缓存 10 分钟，用于发现服务端路由漂移；常规探活仍零上游调用
- **当次回归**：后端 88/88、前端 692/692、生产构建通过；真实试卷图端到端识别通过（题数与图中一致、无误配答案）
- **当时已知阻塞项（已在本批次解决）**：`aiLimits.scanPayload` 的单字段 64KB 上限同样作用于 `images[]`，导致 >48KB 真实照片在调用上游前被 413 拦截。后续版本已将图片走独立 `validateImages` 校验（≤5 张、单张 4MB、批次 12MB），不再受 64KB 单字段上限约束

## 2026-08-28 — 缺口修复批次

经两轮 AI 交叉审查（缺口筛查 + 逐条核验）后集中修复：

- **依赖归位**：`@phosphor-icons/react` 从根 package.json 移入 `frontend/package.json`（原先为幽灵依赖，fresh clone 按 README 安装会构建失败）
- **AI 配置 UI 修正**：删除从未接入设置导航的死组件 `AiSettings`；高级设置中误导性的"API Key"明文输入改为服务端配置说明（AI 密钥由 `backend/.env` 管理），保留学习助手 API 地址与连接测试
- **云同步 push/pull 对齐**：`authSlice.buildCloudPayload` 移除 pull 端从不回填的派生字段（番茄钟汇总、心流摘要、考试统计），消除"上传后重新登录不能回填"的不对称；设置页新增「云账户」标签（AccountSettings 接入导航），同步范围说明与真实 payload 一致
- **Windows 启动脚本**：`start.bat` 由 GBK 转为 UTF-8 + 统一 CRLF（原编码与 `chcp 65001` 矛盾导致中文乱码），Node 版本要求对齐 README 的 18+
- **文档对齐**：README 填入真实 clone 地址、移除"番茄钟"宣传（无产品入口）、补云同步范围说明；PRODUCT.md 措辞与代码事实对齐；ARCHITECTURE.md 后端目录树按实际结构重写（KeyPool 在 routes/ai.js，无 services 目录）；过时的 AI 执行书移入 `docs/archive/`；`docs/README.md` 加历史文档标注；adaptive 路由注释与实现对齐
- **仓库卫生**：`.gitignore` 补充 `.workbuddy/`、`.omx/`
- **ClickEffects（点击特效）**：补 7 条单元测试（Provider 契约/节流/undo-redo/开关/自动清理/maxHistory）；修复 reducer 缺失 `CLEANUP` case（效果永不清理、DOM 与内存堆积）和 `maxHistory` 不生效两处 bug，随本批次正式提交

## 2026-08-21 ~ 08-27 — v1.0.0 之后（补记）

- `93a0441` feat(ui): unify shared interface icons — CuteIcon 统一图标（+4 条测试）
- `109c6ee` feat(graph): connect knowledge graph to learning actions
- `bec7a70` chore(scripts): track cross-platform launch scripts (Mac/Windows)
- `fb1998a` docs: open-source ready README with MIT license

## 2026-07-31 — v1.0.0 封版

### 收尾固化（5 个主题提交）
- **后端生产化**：CORS 白名单抽为可测模块（corsPolicy.js + 50 个后端测试）、CSP 收紧（script-src 无 unsafe-inline、object-src 'none'）、生产模式单进程托管 frontend/dist、诊断日志不再打印 API key 前缀
- **数据库迁移**：IndexedDB v8–v12（Dashboard 查询索引、闪卡字段 nextReview→nextReviewDate 统一、错题状态兼容、标签写入事务安全）
- **错题生命周期统一**：reviewGrading.js 纯函数（客观题判定/答案归一化）、FSRS 回归修复、复习日志合并、Beta-RC 边界回归测试
- **按需加载与分页**：tracked loaders（防重复/防并发）、Dashboard 轻量 summary、错题首批 50 条/试卷 30 条分页、页面级 useEnsureSliceLoaded
- **运维收尾**：轻量启动/停止脚本、启动错误兜底（boot-error.js）、清理 vite 临时文件、.gitignore 防护

### 封版基线
- 功能冻结，打 tag v1.0.0
- 测试基线：前端 677 通过 / 后端 50 通过；生产构建正常（dist ≈ 1.5 MB）

## 2026-07-29

### Phase 6–9 — 错题闭环与体验简化
- **错题**：统一收录确认、兼容生命周期状态、复测真实结果持久化、恢复/导入时保留生命周期
- **Dashboard**：复习轮次与时长对齐、resolveNextAction 按钮路由、队列上限 10/20
- **UX**：移除不持久的"标记已学会"按钮、精简 Notes 首次引导、移除重复 AdvancedSettings
- **知识库**：默认 12 节点移至 demoKnowledge.js，新用户从空白开始
- **测试**：新用户空数据/队列过滤/会话上限验收测试、错题学习闭环 E2E

## 2026-07-27

### Phase 4 — API 架构重构
- **新建** `frontend/src/services/apiClient.js` 统一 HTTP 客户端
- **新建** `frontend/src/services/aiClient.js` AI 端点封装（10 个方法）
- **修复** AiAssistant.jsx 双路径 bug（`/api/api/ai/quiz` → `/ai/quiz`）
- **修复** Feynman.jsx、AIChat.jsx、ScanModal.jsx 等 9 处直连 DeepSeek → aiClient
- **修复** WeeklyReport.jsx 密钥泄露（删除直接调用 DeepSeek）
- **修复** Settings.jsx 直连 DeepSeek 连接测试
- **修复** `examPaperSlice.js`、`wrongAnswerSlice.js` 括号语法错误
- **修复** esbuild 构建失败

### Phase 5 — 代码合并
- **新建** `utils/id.js` — 统一 generateId（消除 10 处重复）
- **新建** `utils/format.js` — 统一 formatTime/formatDate（消除 6+ 处重复）
- **新建** `utils/date.js` — 统一 getMonday/getWeekDateList（消除 3 处重复）
- **重构** `bkt.worker.js` — 从 `bktFormulas.js` 导入公式（消除 5 个函数重复）
- **清理** `learningSlice.js` — 合并重复 COLORS 数组

### 基础设施
- .gitignore 扩展、文件权限 600
- 删除 ~196 MiB 冗余文件（node_modules.windows-bak、dist、coverage）
- 删除 3 死文件 + 7 未使用依赖
- 清理旧知识图谱页面及路由

## 此前版本

- P0 筑基阶段：IndexedDB/Dexie 数据层、8→15 Slice 拆分、Vitest 测试框架、117 个测试