# StudyTrace 执行报告（P0 全量 + P1 全部）· 2026-11-08

基线 da806e0。本轮 42 个本地提交（含 10 个 merge），180 文件，+10836/−672。未 push、未打 tag、未发布 release、未触碰 vault_puzzle/。
本地 main 相对 origin/main 领先 129 个提交（其中 87 个是本轮之前既有，42 个为本轮）。

## 一、P0（六项 + 补项）

| 任务 | 状态 | commit |
|---|---|---|
| ST-P0-01 passageText 全链路 | 已完成 | a4c5c7b |
| ST-P0-02 重评得分点稳定对齐 | 已完成 | 46e1468 |
| ST-P0-03 分数舍入与正误一致 | 已完成 | bc80a3c |
| ST-P0-04 BKT 掌握度（slice 层） | 已完成 | 7575f41 |
| ST-P0-05 密码重置闭环 | **部分闭合**（真实邮件未验收） | 8e7e047 |
| ST-P0-06 云授权边界与认证韧性 | 已完成 | ac770ed |
| ST-P0-04b BKT 主链路接通 | 已完成 | 53a28f6 |
| 正确性阈值统一 80% | 已完成 | fa144e7 |
| 云管理员 allowlist + JWT 60s | 已完成 | 2253ad7 |
| allowlist 非法配置一次性告警（仅数量） | 已完成 | 28b74e2 |

## 二、P1

| 任务 | 状态 | commit |
|---|---|---|
| ST-P1-01 安装与启动 | 已完成 | ce95a7a |
| ST-P1-02 版本单一来源 | 已完成 | 0060203 |
| 本地版本号 1.1.0 | 已完成（未打 tag） | 475f599 |
| ST-P1-03 本地 verify 与 CI 同源 | 已完成（CI 未运行） | 1292aba |
| ST-P1-04 移动端导航与错误恢复 | 已完成 | 2f6b96d |
| ST-P1-04b 移动端更多面板账户区 | 已完成 | 25c521c |
| ST-P1-05 可访问性专项 | 已完成（人工走查有限） | aede68d |
| ST-P1-06 视觉与交互一致性 | 已完成 | 930e2f5 |
| ST-P1-07 E2E 与前端 flake | 已完成（部分仅降概率） | 8887d9e |

Lead 合并后修复：a11y/tokenGuards 静态断言按候选根解析（cwd 依赖）、secretScan 自测 PEM 样本改拼接、E2E 通知开关精确匹配、视觉截图用字体/帧收敛替代固定 sleep（317b973 / a9c82a7 / 4724406）。

## 三、最终门禁实测（本地 main，本轮重跑）

`npm run verify` → **11 个门禁全绿**

| 门禁 | 实际结果 |
|---|---|
| 前端 lint / typecheck | exit 0 / exit 0 |
| 前端测试 | **109 文件 / 1183 用例** |
| 前端覆盖率 | **lines 51.37%**（门槛 45） |
| 后端 lint / node --check | 0 error / 通过 |
| 后端测试 | **396 / 396** |
| production build | 成功 |
| Chromium E2E | **22 通过 + 4 跳过**（跳过为视觉截图取证工具，需显式开启） |
| build-smoke / runtime-smoke | 通过 |
| 依赖审计 | 三棵树 high=0 critical=0（moderate 0/2/0） |
| 秘密扫描 | 473 个受控文件，零命中 |

## 四、ST-P1-07 flake 结论（区分「已稳定」与「降低概率」）

已稳定的结构性根因：
1) playwright.config 写死 3337/3338 → 并发实例必撞端口；改为系统分配（listen(0)）+ 端口文件。
2) 两实例共用 test-results / .playwright-artifacts-* → 互删 trace；改为独占用 outputDir。
3) **真实产品缺陷**：Review.jsx 渲染顺序错，加载期间先闪「今天的复习已经完成」空态；已把加载/错误态排到空态之前（用户可见行为变化，待楠确认接受）。
4) password-recovery 的 waitForTimeout(1500) 固定 sleep → 改等「云服务未配置」终态。
5) 视觉截图工具原本也有固定 sleep → 改为字体就绪 + 双帧收敛。

实测：前端全量 3 次压测（10 个 busy-loop 抢 CPU）全绿；core-workflows 连跑 5 次全绿；完整 E2E 连跑 3 次全绿；两个实例并发 4 次全绿。

未证明稳定：answer-sheet 用例在高负载下仍可能贴 5s 线（修复前也只观察到 1 次失败）。仍依赖「识别结果确认」在 5s 内出现，未放宽断言。

## 五、未验证项（一律不写通过）
- 真实 Supabase：邮件投递、recovery token 兑换、线上 RLS（清单见 docs/Supabase-RLS与邮件验收清单.md，**未执行**）
- 真实 DeepSeek 上游
- GitHub Actions：远端无 .github/workflows（404），runs=0，从未运行
- Windows 实机（.bat 仅静态校验）
- 真实浏览器键盘走查、屏幕阅读器、深色对比度、真机触屏尺寸
- 浏览器内真实 Worker 运行路径
- 真实 Supabase 登录态下的移动账户区渲染（e2e 无凭据，仅 jsdom 覆盖）

## 六、待楠决策
1. 是否接受 Review.jsx 渲染顺序修复带来的用户可见变化（加载中不再显示空态）
2. 是否把 answer-sheet 的 5s 等待改为显式「扫描完成」状态锚点
3. 48 张视觉截图（约 4MB）是否入库；若不入库需补 .gitignore 并改为按需生成
4. 视觉一致性剩余三项（统一卡片阴影、消 46 条 !important、FeedbackBanner 全量接入、Button 组件 API）是否立项
5. push 批准（前置：真实邮件 7 步 + 线上 RLS 核验由楠执行）

## 七、回退
单任务 revert（各 commit 见上）；整轮回退 `git reset --hard da806e0`（仅本地）。
注意成组回退：8e7e047（含 supabase.js）、2f6b96d（含 navigation.js）、aede68d（含 useModalA11y + axe 依赖不变）、25c521c（含 accountStatus.js）、475f599（含 lockfile）、8887d9e（含 e2e 运行时与 Review.jsx）。
