# 掌握度口径（BKT）

本文只记录**当前代码里已经实现**的行为。改行为前先改本文；两者不一致时以代码为准，并视为缺陷。

相关代码：

| 位置 | 作用 |
|---|---|
| `frontend/src/utils/mastery.js` | 纯函数：结果确认判定、知识点 id → 节点映射、eventId 构造、写/不写决策 |
| `frontend/src/store/slices/bktSlice.js` | `updateBKT` / `batchUpdateBKT` / `recordConfirmedAnswer` 与 IndexedDB 持久化 |
| `frontend/src/store/slices/wrongAnswerSlice.js` | 错题复测链路（`submitWrongAnswerReview`） |
| `frontend/src/store/slices/examPaperSlice.js` | 试卷批改链路（`updateMasteryFromExam`） |
| `frontend/src/pages/Review.jsx` | 知识点复习链路（显式自评） |

---

## 1. `isCorrect` 边界

- **掌握度只接受布尔结果**：`isCorrect === true` 或 `isCorrect === false`。`null`、`undefined`、`'true'`、`1` 等一律视为「未确认」，不写 BKT。
- **得分率阈值不在这里**。客观题判分在 `frontend/src/domain/reviewGrading.js`；主观题得分率 → `isCorrect` 的分档（当前为得分率 ≥ 0.8 判对）由后端评分链路决定（ST-P0-03 / 阈值统一任务）。本模块只接收上游已经算好的布尔结果，**不参与、不覆盖**分数逻辑。
- 未评分、评分失败、AI 结果不可信（`confirmed === false` / `needsReview === true`）、用户自评「未知」——四种情况都不写。

## 2. 哪些链路写 BKT

| 链路 | 入口 | 写入条件 | 轮次 token |
|---|---|---|---|
| 错题复测 | `submitWrongAnswerReview` | 调用方传入布尔 `isCorrect`（客观题系统判定） | `sessionId` |
| 试卷批改 | `updateMasteryFromExam` | 每题 `gradedResults` 通过 `isConfirmedGradingResult` 且 `isCorrect` 为布尔 | `paperId + 判分指纹` |
| 知识点复习 | `Review.jsx` 自评按钮 | 用户点「已掌握」(true) 或「未掌握」(false) | `sessionId + 队列项 id` |

**明确不写的链路**：

- 知识点复习点「跳过」——不写，只推进复习进度。
- 错题复测的主观题自评（`selfAssessed: true`）——无客观判定，不写。
- `Review.jsx` 历史版本曾硬编码 `updateBKT(sourceId, true)`（无作答依据记「已掌握」），已删除，并由 `src/__tests__/pages/ReviewKnowledgeMastery.test.jsx` 与 `src/__tests__/store/masteryChannels.test.js` 静态断言锁住。

## 3. 保守映射与未写入原因

知识点 → BKT 节点采用**明确 id 映射**：

1. 取条目的 `knowledgePointIds`，去空、去重。
2. 只保留在 `state.graphNodes` 中存在同 `id` 的节点。
3. **不按 label / tag 模糊匹配**，**不自动创建节点**。

只有「恰好 1 个有效节点」才写入。其余情况不写，并记录一条可断言的诊断：

```js
{ itemId, source, nodeIds, reason }
```

诊断记录**只含 id**，不存题干预、答案或任何学习内容文本。

| `reason` | 含义 |
|---|---|
| `NO_KNOWLEDGE_POINT` | 条目没有任何 `knowledgePointIds` |
| `INVALID_NODE_IDS` | 关联了 id，但在 `graphNodes` 中一个都不存在 |
| `MULTIPLE_NODES` | 存在 2 个及以上有效节点——不猜主知识点 |
| `UNKNOWN_OUTCOME` | `isCorrect` 不是布尔（未评分 / 评分失败 / 自评未知） |

诊断写入 `bktSlice.masterySyncLog`：

```js
{
  writes: [{ source, itemId, nodeId, eventId, isCorrect, pLBefore, pL }],
  skips:  [{ itemId, source, nodeIds, reason }],
  at: ISO 时间串
}
```

## 4. eventId 格式与幂等语义

```
bkt:<source>:<itemId>:<round>:<nodeId>
```

- `source`：`wrongAnswer` | `examPaper` | `knowledgeReview`
- `itemId`：错题 id / `<paperId>:q<题号>` / 知识点 id
- `round`：来源各自的作答轮次（见 §2 表）
- `nodeId`：BKT 节点 id

语义：

- 同一事件重复提交（重复按钮、重复批改、刷新后重放）**不会二次推进**掌握度。实现上 `bktParams[nodeId].eventIds` 保留最近 100 个已应用事件 id，重复 id 直接跳过；`updateBKT`/`batchUpdateBKT` 的 Worker 与同步两条路径共用同一判据。
- 换轮次或换节点 → 新 eventId → 是一次新的学习事件。
- eventId 里不含时间戳，因此同一轮次的重复提交可以稳定命中幂等。

## 5. 刷新恢复语义

- 每次写入同时写 `bktParams`（按 `nodeId` 覆盖）与 `bktHistory`（按事件 id 追加），两者在同一次 `set` 内完成，避免「参数写了历史没写」。
- `loadBKTFromDB` 读回后按 `updatedAt` 升序排历史，保证 `getRecentPLDelta` 读到的时间序正确。
- 重载后 `eventIds` 一并恢复，因此**刷新之后同一事件依然幂等**（`src/__tests__/store/masteryChannels.test.js` 的「刷新恢复」用例覆盖）。
- 已应用的事件 id 上限 100 条；超出后最早的事件 id 被淘汰，理论上超远历史的重复提交不再被拦截。

## 6. 未经本文确认的内容

- BKT 公式参数（`pL0 / pT / pG / pS`）不在本模块调整范围，改动需单独评审。
- `isMastered` 的 0.85 判定线与队列优先级（`pL < 0.6` 进薄弱知识点）是既有阈值，本文只记录现状，不代表已批准的产品口径。
