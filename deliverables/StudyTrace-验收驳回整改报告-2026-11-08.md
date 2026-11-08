# StudyTrace 验收驳回项修复报告 · 2026-11-08（第 4 轮）

基线 da806e0。当前本地 main：1faa7f7，共 53 个本轮提交，189 文件，+12479/−686。未 push、未打 tag、未发布。

## 0. 上一轮报告的错误（先认账）
1. 「11 个门禁全绿」是本机环境结论，没覆盖验收环境的失败路径：覆盖率门禁在并发共享 coverage/.tmp 下会失败且不打印统计；后端在「永不 settle 的上游 + unref 定时器」下会悬挂并 cancelled 后续用例。该结论不成立。
2. P1-05 可访问性改动引入 7 个页面首屏 TDZ：ExamPapers / ExamTake / Feynman / Planner / Reflections / Flashcards（Notes 无此问题）。这是我方回归。
3. P0-05 的 URL 清理与两个按钮状态闭合确实没做；P0-06 的 adaptive 认证入口确实没挂限流。

## 1. 本轮修复与提交

| 红项 | commit | 修复要点 | 关键证据 |
|---|---|---|---|
| 六页首屏 TDZ | 219c905, fbb5816 | useModalA11y 调用下移到 useState 之后；未改 hook、未 try/catch | 修复前 6 条 smoke 红并给出精确行号（如 ExamPapers.jsx:21:50），修复后 7 条绿 |
| P0-05 URL/状态闭合 | f894447 | recoveryFromUrl 改 state 只读 window.location；消费后 replaceState('/auth')；exitRecovery() 统一闭合重发与返回登录 | 9 例 jsdom（修复前全红）+ 2 例真实浏览器 E2E |
| P0-06 adaptive 限流 + 悬挂 | 209020d | adaptive 挂 authAttemptLimiter 并去掉「无凭证豁免」skip；超时改 Promise.race + 可注入 deadline，去掉 unref | 修复前：无凭证 200 次全 401 零 429；永不响应 fetch 让进程安静退出。修复后后端 406 / cancelled 0 |
| 焦点圈定与 body 归还 | 882df70 | 移动面板改用 useModalA11y；归还前 isRestorableFocusTarget 校验，拒绝 body/disabled/inert/tabindex<0，按 触发元素→fallback→首个可聚焦 回落 | 修复前断言红（contains(activeElement)=false、activeElement 为 body）；修复后真值表 8 例 + Tab 循环 + 归还断言 |
| ErrorBoundary 真实触发/恢复 | 882df70 | 抛错→边界→重试→子树重现；重试仍抛错仍显示边界；DOM 不含路径/堆栈 | 用临时注入泄漏反证断言会变红（已完全回退） |
| 覆盖率门禁确定性 | a6c847f | coverage 目录每次运行独占（mkdtemp）；加 json-summary；门禁通过/失败都打印完整统计并落盘 .verify-artifacts | 失败路径用阈值抬到 99 实测：仍打印 Test Files/Tests/All files |
| E2E 代理与启动 | a6c847f | 配置进程 NO_PROXY/no_proxy、浏览器 launchOptions.proxy.bypass、子进程 loopbackEnv；端口由配置申请真实值写回 env | 死代理 HTTP_PROXY=127.0.0.1:9 下 24 passed / 4 skipped |
| ReviewKnowledgeMastery 超时 | — | 未能复现；隔离 5 次、8 核压满 3 次、全量 3 次全绿；未加 timeout/retry/skip | 需要验收环境失败时的完整 stderr |

## 2. 本轮实测（本地 main，全部重跑）

| 门禁 | 结果 |
|---|---|
| 前端 lint / typecheck | exit 0 / exit 0 |
| 前端测试（连跑 3 次） | 113 文件 / 1220 用例，3× 全绿 |
| 覆盖率门禁（单跑 2 次 + 全量 1 次） | 3/3 exit 0，lines 57.44%（门槛 45），coverage-summary.json 每次产出 |
| 后端测试（连跑 2 次 + 全量 1 次） | 406 / 406，cancelled 0，exit 0（3/3） |
| production build + build-smoke | 通过 |
| runtime-smoke | 通过 |
| Chromium E2E | 24 passed / 4 skipped；死代理环境下同样 24 passed |
| 依赖审计 | 三棵树 high=0 critical=0（moderate 0/2/0） |
| 秘密扫描 | 481 个受控文件，零命中 |
| npm run verify | EXIT=0，11 门禁全绿 |

## 3. 仍未验证（不得写成通过）
- 真实 Supabase：邮件投递、recovery token 兑换、线上 RLS（docs/Supabase-RLS与邮件验收清单.md 未执行）
- 真实 DeepSeek 上游
- GitHub Actions：远端无 .github/workflows（404）、runs=0，从未运行
- Windows 实机
- 读屏（VoiceOver/TalkBack）、真实触屏目标尺寸、深色对比度数值
- ReviewKnowledgeMastery 在验收环境的表现：本机无法复现，标「降低概率，未证明稳定」

## 4. 需楠决策
1. 无凭证请求现在也占 120/min/IP 认证配额（去 skip 后的取舍）；公网多用户部署是否拆成两个独立配额，取决于部署形态
2. Review 用例若在验收环境仍红，请给完整 stderr；否则无法继续定位
3. 视觉截图 48 张（约 4MB）是否入库
4. 视觉剩余四项（统一阴影、消 46 条 !important、FeedbackBanner 全量接入、Button 组件 API）是否立项

## 5. 回退
单任务：219c905 / fbb5816 / f894447 / 209020d / 882df70 / a6c847f 各自 revert；整轮：git reset --hard da806e0（仅本地）。
成组注意：f894447 含 Auth.jsx + 恢复态测试 + e2e config；882df70 含 useModalA11y 与 Layout；a6c847f 含 coverage/e2e 运行时脚本。