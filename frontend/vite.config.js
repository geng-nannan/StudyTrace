import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    server: {
      port: 3000,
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
            // 将 chart.js 独立拆分
            'chart-vendor': ['chart.js', 'react-chartjs-2'],
          },
        },
      },
    },
    worker: {
      format: 'es',
    },
  }
})
