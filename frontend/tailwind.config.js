/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: '#4F46E5', // 靛蓝色主色
        secondary: '#0EA5E9', // 天蓝色副色
        accent: '#F59E0B', // 琥珀色强调
        success: '#10B981', // 绿色成功
        danger: '#EF4444', // 红色危险
        dark: '#1E293B', // 深夜蓝背景
        light: '#F8FAFC', // 浅色背景
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Poppins', 'Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
