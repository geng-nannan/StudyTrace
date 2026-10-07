# DeepSeek 独立复核记录

复核状态：已完成。结论：`ACCEPT_WITH_CORRECTIONS`。

复核方式：Claude CLI 只读模式，工具限于 Read/Glob/Grep；进程使用配置的 DeepSeek Anthropic 兼容端点 `api.deepseek.com/anthropic`。请求模型名为 `claude-sonnet-5`，按 DeepSeek 官方模型映射文档路由到 DeepSeek Flash。CLI 记录的 provider telemetry 为 `firstParty`，因此模型路由判断以调用时生效的 `ANTHROPIC_BASE_URL` 配置和官方映射说明为依据；不把该字段冒充成服务端回执。审查约 240 秒、82 个 CLI turns。没有运行测试、真实网络/AI/数据库调用或写入业务文件。

DeepSeek 官方说明：[Claude Code 接入及模型映射](https://api-docs.deepseek.com/quick_start/agent_integrations/claude_code/)，[Anthropic API 接口说明](https://api-docs.deepseek.com/guides/anthropic_api/)。

以下为审查模型返回的完整原文。

---

复核完成。以下为最终复核报告。

---

# StudyTrace 全量扫描缺口报告 — 独立只读复核

## 1. 总体判定

**ACCEPT_WITH_CORRECTIONS**（修订后可用；不撤回整份报告）

**复核范围与方法**：只读核对 `deliverables/security-audit-2026-09-26/` 全量报告、依赖明细、6 份指定证据文件、独立审查记录，并独立读取报告指向的 `backend/src`（auth/index/ai/local-notes/config/health/aiLimits/errorResponse/corsPolicy/safeNotePath）、`frontend/src`（appSlice/notesSlice/flashcardSlice/examPaperSlice/authSlice/wrongAnswerSlice/storage/db/migration/supabase/apiClient/aiClient/Notes/Flashcards/Settings/Auth/ExamResult）、`docs/supabase-schema.sql`、4 个启停脚本 + 轻量脚本、CI workflow、三份 package.json/package-lock.json。

**限制**：未运行任何测试或探针，未调用网络/AI/数据库，未读取 `.env`/`.env.*`、`.auth-token`、`vault-config.json`、`logs/`、用户 vault、`.git` 内部及旧 deliverables。工作树正被其他审查者修改（`git status` 有未提交改动），**以下行号以本次复核时刻的磁盘内容为准**；报告引用的多处行号已漂移（见 §3.7）。不把注释/旧报告中的"已修复"当作事实。

**整体印象**：探针实现方式正当（走真实中间件/真实 HTTP/真实 slice，未用"复刻实现"自证）；版本号与锁文件一致；公告去重口径（22 条包记录 / 21 个包名 / 38 条去重 URL）经我独立重算**完全正确**；组件等级与项目等级已显式分离；"未观察到进程崩溃""未做并发压力测试""未用真实云登录"等边界声明与证据一致。主要问题集中在：**4 项等级/状态偏保守或偏激进、1 处证据引用指向未被应用调用的函数、1 处影响描述与 connect-timeout 实际行为不符、3 项独立审查条目在收口中丢失**。

---

## 2. 按 ID 逐项判定

| ID | 判定 | 建议等级 | 理由与关键证据（当前行号） |
|---|---|---|---|
| ST-AUD-001 | 认可（条件保持） | High（保留） | 云模式只验 `res.ok`、不提取 userId、不挂 `req.user`：`middleware/auth.js:67-89,116-137`；同一 vault 路由：`routes/local-notes.js:14-17`、`routes/config.js:26-29,45-62`；认证挂载点漂移为 `index.js:161,202-205`。探针用真实中间件 + stub fetch，只能证明"无身份绑定"，不能证明"真实双账户"。报告已正确声明不构成匿名绕过。**补强**：`index.js:166` `/api/admin/diagnostics` 也在同一爆炸半径内（任意通过云认证者可得 env/版本/内存），建议写入影响段。 |
| ST-AUD-002 | 认可（证据引用需改） | High（保留） | 导入只写 localStorage：`appSlice.js:285-370`（`saveDataSync` 330-363，返回值未检查）；探针可复现。**修正**：证据引用的 `storage.js:155-158 loadData` **在应用内无任何调用方**（全仓 grep 仅定义 + 探针使用）；真实重载路径是 `notesSlice.js:104-121 loadNotesFromDB` 与 `flashcardSlice.js:628-645`，二者"表非空即优先 IndexedDB"逻辑相同，**结论成立，引用应替换**。触发前提（迁移标记已置位、故重载不会二次迁移）表述准确。 |
| ST-AUD-003 | 需修正（措辞+范围） | 建议 Medium（可保留 High 但须标注"灾难恢复"） | 缺失字段远比报告列举的多：`exportAllData` 未含 examPapers/pendingImages/pendingExamRequests/subjects/courses/chapters/studyTasks/flowSessions/flowSnapshots/energyProfile/habitStrength/bktParams/bktHistory/difficultyConfig/pathRecommendations/masteryGates/goalPlans/weeklyGoals/selectedDailyNode/rituals/ritualCompletions/fsrsParams（`appSlice.js:242-282` vs `db.js:532-574`）。**措辞错误**："导出函数本身不 await 各模块 loader"——UI 实际先 `await prepareDataExport()`（`Settings.jsx:504-507`、`UserMenu.jsx:40-41`；`appSlice.js:224-239`），只是该清单漏了 planner/examPapers/BKT/path。应改为"UI 会预加载 7 类 loader，但仍漏 4 类，且这些表根本不在导出 schema 内"。 |
| ST-AUD-004 | **需修正（状态/等级）** | 建议 Low（潜在） | `saveData` 的 clear→bulkPut 无事务、失败回落 localStorage 并返回 true：`storage.js:188-219`，探针复现成立。**但** `saveData`/`loadData`/`deleteData` 在应用代码中**零调用**（全仓 grep 仅 `storage.js:142/188/244` 定义）。这是真实缺陷但属**潜在/死代码**，不应与 002/018/019 同列 High。建议状态改"代码确认（当前无调用方）"，等级 Low，并注明"若重新启用该适配层则按 High 处理"。 |
| ST-AUD-005 | 认可（可补强） | Medium（保留） | 不 await + 忽略返回值：`appSlice.js:380-435`；`KEY_TO_TABLE` 仅 33 项而 v12 有 42 表，**缺 9 张**：weeklyGoals、selectedDailyNode、rituals、ritualCompletions、fsrsParams、studyTasks、subjects、courses、chapters（`storage.js:55-91` vs `db.js:532-574`）——与报告"未覆盖 v12 新增业务表"一致，建议把清单写进报告。补强：内存 reset 会把 theme/fontSize 等重置（`appSlice.js:393-394`），而存储层刻意保留 `CONFIG_KEYS`（`storage.js:293-298`），出现"界面已重置、刷新后主题/字号又回来"的不一致。 |
| ST-AUD-006 | 需修正（影响描述） | 建议 Low（若保留 Medium 须写明 180s 兜底） | 类型错误确实在业务 try 之前：`ai.js:1270`（verify-answer，try 在 1280）、`ai.js:1329-1331`（regrade，try 在 1362）、`ai.js:1348`；Express 4 不转发 rejected promise，`index.js:366-368` 仅记录 → 端到端探针证实 unhandledRejection + 200ms 内无响应。**但"连接一直等待"不成立**：`app.use('/api', timeout('180s'))`（`index.js:77`）+ connect-timeout 默认 `respond:true`（`backend/node_modules/connect-timeout/index.js:44,52-54,82-89`）会在 180s 时以 503/ETIMEDOUT 交给统一错误中间件答复（`index.js:236-238` 已把该文案中文化）。即"挂 180s 后被兜底答复"，非无限悬挂。另 180s 端到端未实测，报告应照实写"未验证 180s 处的实际答复"。 |
| ST-AUD-007 | 认可（一处措辞需改） | Medium（保留） | regrade 直连 `ai.js:1366`，并行分支直连 `ai.js:355/371/387、454/470、594/603`，**另有 `ai.js:1156` wrong-answer 重试也直连**（报告未列，建议补）；KeyPool 队列无长度上限 `ai.js:181-196`；`aiLimits.js:195-240` 信号量确未被这些路径经过。探针 6 次调用/200,200 与代码一致，报告"KeyPool 仍限制同时使用 Key 数、不宣称六次同时发生"表述准确。**措辞错误**：`/api/ai/health` **已**在 `requireAuth` 之后（`index.js:161` 先于 180 挂载），只是不在限流名单（`index.js:162-179`），"权限"应删。 |
| ST-AUD-008 | 认可 | Medium（可降 Low-Medium） | `ai.js:275-290` axios 无 AbortSignal；无 `req.on('close')`；多轮循环（1364-1373）不检查断开。探针为 axios 桩 + 真实 HTTP 中断，证据支持"不取消"，不支持"费用损失实测"（报告未宣称）。 |
| ST-AUD-009 | 认可 | Medium（保留） | `index.js:37-50`（`connect-src 'self'` 在 44 行）+ `lib/supabase.js:7-26`；生产响应头探针实证。**建议补一句**：`轻量启动.command:112` 以 `NODE_ENV=production` 由 Express 托管 dist，正是本仓文档化的生产路径，故该冲突不是理论场景。 |
| ST-AUD-010 | 认可（部分未独立核验） | Medium（保留） | 代码链成立：`apiClient.js:29-35` 云令牌优先；`auth.js:107-113` 需后端双变量才进云模式。**未独立核验**：`auth-mode-config.json` 的"前端已配云/后端未配"结论来自读 `.env`，本轮禁读 `.env`，无法复核；须标明该结论依赖脱敏产物而非可复查的源码。 |
| ST-AUD-011 | 认可（建议改标签+并入竞态） | Medium（保留，若并入竞态并注明产品边界） | 固定库名 `db.js:9`；账户变化只改身份 `authSlice.js:59-74,149-171`；注册即关联本地汇总 `authSlice.js:108-117,256-272`。README:24/106/109 确认"仅同步画像/统计，正文不上云"，报告**没有凭空加租户承诺**——处理得当。建议把"共享设备隐私/归属"标为产品边界而非越权，并并入 §4-N1 的账户切换竞态（这才是该条真正的技术缺口）。 |
| ST-AUD-012 | 认可（注明非漏洞） | Medium（按缺口口径可留，按漏洞口径为 Low） | `authSlice.js:174-189` + `supabase.js:23`（detectSessionInUrl:false）+ `Auth.jsx:22,72-105`（无 recovery 会话/updateUser）。属功能闭环缺失，非可利用漏洞，报告标题"密码恢复流程缺后半段"恰当。 |
| ST-AUD-013 | 认可（轻微高估） | 建议 Low-Medium | `authSlice.js:256-272` 不检查 upsert 返回 error 就写 lastSyncAt；对照 `:239-243` 有检查。**建议并入 §4-N2**（`manualSync` 失败仍弹"同步完成 ✅"，`Settings.jsx:1033-1043` + `authSlice.js:277-280`），两者是同一"同步失败被显示为成功"家族，合并后 Medium 更站得住。 |
| ST-AUD-014 | **需修正（等级口径）** | 建议标"组件级 High / 项目可利用性未定"，不计入项目 High 计数（或降 Medium） | 版本经锁文件逐条核实一致（axios 1.17.0、morgan 1.11.0、qs 6.15.2、express 4.22.2、react-router(-dom) 6.30.4、vite 5.4.21、vitest 2.1.9、postcss 8.5.15、esbuild 0.21.5、form-data 4.0.5、ip-address 10.2.0、body-parser 1.20.5）；生产过滤计数（前端 2 Moderate、后端 7 = High 3/Moderate 4、根 0）与 `npm-audit-prod-*.json` 一致。问题只在**总表把组件级 High 与项目级 High 同列**，使"High 8"虚高；且 axios 十条多为需前置原型污染链的 gadget，报告已自述未证明链成立。建议单列"依赖卫生"分组，或等级列写"组件 High（项目未定）"。 |
| ST-AUD-015 | 认可 | Medium（保留，偏 Low） | Vitest/coverage-v8 2.1.9 Critical 为传播等级；`.github/workflows/verify.yml:31-41` 确无依赖/秘密检查。报告对"两条 Critical ≠ 两个 RCE、≠ 生产 Critical"的说明与任务要求一致。建议明确并入 §4-N9（RLS/schema drift 无 CI 校验）。 |
| ST-AUD-016 | 认可（可补 Windows 细节） | Medium（保留） | `start.command:61-67`、`快速启动.command:39-48`、`停止服务.command:15-25` 均 `lsof -ti :PORT` + `kill -9`；`start.bat:66-67` `netstat…findstr` + `taskkill /F`。报告"未限制 LISTEN、可能波及连到该端口的客户端"经复核成立；`轻量启动.command:81` 的 `-sTCP:LISTEN` + `轻量停止.command:22-46` 的 PID/cwd 校验确可复用（报告说法准确）。**补充**：Windows 的 `findstr ":3001.*LISTENING"` 会连带匹配 `:30010` 等前缀端口。 |
| ST-AUD-017 | 认可（建议加两条验收） | Medium（保留） | 918 项 = 前端 751 + 后端 167 ✓；覆盖率引用 authSlice 19.84%（报告写 19.83，四舍五入误差）、plannerSlice 19.57%、capacityMonitor 0% ✓。建议新增验收：①CI 增加生产依赖审计/秘密扫描；②RLS 策略与 schema drift 的部署校验（见 N9）。 |
| ST-AUD-018 | 认可 | High（保留） | `flashcardSlice.js:603-612`（仅内存+localStorage）、`dismissUndo:625` 无 DB 删除；重载优先非空 IndexedDB `flashcardSlice.js:633`、`notesSlice.js:109`；UI 入口 `Notes.jsx:523-543`、`Flashcards.jsx:122-133`；探针 DEFECT_REPRODUCED。报告"不能拿另一个正确调 db.delete 的 action 当证据"的自我约束正确（`notesSlice.js:59-64` 有 db.delete 但不在该 UI 路径）。 |
| ST-AUD-019 | 认可（建议在等级旁标注故障前提） | High（保留） | `notesSlice.js:43-57`（`db.notes.update` fire-and-forget、无返回值）；`Notes.jsx:270-289` 调用同步 action 后无条件 `setLastSaved/hasUnsavedChanges=false`；探针证明重载读回旧标题。报告"localStorage 新正文可能仍在，不应宣称所有副本永久消失"的措辞准确、克制，予以肯定。 |
| ST-AUD-020 | 认可（需收窄一句表述） | High（保留） | 失败给半分 `examPaperSlice.js:357-373`；仍写 graded/错题/掌握度/成就/云同步 `:382-400`；外层 catch 也置 graded `:403-406`；成功分支不校验索引/完备性/上下界 `:343-355`；探针 DEFECT_REPRODUCED。**需收窄**：报告称"半分明确标了参考分，不是隐藏评分来源"——该标记只存在于试卷结果页（`ExamResult.jsx:285-303` `isReferenceScore`）；回写的错题记录**没有**任何参考分标记，且带 `confidence:1.0`、`reviewed:true`（`wrongAnswerSlice.js:228,236`），`explanation` 取自题目而非"AI 不可用"说明（`:213`）。应改为："结果页标注了参考分；但派生错题以全置信度、已复习状态入库，标记在派生链路丢失。"这实际上**加重**了该项而非减轻。 |
| ST-AUD-021 | 认可 | Medium（保留，条件型） | `index.js:232-256`（非 production 透传 message 且附 stack）+ `utils/errorResponse.js:13-17`；默认回环 + `STUDYTRACE_HOST` 可扩大（`index.js:32,277-281`）；`轻量启动.command:112` 走 production，主路径安全。 |

**汇总口径修正后建议**：项目级 High 5（001、002、018、019、020；003 若视为灾难恢复项可算第 6）；Medium 约 8–10；Low 3–5；无项目级 Critical（与报告一致）。

---

## 3. 需修改原报告的精确措辞、误报与重复项

**3.1（必改）ST-AUD-006 影响句**：删除"连接一直等待/请求悬挂"，改为"**请求在 180s 内无响应，随后由 connect-timeout 兜底返回 503；本轮仅观测 200ms 窗口，180s 处行为未实测**"。

**3.2（必改）ST-AUD-003 证据句**：删除"导出函数本身不 await 各模块 loader"的绝对表述，改为"UI 导出前调用 `prepareDataExport()`（`Settings.jsx:504-507`），但其 loader 清单（`appSlice.js:225-232`）未含 planner/examPapers/BKT/path；且这些表不在 `exportAllData` 的 schema 中，属'字段缺失'而非'未加载为空数组'。"同时把缺失表**完整列出**。

**3.3（必改）ST-AUD-002 证据引用**：`storage.js:155-158 loadData` → 改为真实重载路径 `notesSlice.js:104-121`、`flashcardSlice.js:628-645`（结论不变）。

**3.4（必改）ST-AUD-004 状态/等级**：标注"当前无应用调用方（全仓仅定义与审计探针引用）"，等级 High → Low（潜在）。

**3.5（必改）ST-AUD-014 等级列**：改为"组件级 High（项目可利用性未定）"，并从项目 High 计数中剔除；否则"High 8"把依赖卫生与已确认数据丢失问题混计——这正是任务所禁止的口径混算。

**3.6（必改）ST-AUD-007 删"权限"**：`/api/ai/health?probe=1` 已在 `requireAuth` 之后（`index.js:161`），保留"独立限流/进行中去重"即可；并补 `ai.js:1156` 直连实例。

**3.7（应改）行号漂移**（工作树已被并发修改）：`index.js` 191-197→**202-205**；40-49→**37-50**；230-255→**232-256**；`appSlice.js` 380-433→**380-435**；`notesSlice.js` 106-112→**109**；`flashcardSlice.js` 630-636→**633**；`authSlice.js` 180-182→**174-189**。建议报告统一改为"文件 + 函数名 + 行号"三重锚点。

**3.8（建议）ST-AUD-011 标签**：把"Medium 缺口"明确降格为"产品/隐私边界（非越权）"，并把 `authSlice.js:161-170,286-290` 的竞态写入正文（见 N1）。

**3.9（建议）等级微调**：ST-AUD-012（非漏洞，功能缺口）、ST-AUD-013（并 N2 后再定 Medium）、ST-AUD-008（无实测成本损失）可注明"整改优先级≠安全等级"。

**3.10 无重复计数**：21 个 ID 之间未见把"包记录/公告/代码缺口"重复计入；`brace-expansion` 跨前端/后端只算 1 个包名，38 条 URL 去重正确。005 与 002/004 分属"用户主动清理/导入/保存适配层"三条独立入口，不构成重复。**唯一需注意**：004 与 002 的根因同属"双副本 + 非事务写"，报告已用不同入口区分，但 004 在降级后应与 002 合并到同一修复任务里，避免两次改造 `storage.js`。

---

## 4. 新增遗漏（仅证据充分项）

### confirmed（代码路径明确，未做端到端复现）

**N1（属缺口，建议并入 ST-AUD-011，等级 Medium）账户切换竞态**
`triggerDebouncedSync` 只存定时器，回调执行时才读当前 `supabaseUser`（`authSlice.js:286-291`）并 `buildCloudPayload(get)`（`:230-251,299-334`）；`pullFromCloud` 完成网络往返后也不校验账户是否已切换（`:197-224`，`applyCloudData` 直接 set）。触发：A 登录 → 触发同步去抖 → 2s 内切到 B（或迟到的 A 拉取在切到 B 后返回）→ A/混合状态被 upsert 到 B 的 `profiles`，或 A 的云数据被写入本地。独立审查已按"高"记录，**主报告只在验收句里含糊提到"迟到的云请求"，未描述该缺口**。

**N2（建议并入 ST-AUD-013）手动同步失败仍报成功**
`manualSync` = `await pushToCloud(); await pullFromCloud()`（`authSlice.js:277-280`），二者都把错误吞进 `syncStatus`、**从不抛异常**；UI `Settings.jsx:1033-1043` 因此总是 `toast.success('同步完成 ✅')`，且上传失败后仍继续拉取，旧云值可能覆盖本地修改。触发：云已配置 + 断网/RLS 拒绝/冲突。

**N3（建议并入 ST-AUD-007，Low-Medium）`/api/ai/health?probe=1` 无限流、无进行中去重**
`ai.js:1607-1633`（缓存未命中即 `keyPool.acquire(15000)` + 直连上游，绕过 `aiSemaphore`）、`:1661-1663`；限流名单 `index.js:162-179` 不含 `/ai/health`。触发：已认证客户端在缓存失效/并发冷启动时反复探测，产生上游调用与费用。

**N4（Low）JWT 校验缓存不校验 exp/吊销**
`auth.js:18,67-88`：按原始 JWT 字符串缓存固定 5 分钟，不解析 `exp`，Supabase 侧登出/吊销后令牌仍可被接受最长 5 分钟。触发：云模式 + 用户登出或令牌过期。

**N5（建议并入 ST-AUD-005）"重置了又没重置"的不一致**
`clearAllCache` 把 theme/fontSize/autoSaveInterval 等重置为默认（`appSlice.js:393-394`），而 `clearAllData` 刻意保留 `CONFIG_KEYS`（`storage.js:293-298`）→ 界面显示已重置、刷新后偏好恢复；同时 `clearAllCache` 未重置内存中的 `wrongAnswers`/`examPapers`（`appSlice.js:383-433`），其 localStorage 副本已删而内存仍在，任一后续写入即可让旧数据在新一轮加载中复活。

**N6（Low）`/api/ai/health?probe=1` 之外的 `admin/diagnostics` 权限等同**（见 ST-AUD-001 补强）：`index.js:166` 仅 requireAuth，云模式下"任意已认证用户"可读服务端 env/版本/内存。

### candidate（需浏览器/端到端验证，勿按 confirmed 处理）

**N7 `Auth.jsx` 的 `returnTo` 未做白名单**（`Auth.jsx:35-36`，`navigate(returnTo)`；`react-router` 6.30.4 命中 GHSA-wrjc-x8rr-h8h6 `<7.18.0`）。独立审查记录称本地探针下跨域/危险 scheme 触发 history 安全错误而非跳转，故**只能作为候选**；建议独立成条并附一条浏览器用例，修复只需 `returnTo.startsWith('/') && !returnTo.startsWith('//')`。

**N8 `applyCloudData` 无法用空值覆盖本地**（`authSlice.js:344-415`：`data.name || local.name`、`Object.keys(...).length > 0` 守卫）。触发：A 端清空统计/目标 → B 端仍保留旧值。是否算缺口取决于"云端优先"的合并语义，需产品确认。

**N9 CI 无 RLS/schema drift 校验**（`.github/workflows/verify.yml:31-41` 无 Supabase 步骤；`docs/supabase-schema.sql:108-142` 已有自检清单但需人工执行）。当前只在报告"风险或不确定性"里提及，建议升为 ST-AUD-017 的显式验收项。

**N10（Low，可选）local-notes 的 check-then-act TOCTOU**：`local-notes.js:232-234`（exists→write→rename）、`:266-271`（exists→read）、`:314-317`（exists→unlink）之间可被本地写权限者换入符号链接。需本地文件系统敌手，价值低，仅建议记为剩余风险。

---

## 5. 修复优先序与验收证据评估

**优先序基本正确**（数据保护/权限 → 请求边界 → 云账户 → 工具链），建议三处调整：
1. 把 **004 降级后并入 002 的同一改造**（`storage.js` 双副本/事务模型一次改完），避免两轮返工；
2. **N1/N2 必须在"第三批 云账户契约"之前**——它们是现有用户可达的数据串号路径，优先级高于 CSP/密码恢复；
3. **014 的依赖更新不要与 001/002 抢第一批**：组件级公告多数需要前置链，先做"可升级性验证 + 记录例外"即可。

**验收证据充分性评估**：
- 充分：002/003/004（事务回滚 + 故障注入 + 空库恢复逐表比对）、018（删→刷新不存在/撤销→存在）、019（注入 DB 失败禁止"已保存"）、020（超时/401/漏题/越界后错题与掌握度不得变）、016（虚构占位进程存活）、009（生产构建登录/刷新/同步 + 其他外域仍被阻止）、001（两个真实隔离测试账户 403/404 + 本地配对模式单独验收）。
- 需补强：①**002 的回归断言必须打在真实重载路径**（`loadNotesFromDB`/`loadFlashcardsFromDB`），不能再用探针用的 `loadData`；②**006 需补 180s 兜底断言**（畸形请求最终返回 4xx/5xx 而非无响应，并且不产生 unhandledRejection）；③**014 的"不再出现未处理告警"应允许"记录可达性例外"**（明细文档已写，主报告未写，应统一）；④**007 需覆盖 `ai.js:1156` 与 `?probe=1`**，并把"queue=0 时第二请求 429"作为断言；⑤**N1/N2 需新增账户切换与时序断言**。
- 合格但不充分：017（覆盖率阈值只能辅助，报告已自我声明；但缺"负向断言门禁"的具体清单，建议直接引用本轮 6 个探针转为否定断言）。

---

## 6. 未核验项（明确声明）

1. `auth-mode-config.json` 中"前端已配云、后端未配云"的结论源自 `.env`，本轮禁读 `.env`，**未独立核验**。
2. 线上 Supabase RLS/grants/匿名注册、反向代理、TLS、实际网络暴露、`STUDYTRACE_HOST` 的部署覆盖：**均未核验**（报告同此声明，正确）。
3. 探针未重跑，所有"已复现"以磁盘上的证据文件与源码一致性为准：`backend-probes.json`、`async-input.json`、`data-storage-probe.result.json`、`data-integrity-probe.result.json` 与源码逐条吻合；`async-crash.json` 的 `monitoredUncaught: null` 支持"未崩溃"结论。
4. 180s 超时兜底、浏览器 CSP 实际拦截、`returnTo` 实际跳转行为、真实 Supabase 双账户：**未实测**，均已按 candidate/未核验标注。
5. 488 项之外的文件清点数字（428 文件、191 源文件、912 blob 等）未逐项复核；`npm audit` 未重跑（仅核对锁文件版本与证据 JSON 的一致性）。

**结论**：报告可作为整改基线，但须先完成 §3 的 6 项必改（003/004/006/007/014 措辞与等级、002 证据引用），并把 §4 的 N1/N2 收编到 ST-AUD-011/013 后再进入修复批次；§4 其余条目按 confirmed/candidate 分别登记，不得混入已确认高危清单。


---

## 最终稿收口核对（第二轮）

调用方式：Claude CLI 只读 Read 工具，比较最终报告与上一轮完整意见；请求模型名 `claude-sonnet-5`，运行时 DeepSeek API base URL 仍为已配置端点。CLI usage telemetry 标注 `firstParty`，端点归属以运行环境和 DeepSeek 映射文档为依据。

**判定：ACCEPT**

**六项必改逐项核对（括号为报告内位置）**

| 项 | 结果 |
|---|---|
| ST-AUD-002 证据改真实 loader | 已改：改引 `notesSlice.js:104-121`、`flashcardSlice.js:628-645`，并明示 `loadData` 应用内无调用方（L77） |
| ST-AUD-003 预加载范围与缺失表 | 已改：写明先 `await prepareDataExport()`、预加载 7 类仍漏 planner/examPapers/BKT/path，缺失表完整列出，措辞改为"schema 缺字段"而非"loader 未等待"（L84-85） |
| ST-AUD-004 无调用方 + 降 Low | 已改：标题"未使用的…helper"，状态"当前应用无调用方"，等级 Low，并在批次说明重申（L42、L91、L220） |
| ST-AUD-006 非无限悬挂 + 180 秒未实测 | 已改：表内"最长无响应至超时兜底"，正文"不是无限悬挂"、注明 180 秒边界未端到端验证（L44、L103-104） |
| ST-AUD-007 三处 | 已改：补 `ai.js:1156` 错题重试；写明 health probe 在 `index.js:161` 的 requireAuth 之后；明确"不是认证缺失"，只留限流/去重（L109-111） |
| ST-AUD-014 组件级与项目级分离 | 已改：表内"Medium（组件 High）"，总述、计数、等级口径三处均声明剔除组件等级（L11、L52、L64、L150） |

新增三项也已就位：账户切换同步竞态 ST-AUD-022（L60、196-200）、过期 JWT 缓存 ST-AUD-023（L61、202-206）、诊断信息范围 ST-AUD-024，且明确"不返回完整环境变量或凭据"（L62、208-212）。

**仍未改对的具体项（六项必改 + 三项新增范围内）：无。**

**项目级计数核对**

- 逐行重算：High 5 = 001/002/018/019/020；Medium 15 = 003/005/007–017/021/022；Low 4 = 004/006/023/024；合计 24。
- 与 L64 声明一致，014（组件 High）、015（组件 Critical）均未计入项目等级；无 ID 重复、无跨条重复计数（011 与 022 已显式分列并交叉引用）。
- 批次覆盖完整：批一 8 项 + 批二 6 项 + 批三 5 项 + 批四 4 项 + 步骤 5（004）1 项 = 24，无孤儿条目。**结果：自洽。**

**最终注意事项（≤5）**

1. 行号口径仍不统一：ST-AUD-001 引 `index.js:191-197`，而 007/024 已用漂移后的 161/166；按复核记录该处应为 202-205。ST-AUD-012 的 `authSlice.js:180-182` 同样未采用 174-189。本轮禁读源码，无法判定现值——建议统一改，或在方法节声明"行号以基线时刻磁盘内容为准"。
2. ST-AUD-023 只覆盖 `exp`，未含复核 N4 同时指出的登出/吊销场景，验收也只有三种过期边界；建议补一句吊销，或明示超出范围。
3. ST-AUD-002 验收写"刷新重载"但未点名 `loadNotesFromDB`/`loadFlashcardsFromDB`，且证据句仍出现"loadData 重载"（L79）；建议验收处点名，避免回归断言落在已死 helper 上。
4. Medium 一档 15 项横跨"用户可达缺陷"（013、022）与"依赖卫生"（014、015）；批次顺序已作缓冲，但不要把 Medium 当作整改排序使用。
5. 011 与 022 同属共享浏览器切换账户议题，004 已并入 002；落地时建议把 011+022 合成一个工作项，避免对 `authSlice` 同步逻辑二次改造。
