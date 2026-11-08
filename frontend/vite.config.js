import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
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
          },
        },
      },
    },
    worker: {
      format: 'es',
    },
  }
})
