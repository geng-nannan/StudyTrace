export function SkeletonBlock({ className = '', lines = 3, darkMode = false }) {
  return (
    <div className={`animate-pulse ${className}`}>
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className={`h-3 rounded mb-2 ${darkMode ? 'bg-gray-700' : 'bg-gray-200'}`}
          style={{
            width: `${100 - (i * 10 + Math.random() * 30)}%`,
            maxWidth: i === 0 ? '60%' : '100%',
            animationDelay: `${i * 100}ms`,
          }}
        />
      ))}
    </div>
  )
}

export function SkeletonCard({ className = '', darkMode = false }) {
  return (
    <div className={`animate-pulse rounded-xl border p-4 ${className} ${darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-100'}`}>
      <div className={`h-4 rounded w-1/3 mb-3 ${darkMode ? 'bg-gray-700' : 'bg-gray-200'}`} />
      <SkeletonBlock lines={2} darkMode={darkMode} />
    </div>
  )
}

export function SkeletonList({ count = 3, className = '', darkMode = false }) {
  return (
    <div className={`space-y-3 ${className}`}>
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} darkMode={darkMode} />
      ))}
    </div>
  )
}

export default SkeletonBlock
