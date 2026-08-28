> ⚠️ **历史档案（2026-07-31）**：本执行书描述的图标统一改造**已完成并提交**
> （commit `93a0441 feat(ui): unify shared interface icons`），文中"测试失败/未提交"等
> 状态均已过时。保留仅作历史记录，**不作为当前执行依据**。当前基线见 `CHANGELOG.md`。

# StudyTrace 接手执行书：v1.0.0 之后的图标统一与验收

> 面向接手执行的 AI。先读完本文件，再开始改代码；不要重做已经封版的业务功能。

## 1. 任务结论

StudyTrace 的 v1.0.0 功能封版已经完成。本轮待完成的工作是一次前端视觉一致性改造：用统一的 SVG 图标替换界面中一部分 emoji，并完成测试、构建和人工页面检查。

当前改造已经开始，但还没有通过完整测试，不能直接提交。最小完成条件是：保留既有学习业务行为和文案语义，修复测试，确认常用页面在桌面和窄屏下无布局退化，然后将这一轮改动作为一个独立提交保存。

## 2. 项目与基线

- 产品：初高中学生的知识整理与错题复习工具；核心闭环是「录入笔记或错题 → 关联知识点 → 今日复习 → 重做订正 → 达到掌握标准」。
- 技术栈：React 18、Vite 5、Zustand、Dexie、Tailwind CSS；后端为 Express，AI 调用由后端代理。
- 业务边界与用户文案：以 `docs/PRODUCT.md`、`docs/COPY_GUIDE.md` 为准。普通用户界面不要展示 FSRS、BKT、ZPD 等算法名。
- 已封版内容：IndexedDB 迁移、错题生命周期、统一复习入口、按需加载与分页、后端安全与轻量生产启动，详见 `CHANGELOG.md` 和 `docs/ARCHITECTURE.md`。
- 当前分支：`main`；最近的已提交版本为 `44498a1 docs(changelog): catch up phase 6-9 and v1.0.0 release notes`。

## 3. 当前工作区事实（以本文件生成时的检查为准）

### 已完成的部分

1. 已新增 `frontend/src/components/CuteIcon.jsx`。
   - 基于现有依赖 `lucide-react` 建立字符串名称到图标组件的映射。
   - 默认图标为 `HelpCircle`；图标默认带 `aria-hidden`，用于装饰性场景。
2. 已新增全局 `.cute-icon` 样式：统一圆角线条、悬停微动画和减少动态效果偏好支持。
3. 已在以下文件开始替换 emoji：
   - `ToastProvider.jsx`
   - `related/RelatedContentCard.jsx`
   - `review/ReviewQueue.jsx`
   - `review/ReviewQueueItem.jsx`
   - `AdaptivePath.jsx`
   - `Analytics.jsx`
   - `ExamPapers.jsx`
   - `ExamResult.jsx`
   - `Flashcards.jsx`
   - `Planner.jsx`
   - `Settings.jsx`
   - `WrongAnswers.jsx`
   - `frontend/src/index.css`
4. `git diff --check` 已通过，没有空白符错误。

### 已确认的阻塞项

执行 `cd frontend && npm test -- --run` 的结果：45 个测试文件中 44 个通过；677 条测试中 675 条通过、2 条失败。

失败均在 `frontend/src/__tests__/pages/Settings.test.jsx`：测试仍断言旧标题 `⚙️ 设置`，而页面已改为 SVG 图标 + `设置` 文本。失败不是页面功能故障，而是测试把视觉实现细节写死了。由于测试命令失败，后续 `npm run build` 在同一条命令中没有执行；本轮尚无新的构建通过证据。

### 需要谨慎处理的范围

仓库里仍有不少 emoji。它们并不都应机械替换：

- 应优先处理：页面标题、导航标签、普通按钮、空状态、提示条、Toast、列表类型图标等通用 UI 装饰。
- 应保留或逐项评估：学科/题型/学习阶段的可视化标记、通知正文、示例内容、图谱节点状态、测试夹具和用户可编辑内容。它们可能携带业务区分或是测试数据的一部分。
- 不要因这轮视觉改造改动数据模型、复习算法、路由、API、IndexedDB 迁移、后端逻辑或产品文案规范。

## 4. 执行目标与验收标准

### 目标

完成一轮可维护的图标统一：同类通用 UI 使用 `CuteIcon`，页面不再因系统 emoji 字体不同而出现风格跳变；图标不改变按钮含义、状态颜色、键盘操作或屏幕阅读器可读文本。

### 必须满足

1. `CuteIcon` 的图标名、颜色、尺寸与调用位置语义一致；未知名称仍安全回退到帮助图标。
2. 所有被改动的互动控件仍保留可读文字，或在纯图标控件上具有准确的 `aria-label`/`title`；不能只依赖图标传达操作。
3. 修复 `Settings.test.jsx` 的旧 emoji 断言。优先用 `getByRole('heading', { name: '设置' })` 或对可见文本的断言，不要把 SVG 的 DOM 结构或 emoji 重新写回断言。
4. 新增或更新最小必要测试，覆盖 `CuteIcon` 的未知名称回退与装饰性无障碍属性，或至少覆盖本轮改变过、曾发生回归的 Settings 页面标题。
5. 全部前端测试和前端生产构建通过；本轮未改后端时，无须为了图标改造重构后端，但交付前需运行仓库级 `npm run verify`，以确认前后端测试及语法检查都未被影响。
6. 桌面与窄屏人工检查至少覆盖：设置、闪卡、错题库、今日复习、知识图谱、试卷中心、计划页。检查标题换行、标签对齐、空状态居中、按钮点击区域及深色模式。

## 5. 推荐执行顺序

### 阶段 A：冻结现状并建立回归点

1. 运行 `git status --short` 和 `git diff --check`，确认只处理本轮 UI 改动，不覆盖已有未提交内容。
2. 运行 `cd frontend && npm test -- --run`，记录当前两个 Settings 失败；不要把失败误判为业务功能问题。
3. 阅读 `CuteIcon.jsx`、`Settings.jsx` 与 `Settings.test.jsx`，确认测试断言和页面实际语义。

### 阶段 B：先让现有改动可验证

1. 修改 `Settings.test.jsx`：将两个 `⚙️ 设置` 文本断言改为面向用户可见语义的标题断言。
2. 只有在可复用价值明确时，添加 `CuteIcon` 单元测试；重点是未知 `name` 的安全回退及装饰图标不污染无障碍名称。
3. 运行相关测试，再运行完整前端测试。测试应验证文字、角色和交互结果，不应验证 emoji 或 Lucide 的 path 数据。

### 阶段 C：补齐图标统一（范围受控）

1. 用 `rg` 搜索 `frontend/src` 的 emoji，并按「通用 UI 装饰 / 业务标识或内容」分类。
2. 只处理前一类，优先按用户路径排序：
   - `Layout` 与首页/导航；
   - 知识库、今日复习、错题库、学习进展；
   - 试卷、计划、知识图谱；
   - 共享组件、空状态、弹窗与提示。
3. 复用 `CuteIcon`，不要在每个文件各自导入一套 Lucide 图标，也不要再引入新图标库。
4. 若某处只显示 emoji 而没有文字，补充清晰的无障碍名称；若该 emoji 是用户数据或状态图例的一部分，默认不改，除非能证明替换不影响辨识度。
5. 避免无目标的大范围格式化，避免改动与图标无关的 className、文案或业务代码。

### 阶段 D：验证与交付

依次执行：

```bash
cd frontend && npm test -- --run
cd frontend && npm run build
cd .. && npm run verify
git diff --check
git status --short
git diff --stat
```

若本地可启动浏览器，使用开发模式检查验收标准中列出的页面；尤其确认 SVG 图标没有压缩文字、没有在 `inline-flex` 容器中错位，且 `prefers-reduced-motion` 生效。

最后只提交本轮相关文件。推荐提交信息：

```text
feat(ui): unify shared interface icons
```

提交前必须复核 `git diff`，不能把构建产物、依赖缓存、临时截图、API 密钥或不相关的用户改动带进去。

## 6. 风险与处理原则

| 风险 | 处理原则 |
| --- | --- |
| 测试依赖 emoji 文本 | 改为角色、可见文字和交互结果断言；不要恢复 emoji 来迁就测试。 |
| UI 视觉改动误伤业务状态图例 | 先识别 emoji 的业务含义；无法确定时不改。 |
| `CuteIcon` 名称拼写错误 | 复用集中映射，补测试或在开发时检查回退；不能静默显示错误含义。 |
| 纯图标控件无无障碍名称 | 传入准确的 `aria-label`，并将 `decorative` 设为合适值。 |
| 宽泛替换导致 diff 失控 | 按页面分批处理，每批运行相关测试；保持单一视觉主题提交。 |
| 测试日志出现预期错误输出 | 以最终 Vitest 退出码和失败测试为准；现有测试中有用于覆盖错误分支的 console 输出。 |

## 7. 不确定项

当前未提交 diff 清楚显示了「图标统一」的方向，但没有单独的需求说明，因此“是否替换所有 emoji”不是已确认需求。本执行书采用保守边界：完成通用 UI 统一，不碰承担业务语义或用户内容的 emoji。如产品负责人要求全量替换，再先补一份页面/组件清单并确认各业务状态的替代视觉规范。

## 8. 交付格式

交付时请报告：

1. 改了哪些文件与原因；
2. 哪些 emoji 被保留，以及保留理由；
3. 测试、构建、人工检查各自的命令和结果；
4. 未覆盖的风险或无法验证的项；
5. 最终提交哈希与提交说明。

