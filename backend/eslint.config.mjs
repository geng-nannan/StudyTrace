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
    },
  },
]
