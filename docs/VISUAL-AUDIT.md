# 视觉与交互一致性审计（ST-P1-06）

盘点时间：2026-11-08。基线 commit `e9a5eab`，改动在 `fix/st-p1i`。
所有数字都是在本 worktree 里用 grep 实测，不是估计。

---

## 1. 盘点：改动前的实际分布

### 1.1 圆角

| 类名 | 出现次数 | 折算值 |
|---|---|---|
| `rounded-lg` | 321 | 8px |
| `rounded-xl` | 240 | 12px |
| `rounded-full` | 121 | 圆形 |
| `rounded-2xl` | 38 | 16px |
| `rounded-md` | 13 | 6px |

**这不是漂移，是分工**：lg 用于按钮/输入框，xl 用于主卡片，2xl 用于弹窗与页面主面板，
full 用于头像/圆形标记，md 用于小徽标。**结论：圆角不动**，只把它固化成 token 防止继续长出新档位。

### 1.2 阴影

| 类名 | 出现次数 |
|---|---|
| `shadow-sm` | 50 |
| `shadow-lg` | 25 |
| `shadow-xl` | 11 |
| `shadow-2xl` | 11 |
| `shadow-md` | 10 |

**发现漂移**：同一类「卡片」在 Dashboard 用 `shadow-sm`、在 Analytics 用 `shadow-lg`、在
WrongAnswers 用 `shadow-lg`、在弹窗用 `shadow-2xl`/`shadow-xl` 混用。
**本轮处理**：只用 token 固化 sm/md/lg 三档语义；**不批量替换现有卡片阴影**——
那会改变整站观感，属于 §5「大改」范畴，需先给楠看对比（见 §5 建议清单）。

### 1.3 z-index

改动前：`z-10`(7) `z-20`(2) `z-30`(1) `z-40`(4) `z-50`(22) `z-60`(1) `z-[60]`(3)。

**冲突项**：`z-60` 与 `z-[60]` 同时存在（Tailwind 默认没有 60 档，前者实际不生效）；
移动端底部面板与四角编辑器都用 60，弹窗用 50 —— 层级关系靠约定，没有命名。
**本轮处理**：定义 `--st-z-dropdown/overlay/modal/sheet/toast` 五档并登记语义；
守卫测试禁止出现 `z-[9999]` 这类拦截式层级。**未批量替换现有 z 值**（同 §1.2 理由）。

### 1.4 `!important`

| 文件 | 数量 |
|---|---|
| `index.css` | 46 |
| `pages/ClickEffectsDemo.jsx` | 2 |

合计 48。/ index.css 的 46 条里绝大多数是深色模式的 `background-color: ... !important`
（用来压过 Tailwind 工具类），属于既有技术债，删掉需要重做深色方案，不在本任务范围。
**本轮处理**：ClickEffectsDemo 的 2 条改为父选择器限定作用域（+2 特异性即可，无需 `!important`），
总量 48 → 46，并加守卫测试禁止新增。

### 1.5 主按钮内边距

改动前有 **10 种**取值：
`px-3 py-1.5`、`px-3 py-2`、`px-4 py-1.5`、`px-4 py-2`、`px-4 py-2.5`、`px-4 py-3`、
`px-5 py-2`、`px-5 py-2.5`、`px-6 py-2`、`px-6 py-2.5`，外加全宽的 `py-2` / `py-2.5`。

这是最明显的漂移：同样是「主操作按钮」，高度从 28px 到 44px 都有。
**本轮处理**：统一到 **3 档**（对应 `--st-control-h-*`）：

| 档 | 类名 | 用在 |
|---|---|---|
| 小 | `px-4 py-2` | 行内操作、卡片内按钮、空态主按钮 |
| 中 | `px-4 py-2.5` / `px-5 py-2.5` | 页面主操作、表单提交 |
| 全宽 | `py-2.5`（宽度 100%） | 对话框底部主按钮 |

同时把按钮 hover 统一为 `hover:bg-primary/90` —— 发现 Settings 一处用了
`hover:bg-primary-dark`（该色阶在 tailwind.config.js 里根本不存在，等于没有 hover 反馈）。

### 1.6 页面容器宽度

`max-w-xl`(10) `max-w-3xl`(9) `max-w-md`(8) `max-w-2xl`(8) `max-w-lg`(6) `max-w-sm`(4)
`max-w-6xl`(3) `max-w-4xl`(3) `max-w-7xl`(2) `max-w-5xl`(1)。

**结论：不动**。宽度随内容形态变化（列表页宽、单任务页窄）是合理设计，
统一成一个宽度会让 Notes 与 Analytics 变窄、Review 变宽。仅登记现状。

### 1.7 空态 / 加载 / 反馈

| 项 | 改动前现状 |
|---|---|
| 空态 | `GuidedEmptyState` 只覆盖「整页为空」；卡片内的「暂无数据」有 4 处各写各的，字号 text-sm/text-xs、颜色 gray-400/gray-500、有无 py-4 全不一致 |
| 加载 | `LoadingSpinner`（整页）、`Skeleton`（骨架）；但 Planner 3 处、ScanModal 2 处各自手写 `animate-spin` 圆圈，边框粗细与颜色互不相同 |
| 反馈 | 绿底绿字 / 绿底浅绿字 / 带图标 / 不带图标 / 圆角 lg/xl/2xl 混用，至少 5 种写法 |

**本轮处理**：新增三个共享组件，见 §2。

---

## 2. 已做的改动

### 2.1 最小 token 层（`index.css` `:root`）

只收录**确实重复出现**的结构性取值，不引入新 UI 框架、**不改品牌主色**：

```css
--st-radius-sm/md/lg/xl       6 / 8 / 12 / 16px
--st-shadow-sm/md/lg          三档语义
--st-z-dropdown/overlay/modal/sheet/toast   20/40/50/60/9999
--st-control-h-sm/md/lg       28 / 36 / 44px
--st-gap-tight/base/loose     4 / 8 / 12px
```

配套三个颜色工具类（`.st-text-muted` / `.st-text-subtle` / `.st-text-strong`），
深色变体只在这里覆盖一次，不再让每个组件各写一遍 `.dark` 规则。

**没有**定义 `--st-color-primary`：品牌色仍由 `tailwind.config.js` 的 `primary: '#4F46E5'` 单一来源提供，
守卫测试会拦住任何试图在 token 层重复定义品牌色的改动。

### 2.2 新共享组件（`frontend/src/components/shared/`）

| 组件 | 职责 | 替换掉 |
|---|---|---|
| `InlineEmptyState.jsx` | 卡片/区块内的空态（区别整页空态 `GuidedEmptyState`） | Analytics 4 处手写「暂无数据」 |
| `InlineSpinner.jsx` | 按钮/区块内加载指示，颜色跟随 `currentColor` | Planner 3 处、ScanModal 2 处手写 `animate-spin` |
| `FeedbackBanner.jsx` | 成功/失败/警告/提示反馈条，强制带图标与类型前缀 | 备用，供后续页面统一接入 |

**未做**：没有把全部手写反馈条一次性替换成 `FeedbackBanner` —— 那会改动 5 个页面的视觉，
属于「大改」，先给对比与建议（§5）。

### 2.3 一致性修复清单

| 文件 | 改动 |
|---|---|
| `pages/PageGuide.jsx` | 主按钮 `px-3 py-1.5` → `px-4 py-2` |
| `pages/Dashboard.jsx` | 主按钮 `px-5 py-2` → `px-5 py-2.5` |
| `pages/Reflections.jsx` | 主按钮 `px-6 py-2` → `px-5 py-2.5` |
| `pages/Settings.jsx` | 主按钮 `px-6 py-2.5` → `px-5 py-2.5`；`px-4 py-3` → `px-4 py-2.5`；修掉不存在的 `hover:bg-primary-dark` |
| `pages/WrongAnswerDetail.jsx` | 行内按钮 `px-3 py-2` → `px-4 py-2`（并补 hover） |
| `pages/WrongAnswers.jsx` | 主按钮 `px-6 py-2.5` → `px-5 py-2.5` |
| `pages/Flashcards.jsx` | `py-1.5` → `py-2`；`px-5 py-2` → `px-5 py-2.5` |
| `pages/Notes.jsx` | `px-4 py-1.5` → `px-4 py-2` |
| `components/exam/ExamCard.jsx` | 行内按钮 `py-1.5` → `px-4 py-2` |
| `pages/Analytics.jsx` | 4 处「暂无数据」→ `InlineEmptyState` |
| `pages/Planner.jsx` | 3 处手写转圈 → `InlineSpinner` |
| `components/wronganswer/ScanModal.jsx` | 2 处手写转圈 → `InlineSpinner` |
| `pages/ClickEffectsDemo.jsx` | 去掉 2 处 `!important`，改父选择器作用域 |

合计 13 个文件；没有全仓无差别格式化，没有改字号层级、配色或圆角体系。

---

## 3. 守卫测试

`frontend/src/__tests__/visual/tokenGuards.test.js`（7 条，全部为真实断言）：

1. token 层必须定义圆角/阴影/层级/控件高度四组变量。
2. token 层不得重复定义品牌主色（防止两处真相）。
3. 页面不得再出现裸 `<p>暂无数据</p>`（必须走共享空态）。
4. 同一文件内不得手写 2 处以上 `animate-spin`（必须走 `InlineSpinner`）。
5. `!important` 不得出现在任何 jsx 文件；`index.css` 里的总量不得超过 46。
6. 不得出现 `z-[3000]` 及以上的拦截式层级。
7. 主按钮内边距只能是 3 档之内（`px-4 py-2` / `px-4 py-2.5` / `px-5 py-2.5` / 全宽 `py-2.5`）。

第 3、4、5、7 条在改动前**实测失败**，修完后通过 —— 不是先写测试再迁就结果。

---

## 4. 截图对比

工具：`e2e/tests/visual-audit.spec.js`（Playwright，默认跳过，需 `STUDYTRACE_VISUAL_AUDIT=1`）。

数据：走应用自带的 `importAllData` 往 e2e 临时库灌 2 条笔记、2 道错题、1 张闪卡、2 条复习日志。
不灌数据的话各页面只渲染空态，截图看不出共享组件差异（第一轮就踩了这个坑）。

路径：

```
frontend/visual-audit/before/<page>-<viewport>-<theme>.png   基线 e9a5eab
frontend/visual-audit/after/<page>-<viewport>-<theme>.png    本分支
```

> **截图不进版本控制。** `frontend/visual-audit/` 已列入 `.gitignore`，
> 本文件只记录截图的方法与结论，不携带 PNG。需要复现取证时按
> `STUDYTRACE_VISUAL_AUDIT=1` 重新生成：
>
> ```bash
> cd e2e && STUDYTRACE_VISUAL_AUDIT=1 node node_modules/@playwright/test/cli.js test tests/visual-audit.spec.js
> ```
>
> 该 spec 默认跳过（`test.skip(!enabled, ...)`），是取证工具而非回归门禁；
> 不设 `STUDYTRACE_VISUAL_AUDIT=1` 时不会进入 `npm run verify`。

共 6 页 × 2 视口（desktop-1280 / narrow-375）× 2 主题（light / dark）= **24 组**，前后各 24 张。

### 逐页结论

| 页面 | 可见变化 | 结论 |
|---|---|---|
| /analytics | 4 处空态从「贴左 12px 灰色小字」改为居中的统一空态块；卡片高度随之对齐 | **有变化且是本轮目标**：同类空态现在只有一种表现 |
| /notes | 编辑区「新建」「保存」按钮内边距变化（px-4 py-1.5 → py-2） | 有变化，按钮高度与其它页一致 |
| /settings | 提交按钮宽度与高度微调；**修掉了原本无 hover 反馈的问题** | 有变化（尺寸差 1 字节级别，像素级需人眼确认） |
| /wrong-answers | 截图无变化 | 该页主按钮本来就在允许档内；本轮只改了 aria 与筛选下拉（不影响视觉） |
| /dashboard | 截图无变化 | 该页只在空态下渲染（e2e 种子数据不触发 Dashboard 的学习队列），主按钮改动未在这一屏体现 |
| /review | 截图无变化 | 同上：取决于队列是否有到期内容，e2e 环境里是空队列 |

**未覆盖**：带真实数据量的长列表、富文本笔记正文、D3 图谱画布。这些页面的滚动/超长状态下的一致性没有截图佐证。

---

## 5. 建议但未做（需楠确认后再动代码）

这些会改变整站观感，按任务要求只出建议：

1. **统一卡片阴影**：现在 Dashboard/Analytics/WrongAnswers 用不同档。建议一律 `shadow-sm + border`，
   只在弹窗与浮层用 `shadow-lg`。影响面：全站卡片。
2. **消掉 index.css 的 46 条 `!important`**：需要把深色方案从「按 class 覆盖」改成 CSS 变量驱动
   （`--st-bg-surface` 等），工作量大但能根治。影响面：整个深色模式。
3. **`FeedbackBanner` 全量接入**：5 个页面至少 5 种行内反馈写法，统一后更整齐，
   但会改变这些页面出错/成功时的观感。
4. **主按钮三档命名**：建议在 `components/shared/Button.jsx` 里提供 `variant`/`size` props，
   让「小/中/全宽」成为组件 API 而不是约定。这会新增一个组件，需要先讨论是否值得。

---

## 6. 未验证

- Windows / Safari / Firefox 下的渲染（只在 macOS Chromium 截图）。
- 真实深色模式对比度（jsdom 不计算颜色；截图是视觉判断，不是 WCAG 数值验证）。
- 真实数据量下的长列表与滚动一致性。
- 屏幕阅读器（与 ST-P1-05 一致的未验证项）。
