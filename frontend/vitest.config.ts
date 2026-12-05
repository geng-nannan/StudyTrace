import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// ST-P1-07：覆盖率输出目录必须每次运行独占。
// v8 provider 会把分片写到 <reportsDirectory>/.tmp，运行结束再汇总。
// 两次 --coverage 并发跑（两个 worktree、或一个没退干净的上一次运行）时，
// 后完成的那个会删掉对方仍在用的 .tmp，导致整次运行以
//   Error: ENOENT: no such file or directory, lstat '.../coverage/.tmp'
// 收尾——此时屏幕上既看不到门禁用例失败，也看不到覆盖率汇总，只剩一条 ENOENT。
// 本机用两个并发 --coverage 实例已复现。
// 覆盖 STUDYTRACE_COVERAGE_DIR 可在门禁脚本里指定固定路径（便于留档）。
const reportsDirectory =
  process.env.STUDYTRACE_COVERAGE_DIR || mkdtempSync(path.join(tmpdir(), 'studytrace-coverage-'))
import { readFileSync } from 'node:fs'

// ST-P1-02：与 vite.config.js 保持一致——测试环境也注入同一份 package.json 版本号，
// 否则 src/config/version.js 在测试里读到的是另一个值，守卫就失效了。
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

// 注意：本地跑覆盖率偶发 `ENOENT ... coverage/.tmp/coverage-N.json`（不是测试失败，是 v8
// 覆盖率临时文件的竞态）。CI 用裸 `npx vitest run --coverage` 正常，撞到就 `rm -rf coverage`
// 重跑，别去改阈值或删 reporter。成因尚未稳定复现，故不在此断言具体机制。

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/__tests__/setup.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'json-summary', 'html'],
      // 每次运行独立目录（见文件头部说明）；CI 与本地都不再共用 frontend/coverage/
      reportsDirectory: reportsDirectory,
      // 口径：全仓 src 的 js/jsx，只排除测试自身与 Vite 入口（main.jsx 无法在 jsdom 下单测）。
      // 旧口径只含 store/slices + db 共 16 个文件，算出的 65.82% 不是全项目覆盖率。
      include: ['src/**/*.{js,jsx}'],
      exclude: ['src/__tests__/**', 'src/main.jsx'],
      // 2026-11-08 实测全量：All files % Lines = 45.43（78 files / 977 passed）。
      // 60 → 45 是**数值下调**（口径同时由 16 个文件扩到全仓 188 个，净值是更诚实的低分，
      // 不是更好看的分）。45 是止损线，不是达标线：它只拦继续下滑，不代表覆盖率够用。
      // 补上 workers/bkt.worker.js、plannerSlice、authSlice 的测试后，应把阈值往上抬。
      thresholds: {
        lines: 45,
        // 2026-12-05 补：functions 此前**没有门槛**，实际 44.94% 无人拦。
        // 定 42 是止损线（略低于当前值留出抖动余量），不是达标线——
        // 真要提质量得补测试后往上调，而不是把门槛调高求绿。
        functions: 42,
      },
    },
  },
})