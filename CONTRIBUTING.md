# 贡献指南

感谢你愿意为 StudyTrace 出把力。这个项目对「改动怎么落地」有比较严的规矩，先读完这一页再动手，能省掉大部分返工。

## 动手前先知道的三件事

1. **这是一个单人维护的学习工具**，不是社区驱动的框架。功能取舍以 `docs/PRODUCT.md` 的「非产品目标」为准——番茄钟、成就系统、社交、教务都明确排除在外。提 PR 加这类功能大概率不会被合并。
2. **数据默认不上云**。笔记正文、闪卡、错题、复习记录只存在浏览器 IndexedDB 里，这是产品的核心承诺，不是待优化的技术债。任何把这些数据送到服务端的改动都不会被接受。
3. **本机代理环境有坑**：如果你在 macOS 上跑，访问地址一律用 `127.0.0.1`，不要用 `localhost`（本机代理处理不了）。

## 环境

- Node.js `>=24.0.0`（项目仅在 v24.18.0 + npm 11.16.0 上实测过）
- 三层依赖都要装：`npm run install:all`（根 / `frontend` / `backend`，缺一不可）
- E2E 依赖单独装：`npm run install:e2e`（会多下一个浏览器内核，日常开发不需要）

## 提交前必须跑通的门禁

```bash
npm run verify
```

这一条命令就是 CI 跑的全部内容——本地与 `.github/workflows/verify.yml` **共用同一份门禁清单**（`scripts/verifyAll.mjs` 的 `GATES`）。所以本地绿了，CI 不会因为「两边各写一套」而红。

11 道门禁：

| # | 门禁 | 检查什么 |
|---|------|---------|
| 1 | `frontend-lint-typecheck` | ESLint + 渐进式类型检查 |
| 2 | `backend-lint` | 后端 ESLint |
| 3 | `frontend-coverage` | 前端测试 + 覆盖率门槛（lines ≥ 45） |
| 4 | `frontend-build` | 生产构建 |
| 5 | `e2e` | Playwright 真实浏览器端到端 |
| 6 | `build-smoke` | 构建产物静态检查 |
| 7 | `runtime-smoke` | 真启动服务，验证静态托管与认证接线 |
| 8 | `backend-test` | 后端测试（`node --test`） |
| 9 | `backend-syntax` | 后端语法检查 |
| 10 | `audit` | 生产依赖审计（high/critical 为硬门禁） |
| 11 | `secrets` | 秘密模式扫描 |

跑单道门禁：`node scripts/verifyAll.mjs --only backend-test`
看完整清单：`npm run verify:lists`

**改门禁只能改 `scripts/verifyAll.mjs`**，改完本地与 CI 一起变。两者一致性由 `frontend/src/__tests__/regression/verifyGateParity.test.js` 守着。

## 几条容易踩的纪律

**覆盖率门槛只许上调，不许下调求绿。** 阈值在 `frontend/vitest.config.ts`。出现新的 high/critical 依赖漏洞时，正确做法是升级依赖，不是调高 `--audit-level` 或把失败吞掉。

**新增测试文件后必须同步 `docs/ARCHITECTURE.md` 的测试数字。** 有守卫测试按磁盘实际文件数核对，数字过期会直接红。

**改前端后要 `npm run build`；改后端要重启服务才生效。**

**前端测试用 `npx vitest run`，不要用 `npm test`** —— 后者会进 watch 模式挂住终端。

**图标一律用 `CuteIcon`（lucide 封装），不用 emoji。** 这条有守卫测试。

**新增守卫测试必须双向验证**：当前代码绿 + 故意制造缺陷后红。写完不验证的守卫等于没有守卫——本项目吃过这个亏（一条守卫曾连调三版正则都是假测试，因为 JSX 里 `onClick={() => foo()}` 的 `=>` 会让基于 `>` 的正则误判边界）。

## 提交信息规范

Conventional Commits + 中文描述，scope 写模块：

```
fix(bkt): 掌握度投影到 graphNodes.mastery，修复「知识掌握率」恒为 0%
test(a11y): axe 覆盖 6 → 12 页
feat(sort): 自定义排序真正落库
```

常见 type：`feat` / `fix` / `test` / `refactor` / `docs` / `chore` / `style` / `merge`。

**每个提交要能独立 `git revert`。** 小步提交，别把不相关的改动塞进同一个 commit——回退时才发现拆不开就晚了。

## 缺口台账

`docs/缺口台账-2026-10-04.csv` 记录已知缺口，`npm run ledger` 看统计。

**关闭台账条目前必须找到「关闭判据」对应的那条代码路径或测试。** 看到一处像修了就标已修会栽跟头——2026-11-28 复核时，一份「7 项已修」的结论逐条回源码后只有 3 条能关。

## 报告问题

提 Issue 时请带上：

- 复现步骤（精确到点哪个按钮）
- 期望行为 vs 实际行为
- 浏览器与 Node 版本
- 控制台报错全文（不要截图，文字可搜索）

**安全问题不要开公开 Issue**，见 [SECURITY.md](SECURITY.md)。

## 许可证

本项目采用 MIT 许可证（见 [LICENSE](LICENSE)）。提交 PR 即表示你同意你的贡献按同一许可证授权。
