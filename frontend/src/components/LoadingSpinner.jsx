import { useEffect, useState } from 'react'

/**
 * 页面加载动画组件
 * 在懒加载页面时显示
 */
export default function LoadingSpinner({ size = 'medium', text = '加载中...' }) {
  const [dots, setDots] = useState('')

  useEffect(() => {
    const timer = setInterval(() => {
      setDots(prev => prev.length >= 3 ? '' : prev + '.')
    }, 400)
    return () => clearInterval(timer)
  }, [])

  const sizeClasses = {
    small: 'w-6 h-6',
    medium: 'w-10 h-10',
    large: 'w-16 h-16'
  }

  const borderClasses = {
    small: 'border-2',
    medium: 'border-3',
    large: 'border-4'
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[300px] p-8">
      <div className={`${sizeClasses[size]} ${borderClasses[size]} border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-4`}></div>
      <p className="text-gray-500 text-sm animate-pulse">{text}{dots}</p>
    </div>
  )
}
