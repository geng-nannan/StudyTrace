核对完成，证据链已闭合。以下是独立核对报告。

---

# StudyTrace 非云空间缺口报告 · 独立核对（只读复核）

宝宝，我按只读方式（Read/Glob/Grep）把 `缺口报告-初审.md` 的 N01–N18 逐条对回当前工作区源码（含未提交修改），并额外做了机制反查。**未运行任何测试/构建**，未读 .env/.auth-token/密钥/笔记正文，未纳入云空间、云账户、Supabase 相关任何内容。

## 【结论】

- **18 条中：14 条确认、4 条部分确认（N07/N10/N13/N15）、0 条误报**。无一条需要整体推翻；"未发现足以认定 P0"的判断我认同。
- 三个需要改写证据强度的点：**N13** 前端防线比报告描述更强（建议降为 P3）；**N15** "对象可 500"不成立（对象因 `.length` 为 undefined 被静默跳过，只有字符串会 500）；**N10** 的"批量删除"子句当前无页面入口，属潜在项。
- 探针口径有出入：报告称 4 条探针通过，`audit-probes.log:10-13` 也记录 4 passed（22:07:25），但你给我的是"2 条通过（搜索、摘要）"。**N01删边、N03坏JSON 两条探针的通过状态我无法独立确认**——好在这两条我都能从源码直接证实行为。
- 最重要遗漏：统计数据（热力图/每日目标/番茄钟）**写入只进 localStorage、加载却读/覆盖 IndexedDB**，刷新会静默回退；以及**考试编辑/删除不落库**（Planner 可达）。见补充项 S1/S2。

## 重点五项复核（你点名的）

| 重点 | 结论 |
|---|---|
| 前端评分防线 | 真实存在且比报告写的强：`examPaperSlice.js:68-93` 校验题号在卷/重复/漏题/分数为有限数且在 0..max；`431-445` 用 `=== true` 收敛 isCorrect；`459-511` grading_error 不写回错题/掌握度；`571-576` 回写受 `isConfirmedGradingResult` 门控。残留缺口仅是"后端先修饰后返回"（`ai.js:2024-2034`），影响面小 |
| saveDataSync 是否落库 | **不落库**。`storage.js:255-263` 只写 localStorage；真正落 IndexedDB 的是异步 `saveData`（`205-210` 带事务）。很多 slice 用 saveDataSync 当"持久化"，但对应 loader 优先读 DB → 两套数据源打架（这是 N01 的根因，报告没点破这层） |
| 图谱当前入口 | `/graph` 已重定向到 `/adaptive-path`（`App.jsx:133`）；活入口=AdaptivePath 页 + AI 图谱生成器（`AdaptivePath.jsx:378`，其 `addGraphNode/addGraphLink` **是落库的**）+ 错题详情"创建知识点"（`WrongAnswerDetail.jsx:136-146`）+ 全局搜索点节点（`Layout.jsx:142`）。删边/快照/undo/redo/reset 全仓无 UI 调用，与报告补充一致 |
| Review 异步时序 | 竞态成立：`Review.jsx:66-85` 首次渲染就恢复会话，此时路由 loader（`useEnsureSliceLoaded.js:17-27` 不阻塞渲染）与 `loadDueWrongAnswersFromDB` 都未完成；`113-126` 一旦有队列就 create+`initializedRef` 锁定。带 `sessionId` 硬刷新时 validSourceIds 为空集，`restoreSession` 会把 items 全部过滤掉并锁定空会话（比报告描述更严重一档） |
| 笔记离开保存 | 确认：1s 防抖（`Notes.jsx:277-310`），关闭/Esc/切笔记/切路由都只清 timer 不 flush（`304-309`、`395-398`、`598-605`），全仓无 beforeunload；新笔记不自动保存（`280` 注释明示） |

## 核对表（N01–N18）

| ID | 判定 | 我核到的证据与理由（修正点） |
|---|---|---|
| N01 | ✅确认 | `knowledgeSlice.js:76-91` update/deleteGraphLink 无 db 调用；`92-118` updateGraphFromAnalysis/setGraphData/resetGraph 无 db；`207-230` undo/redo 无 db；`239-245` loadSnapshot 无 db；`59-66` deleteGraphNode 只删节点表、**不修边表**；`266-289` loadGraphFromDB 优先 DB→刷新回旧结构。反证：可经 UI 到达的 add/update 节点与 addGraphLink（`49/56/72`）都落库，所以影响面按"潜在"计正确 |
| N02 | ✅确认 | `saveSnapshot:232-237` 内存切 20 条、`db.graphSnapshots.put` 只增不清理；`deleteSnapshot:247-250` 不删 DB；`loadGraphFromDB:270,277` DB 非空即采信→被删快照复活、可能超 20 条 |
| N03 | ✅确认 | `migration.js:250-253` 解析异常只 push errors；`273-291` 特殊合并同理；`304-308` 只有写库失败才 `success=false`；`313-317` success 即写标记；`158-160/169-171` 标记后永久跳过。探针通过状态存疑（见结论），但行为源码可证 |
| N04 | ✅确认 | `migration.js:294-310` 逐表 bulkAdd/bulkPut，无全表事务；失败表之外已写的表保留（部分迁移）；`318-320` 失败不置标记、LS 保留。报告"不能称必然永久丢失"的限定准确 |
| N05 | ✅确认 | `appSlice.js:170-173` loaded 直接返回 cache；全仓 `dashboardSummary` 只有 `248` 写入、`522`（clearAllCache 全清）重置，业务 slice 无失效；`useStore.js:42` 同类 loader 缓存。与你的探针一致 |
| N06 | ✅确认 | `appSlice.js:198-202` 闪卡 limit 10、`204-209` 错题 slice(0,10)；`191-192` 掌握度只看最新 100 节点；`220-223` BKT limit 50；`Dashboard.jsx:108,120-126,139,364-369,406` 用样本长度当总数展示 |
| N07 | ⚠️部分确认 | 竞态与锁定逻辑成立（见重点）；"可误过滤"我加一层：带 sessionId 硬刷新会**锁定空会话**。但"部分队列"是否必然发生依赖真实时序，未实测，维持报告的 I 级 |
| N08 | ✅确认 | `appSlice.js:177-181` UTC 日；`Planner.jsx:154,179,187` UTC 日；`reviewQueue.js:40-60` 本地 setHours（`197` 任务过滤却是 UTC 日）；`analyticsSlice.js:38,52-54,127,135` UTC 日。**加强**：`analyticsSlice.js:113-117` 目标进度用本地 `toDateString`，与 135 行 UTC 混用；UTC 日界下本地同一天可能 streak +2（`55-72`） |
| N09 | ✅确认 | `learningSlice.js:489,495` 返回集无 wrongAnswers；`Layout.jsx:261,315` 文案却承诺搜错题；`271-309` 只渲染三类；**扩展**：reflections/feynman 查了但不渲染，且"没有找到"判定（`307`）只看三类；`App.jsx:13-16` dashboard 只载摘要→冷启动假阴性成立 |
| N10 | ⚠️部分确认 | `wrongAnswerSlice.js:506-510`/`513-518` 先改内存、DB 失败只 warn；`WrongAnswerDetail.jsx:720` 不 await 即 toast+跳转——单条路径确认。**降级**：`batchDeleteWrongAnswers` 全仓无页面调用（WrongAnswers.jsx 无删除入口），批量子句是潜在项 |
| N11 | ✅确认（含产品待定） | `storage.js:233-247` 事务只覆盖"提供的表"；`appSlice.js:16-37` 旧扁平备份按字段映射；`365-414` 未提供字段内存置 `[]`；`Settings.jsx:572` 文案"完整的学习数据"与语义不符。报告"不应称导入没有事务"正确 |
| N12 | ✅确认 | 见重点五项；另：1 秒内切换笔记（`openEdit:507-526` 直接覆盖字段）同样丢挂起编辑 |
| N13 | ⚠️部分确认（建议降 P3） | 后端 `ai.js:2016-2021` 仅查数组、`2024-2034` clamp score + `isCorrect ??` 采信、未知题号按位置兜底——属实。但前端防线（题号集合/重复/漏题/有限数/0..max/`===true`/grading_error 不派生）使"污染成绩"路径基本被堵，残留为"无法察觉原始非法值"，建议降级 |
| N14 | ✅确认 | `ai.js:1926-1949` 只查 questions 为数组，字段全补全，无题数/唯一题号/非空/选项校验；`examPaperSlice.js:277-298` 只查存在性后 reduce 入库。补：questions 非数组会走 catch 报错，静默的是"数组内残缺/数量不符" |
| N15 | ⚠️部分确认 | 字符串会 500 属实（`local-notes.js:78-81` `.map`，且 `239-247` 在 try 之外）；**修正**：真值对象因 `.length` 为 undefined 不进 `.map`，不 500、被静默丢弃；PUT 归一为空数组（`288-289`）属实，契约不一致成立 |
| N16 | ✅确认 | `reviewSession.js:7-41` 纯 sessionStorage + 24h TTL；`docs/PRODUCT.md:52` 已披露"关闭标签页不保证恢复"。事实与文档一致，维持"非未告知缺陷" |
| N17 | ✅确认 | `frontend/package.json` 无 playwright/cypress、无 e2e script；`vitest.config.ts` jsdom；`verify.yml:33-88` 有 CI 与运行时 smoke（启动+托管+401），但无浏览器端到端链路。CI"已过时"的排除也核实无误 |
| N18 | ✅确认 | `ConfirmDialog.jsx:9-22` window 级 Enter 直接 onConfirm、无焦点管理；`26-63` 无 role/aria-modal；全仓 grep `aria-modal|role="dialog"` 零命中，属系统性问题 |

## 补充项（新发现，均有具体证据，≤5）

| # | 级别 | 缺口 | 证据 |
|---|---|---|---|
| S1 | P1 | **统计数据写入不落库、加载却被 DB 覆盖**：热力图（`_recordStudyActivity` 只 saveDataSync）、每日目标（`setDailyGoals` 只 saveDataSync）、番茄钟（只 saveDataSync）在 `loadAnalyticsFromDB` 里却优先/唯读 IDB（`studyDays`/`goals` 除迁移外无运行时写入者；`db.pomodoroSessions` 根本不是表→恒置 `[]`）。触发：studyDays/goals 非空（迁移过的老用户）时打开分析页，热力图/目标回退到迁移快照；番茄钟统计刷新即清零（今日番茄数、专注分钟归零，10/50/100 番茄成就跨刷新不累计） | `analyticsSlice.js:37-47,105-110,153-165,187-198`；`migration.js:45-46,78,206`；`db.js` 无 pomodoro 表；`storage.js:60-61` |
| S2 | P1 | **考试编辑/删除不落 IndexedDB**：`updateExam/deleteExam` 只改内存+localStorage，无 `db.exams` 写；而 `loadLearningFromDB` 优先读 DB（addExam 已把旧记录写进去）→ 改考试日期/名称刷新回退，删考试刷新复活。可达路径：`Planner.jsx:227,236` | `learningSlice.js:438-450` vs `568-576`；`Planner.jsx:84-86,227,236` |
| S3 | P1/P2 | **"创建知识点"ID 断链**：详情页生成 `kp-<ts>` 并塞进 `knowledgePointIds`，但 `addGraphNode` 忽略传入 id、用计数器 id 建节点 → 错题的 knowledgePointIds 指向不存在的节点（图谱关联/薄弱点映射断裂） | `WrongAnswerDetail.jsx:136-146`；`knowledgeSlice.js:43-51` |
| S4 | P2 | **"待复习"三套口径不一致**：首页用 `isWrongAnswerDue`（无 nextReviewDate 即算到期，不要求已订正/答案非空）；复习队列用 `canEnterWrongAnswerReview`（必须 corrected/reviewing 且题干+答案非空）；WrongAnswers 列表用第三种 `getDueWrongAnswerReviews`。结果：新扫描未订正的错题计入首页"待复习 N 项"，却不会进入复习队列 | `appSlice.js:204-209`；`wrongAnswerStatus.js:105-149`；`reviewQueue.js:108-151`；`wrongAnswerSlice.js:965-987`；`Dashboard.jsx:108,139,406` |
| S5 | P3 | **读库失败被当作成功**：`loadGraphFromDB` catch 里降级 localStorage 但仍 `return {success:true, source:'fallback'}`，追踪层据此标 `loaded`（失败静默）；且 catch 只回填 nodes/links，快照/标签页/批注不降级。对比 `loadLearningFromDB:581-584` 返回 false——契约不一致 | `knowledgeSlice.js:282-289`；`useStore.js:54-67`；`notesSlice.js:145-152` 同型 |

（未计入的口径差异：`reviewQueue.js:29-36` 的 ROUTE_MAP 指向 `/review/flashcard`、`/exam-paper` 等不存在路由，但全仓仅测试消费该字段，当前无用户可见影响。）

## 建议顺序

1. **落库一致性（新的最先修）**：S2 考试 → S1 统计三件套（同族：统一"业务数据必须双写或单读"策略；`saveDataSync` 降级为纯镜像）。
2. **报告 P1 队列**：N03（迁移错误语义，1 行级修复）→ N12（关闭前 flush + 脏提示）→ N10（删除 await/回滚）→ N05（摘要在写路径失效）。
3. **S3 ID 契约** → N07 Review 加载门控（等 loader/补载完成再建会话）。
4. **S4 口径统一** → N13/N14 评分与出题契约（后端拒绝而非修饰）→ N11 导入语义明确化。
5. 收尾：N01/N02（若保留图谱编辑能力）、N09、N08、N06、S5、N15、N16、N17、N18。

## 未验证边界

- **未运行任何测试/构建**；"verify 全通过（前端785/后端188）"为你的陈述，我未复跑。
- **探针口径冲突未决**：你说 2 条通过，报告与 `audit-probes.log:10-13` 记录 4 条通过；N01删边、N03坏JSON 的"探针已证"我不背书（但源码可证其行为）。
- 浏览器实测缺失：N07 时序、N12 丢窗口、N18 键盘行为、N08 日界错位、S1 复现步骤均为**源码级推断**，未做真实浏览器/E2E。
- 无真实 AI 调用：N13/N14 的 AI 输出形态推断自代码与 prompt 组织；真实上游行为未知。
- 只读当前工作区（含未提交修改）；不涉及云空间/Supabase/云同步，相关触发点（如 triggerDebouncedSync）一律未纳入。