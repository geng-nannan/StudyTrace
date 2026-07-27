import { HardDrive, Database, Server } from 'lucide-react'

/**
 * 容量监控面板组件
 * 显示 IndexedDB 总用量/配额百分比、各表大小分解、迁移状态、localStorage 用量
 */
export default function CapacityMonitorPanel({ report }) {
  if (!report) return null

  const { indexedDB, localStorage: lsUsage, migration, breakdown } = report

  /** 格式化字节大小 */
  const formatBytes = (bytes) => {
    if (bytes === 0) return '0 B'
    const units = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(1024))
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
  }

  /** IndexedDB 用量百分比颜色 */
  const getUsageColor = (percent) => {
    if (percent >= 90) return 'bg-red-500'
    if (percent >= 70) return 'bg-yellow-500'
    if (percent >= 50) return 'bg-orange-500'
    return 'bg-green-500'
  }

  return (
    <div className="space-y-6">
      {/* 总用量概览 */}
      <div className="grid grid-cols-2 gap-4">
        {/* IndexedDB */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Database className="w-5 h-5 text-primary" />
            <h4 className="font-semibold text-gray-800">IndexedDB</h4>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">已使用</span>
              <span className="font-medium">{formatBytes(indexedDB.usageBytes)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">配额</span>
              <span className="font-medium">{formatBytes(indexedDB.quotaBytes)}</span>
            </div>
            {/* 进度条 */}
            <div className="w-full bg-gray-100 rounded-full h-4 overflow-hidden">
              <div
                className={`h-4 rounded-full transition-all ${getUsageColor(indexedDB.usagePercent)}`}
                style={{ width: `${Math.min(100, indexedDB.usagePercent)}%` }}
              />
            </div>
            <div className="text-center text-sm font-medium">
              {indexedDB.quotaBytes > 0 ? `${indexedDB.usagePercent}%` : '配额未知'}
            </div>
          </div>
        </div>

        {/* localStorage */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center gap-2 mb-3">
            <Server className="w-5 h-5 text-violet-500" />
            <h4 className="font-semibold text-gray-800">localStorage</h4>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">已使用</span>
              <span className="font-medium">{formatBytes(lsUsage.usageBytes)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-gray-600">条目数</span>
              <span className="font-medium">{lsUsage.itemCount}</span>
            </div>
            <div className="text-xs text-gray-500 mt-2">
              仅存储配置数据（主题、字体、AI配置等），{'<'}1MB
            </div>
          </div>
        </div>
      </div>

      {/* 各表大小分解 */}
      {breakdown && breakdown.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center gap-2 mb-4">
            <HardDrive className="w-5 h-5 text-primary" />
            <h4 className="font-semibold text-gray-800">IndexedDB 表大小分解</h4>
          </div>
          <div className="space-y-2">
            {breakdown.filter(t => t.recordCount > 0).map(table => (
              <div key={table.tableName} className="flex items-center gap-3">
                <span className="text-sm text-gray-600 w-24 truncate">{table.tableName}</span>
                <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="h-2 bg-primary/70 rounded-full"
                    style={{ width: `${Math.max(2, table.sizePercent)}%` }}
                  />
                </div>
                <span className="text-xs text-gray-500 w-20 text-right">
                  {formatBytes(table.sizeBytes)}
                </span>
                <span className="text-xs text-gray-400 w-12 text-right">
                  {table.recordCount} 条
                </span>
              </div>
            ))}
            {breakdown.filter(t => t.recordCount === 0).length > 0 && (
              <div className="text-xs text-gray-400 mt-2">
                {breakdown.filter(t => t.recordCount === 0).length} 个空表未显示
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
