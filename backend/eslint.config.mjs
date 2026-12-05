import js from '@eslint/js'
import globals from 'globals'

/**
 * 后端 ESLint 扁平配置（CommonJS，Node 环境）
 *
 * 与前端同一套策略：bug 类规则记 error，历史整洁度记 warn。
 * 测试目录额外放开 node:test 全局。
 */
export default [
  {
    ignores: ['node_modules/**', 'test/fixtures/**', '*.log'],
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: {
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
      'no-const-assign': 'error',
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
      'no-console': 'off',
      'no-empty': ['warn', { allowEmptyCatch: false }],
      'no-useless-catch': 'error',

      // ── 复杂度护栏（2026-12-05）──────────────────────────────────────
      // 在此之前本配置只有 js.configs.recommended，**零复杂度约束**——
      // 184 行的函数、934 行塞 7 个职责的单文件可以一直存在而不被发现。
      //
      // 全部先记 warn 而非 error：这一轮的目的是**量出真实分布**，
      // 拿到数据后再决定阈值。直接上 error 会让 CI 立刻红一片，
      // 反而逼人去调阈值求绿（正是项目纪律明令禁止的）。
      //
      // 阈值取「当前最差值」而非「理想值」：先让规则生效并冻结现状，
      // 后续拆分把数字降下来后再逐步收紧。
      'complexity': ['warn', { max: 25 }],
      'max-lines-per-function': ['warn', { max: 190, skipBlankLines: true, skipComments: true }],
      'max-depth': ['warn', { max: 5 }],
      'max-params': ['warn', { max: 6 }],
      'max-lines': ['warn', { max: 950, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    // 测试文件不受复杂度规则约束：测试天然是「平铺的长序列」，
    // 用复杂度指标衡量它没有意义，只会制造噪音。
    files: ['test/**/*.js'],
    rules: {
      'complexity': 'off',
      'max-lines-per-function': 'off',
      'max-depth': 'off',
      'max-params': 'off',
      'max-lines': 'off',
    },
  },
]
