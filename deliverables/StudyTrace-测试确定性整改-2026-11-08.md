# StudyTrace 测试确定性整改报告 · 2026-11-08（第 5 轮）

当前本地 main：c84ec6b。未 push、未打 tag、未发布。

## 1. 三个红项与修法

| 红项 | commit | 修法 |
|---|---|---|
| ReviewKnowledgeMastery 首项超时 + 「多个已掌握按钮」级联 | 0980b10 | 去掉 findBy* 隐式等待；mock 同步 resolve + act flush 后改用同步 getBy*；afterEach 强制 cleanup + body 清空，级联在结构上不可能 |
| ReviewKnowledgeReady 等待加载态超时 + 级联 | 0980b10 | 受控 deferred 让加载态由测试持有（不 resolve 就永远停在加载态），再由测试 resolve 后断言终态；不依赖任何时长 |
| firstPaintSmoke 的 Notes 20s 超时 | 5396cae | 定量分解：冷 import Notes.jsx ≈818ms，其中 @phosphor-icons/react 桶 ≈744ms；render 27ms、断言 5ms。改为按图标子路径导入（5 个模块），成本从 O(图标总数) 降到 O(引用图标数)，冷 import 降到 478–540ms |
| 全局测试隔离 | 5396cae | setup.js 统一 cleanup + 清残留定时器 + 移除 RTL 残留空节点；守卫自身有 5 例测试（故意残留会被看见/收回） |

## 2. 机制说明（为什么不依赖环境速度）
1. act(async) 等的是微任务排空，不是毫秒；mock 同步 resolve，链上微任务轮次固定。
2. getBy*/queryBy* 是同步查询，查询那一刻 DOM 已确定。
3. 加载态由 deferred 持有：不 resolve 就永远停在加载态，不是「等它出现」。
4. afterEach 在异常路径同样执行，上一条失败不会污染下一条（级联被结构性切断）。
5. Notes 首屏成本与图标总数解耦，慢机器上不再有可被线性放大的常数项。

## 3. 实测（本地 main，全部重跑）

| 场景 | 结果 |
|---|---|
| 三个目标文件 + --coverage 连跑 | 5/5 全绿，每次 3 文件 / 13 用例 |
| npm run verify（连续两次） | 2/2 EXIT=0，11 门禁全绿 |
| 前端测试 | 115 文件 / 1228 用例 |
| 前端覆盖率 | lines 57.44%（门槛 45，未下调） |
| 后端测试 | 406 / 406，cancelled 0 |
| Chromium E2E | 24 passed / 4 skipped |
| 审计 / 秘密扫描 | high=0 critical=0（moderate 0/2/0）/ 483 文件零命中 |
| 压测 | 8–16 个 busy-loop 压满后再跑全量，3× 全绿（load 53.95） |

## 4. 未验证（不得写成通过）
- 验收机器本身未复跑（本机无法复现原超时；本轮证据是「消除时序依赖」的机制 + 压测，不是复现-转绿对照）
- 真实 Supabase：邮件、recovery token 兑换、线上 RLS
- 真实 DeepSeek 上游
- GitHub Actions（远端无 workflow，runs=0）
- Windows 实机、读屏、真实触屏、深色对比度数值

## 5. 剩余风险与建议
1. 仓库仍有 5 处图标桶导入：pages/Dashboard.jsx、pages/WrongAnswerDetail.jsx、components/UserMenu.jsx、components/guidance/NextStepBanner.jsx、components/guidance/HelpMenu.jsx。这些页面各自背着同类冷启动成本，建议单开任务收口（本次未动，避免再引入回归）。
2. firstPaintSmoke 使用 store 桩，桩形状与真实 store 有耦合，store 加字段可能需要同步补桩。
3. 测试隔离守卫覆盖全局 setup，但「某个页面重新引入图标桶」只被 Notes 的静态守卫覆盖，其他页面没有同类守卫。
4. Review 两个测试仍 mock reviewSession/reviewQueue，真实实现与 mock 漂移不会被发现（既有设计取舍）。

## 6. 回退
单任务：0980b10（仅测试文件）/ 5396cae（图标子路径 + 隔离守卫）。整轮：git reset --hard 1faa7f7（仅本地）。