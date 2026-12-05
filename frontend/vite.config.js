import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// ST-P1-02：版本号单一真值 = frontend/package.json 的 version。
// 构建期注入 __APP_VERSION__，源码只允许通过 src/config/version.js 读取，
// 这样界面、诊断、备份导出三处显示的一定是发布时那个版本号。
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    // 版本单一真值注入（见 src/config/version.js）
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    plugins: [react()],
    server: {
      port: 3000,
      // 显式监听 IPv4 回环。默认只绑 IPv6 ::1 时，浏览器/curl 访问
      // http://127.0.0.1:3000 会直接连接失败（localhost 解析到 IPv4 也一样），
      // 而系统代理对 localhost 的处理又各不相同，问题很难定位。
      host: '127.0.0.1',
      proxy: {
        '/api': {
          target: env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3001',
          changeOrigin: true,
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            // 将 D3 相关包独立拆分为 chunk，利用浏览器缓存
            'd3-vendor': ['d3-selection', 'd3-zoom', 'd3-force', 'd3-drag', 'd3-scale'],
            // 将 React 相关独立拆分
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            // 将 xyflow 独立拆分
            'xyflow-vendor': ['@xyflow/react'],
            // 2026-12-05：把云同步客户端拆出去。
            // supabase-js 只在云模式用（本机模式 lib/supabase.js 导出的 supabase 是 null），
            // 但静态 import 让它的代码照样进首屏 index chunk（实测 index 691 kB，
            // supabase 93 处引用）。拆成独立 chunk 后可与主包并行下载、独立缓存。
            //
            // 这里**没有**改成动态 import：authSlice 同步用 supabase.auth / supabase.from，
            // 改异步要重写整条认证链路 —— 为 203 kB gzip 冒认证风险不值。
            'supabase-vendor': ['@supabase/supabase-js'],
          },
        },
      },
    },
    worker: {
      format: 'es',
    },
  }
})