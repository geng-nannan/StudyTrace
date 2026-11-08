# 跨浏览器验收（2026-11-08）

引擎：Playwright 打包的 chromium / firefox / webkit。均 headless，macOS 本机。
运行方式：`cd e2e && STUDYTRACE_E2E_BROWSER=<engine> node run-playwright.mjs`（同一套 webServer，按引擎串行）。

## 1. 结果矩阵

| 引擎 | 通过 | 跳过 | 失败 | 备注 |
|---|---|---|---|---|
| Chromium | 43 | 4 | 0 | 跳过为 visual-audit 取证 spec（需 STUDYTRACE_VISUAL_AUDIT=1） |
| WebKit | 38 | 9 | 0 | 另有 5 条键盘 Tab 走查用例按引擎能力跳过，原因见 §2 |
| Firefox | 43 | 4 | 0 | 与 Chromium 同集 |

## 2. WebKit 的 Tab 遍历限制（引擎事实，非应用缺陷）

最小复现（与项目代码无关）：三个原生 button，聚焦第一个后连按 3 次 Tab。

| 引擎 | 焦点序列 |
|---|---|
| chromium | `[b, c, BODY]` |
| firefox | `[b, c, c]` |
| webkit | `[BODY, BODY, BODY]` |

结论：Playwright 打包的 WebKit 在无头环境下不会用 Tab 推进焦点。因此 5 条「Tab 走查」用例
（Auth 顺序、移动更多面板圈定、扫描弹窗、错题手动录入、账户区键盘可达）在 WebKit 上
**显式跳过并写明原因**，而不是放宽断言让它假通过。

真机 Safari 的键盘走查仍需人工验证，本报告不宣称 Safari 通过。

## 3. 三引擎都成立的断言（cross-browser-acceptance.spec.js）

| 用例 | 断言 | chromium | firefox | webkit |
|---|---|---|---|---|
| prefers-reduced-motion | 媒体查询生效且全页动画/过渡时长为 0（>0.01s 记违规） | 通过 | 通过 | 通过 |
| 焦点可见 | 键盘聚焦后 outlineStyle≠none 且 outlineWidth>0 | 通过 | 通过 | 通过 |
| 深色对比度 | 真实计算样式算 WCAG 比值，列出低于 4.5:1 的文本 | 通过 | 通过 | 通过 |

## 4. 失败项
无（三引擎 0 失败）。WebKit 的 9 条跳过中 5 条为上述引擎限制、4 条为取证工具。

## 5. 未验证
- **真机 Safari**：WebKit 无头不等于 Safari；键盘与读屏仍需在 macOS Safari 人工验证。
- 真机 Firefox（本机跑的是 Playwright 打包版）。
- Windows 上的任何浏览器。
- 移动端真机浏览器。

## 6. 复现命令

```bash
cd e2e
node run-playwright.mjs                              # chromium
STUDYTRACE_E2E_BROWSER=firefox node run-playwright.mjs
STUDYTRACE_E2E_BROWSER=webkit  node run-playwright.mjs
node run-playwright.mjs tests/cross-browser-acceptance.spec.js   # 单跑三引擎断言
```