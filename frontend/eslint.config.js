import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'

/**
 * ESLint 扁平配置（ESLint 9）
 *
 * 定位：先给仓库装上护栏，不追求一次把历史告警清零。
 * - 会真正引发 bug 的规则（no-undef / rules-of-hooks / no-unreachable）记为 error；
 * - 历史遗留的整洁度问题（未使用变量等）记为 warn，避免一步卡死 CI；
 * - 视觉风格交给 prettier，这里不开格式类规则，避免两套规则互相打架。
 */
export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'public/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2021,
        // ST-P1-02：构建期由 vite define 注入的版本号（见 src/config/version.js）
        __APP_VERSION__: 'readonly',
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    settings: {
      react: { version: 'detect' },
    },
    plugins: {
      react,
      'react-hooks': reactHooks,
    },
    rules: {
      ...react.configs.flat.recommended.rules,
      // 新 JSX transform 不需要 import React；propTypes 在这个项目里从未使用
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'react/no-unescaped-entities': 'off',
      // 真正的 bug 类
      'react-hooks/rules-of-hooks': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
      'no-const-assign': 'error',
      // 历史债务：先以 warn 呈现，改动相关文件时顺手清
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'react-hooks/exhaustive-deps': 'warn',
      'no-console': 'off',
      'no-empty': ['warn', { allowEmptyCatch: false }],
    },
  },
  {
    files: ['**/__tests__/**/*.{js,jsx}', '**/*.test.{js,jsx}'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        // vitest globals（vite.config.js 里未开 globals: true，测试文件直接用全局名）
        describe: 'readonly',
        it: 'readonly',
        test: 'readonly',
        expect: 'readonly',
        vi: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        beforeAll: 'readonly',
        afterAll: 'readonly',
      },
    },
    rules: {
      // 测试里允许宽松一些
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['vite.config.js', '*.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
]