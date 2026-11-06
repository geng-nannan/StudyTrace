/**
 * AI 路由门面。
 *
 * 实现已按职责拆到 ./ai/ 下：
 *   generate.js  问答 / 图谱 / 闪卡 / 归类 / 思维导图 / 费曼
 *   scan.js      错题扫描（单批 + 答题卡配对）
 *   grading.js   逐题校核 / 精确评分
 *   exam.js      试卷生成 / 批改（含两个考试校验器）
 *   meta.js      健康检查 / 周报
 *
 * 这里只负责按原顺序组装，并保持对外导出契约不变：
 * 下游测试既把它当 Express 中间件挂载，也直接解构两个校验函数。
 */
const express = require('express')
const router = express.Router()

const generateRoutes = require('./ai/generate.js')
const scanRoutes = require('./ai/scan.js')
const gradingRoutes = require('./ai/grading.js')
const examRoutes = require('./ai/exam.js')
const metaRoutes = require('./ai/meta.js')

router.use(generateRoutes)
router.use(scanRoutes)
router.use(gradingRoutes)
router.use(examRoutes)
router.use(metaRoutes)

module.exports = router
module.exports.validateGeneratedExamQuestions = examRoutes.validateGeneratedExamQuestions
module.exports.validateGradedExamResults = examRoutes.validateGradedExamResults
