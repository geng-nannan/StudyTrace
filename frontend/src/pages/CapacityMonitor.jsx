import { useState, useEffect } from 'react'
import { HardDrive, Database, Trash2, CheckCircle, AlertCircle, RefreshCw } from 'lucide-react'
import { getCapacityReport } from '../db/capacityMonitor.js'
import { migrateAllData, getMigrationStatus } from '../db/migration.js'
import { clearAllData as clearIndexedDBData } from '../utils/storage.js'
import CapacityMonitorPanel from '../components/storage/CapacityMonitorPanel.jsx'

export default function CapacityMonitor() {
  const [report, setReport] = useState(null)
  const [loading, setLoading] = useState(true)
  const [migrating, setMigrating] = useState(false)
  const [message, setMessage] = useState(null)

  /** 加载容量报告 */
  const loadReport = async () => {
    setLoading(true)
    try {
      const data = await getCapacityReport()
      setReport(data)
    } catch (err) {
      setMessage({ type: 'error', text: '获取存储报告失败：' + err.message })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { loadReport() }, [])

  /** 执行迁移 */
  const handleMigrate = async () => {
    setMigrating(true)
    try {
      const result = await migrateAllData()
      if (result.success) {
        setMessage({ type: 'success', text: `迁移完成！${result.tablesMigrated} 个表已迁移到 IndexedDB。` })
      } else {
        setMessage({ type: 'warning', text: `迁移部分完成：${result.tablesMigrated} 个表成功，${result.errors.length} 个错误。` })
      }
      await loadReport()
    } catch (err) {
      setMessage({ type: 'error', text: '迁移失败：' + err.message })
    } finally {
      setMigrating(false)
    }
  }

  /** 清除 localStorage 旧数据（仅迁移完成后） */
  const handleClearLegacy = async () => {
    const status = getMigrationStatus()
    if (!status.migrated) {
      setMessage({ type: 'warning', text: '请先完成迁移后再清除旧数据。' })
      return
    }

    try {
      // 清除所有 smartstudy_ 开头的 localStorage 数据（保留配置和迁移标记）
      const preserveKeys = new Set([
        'studytrace_migrated_to_idb',
        'studytrace_migration_date',
        'studytrace_migration_version',
        'smartstudy_theme',
        'smartstudy_theme_follow',
        'smartstudy_font_size',
        'smartstudy_user_profile',
        'smartstudy_user_profile_v2',
        'smartstudy_ai_config',
        'smartstudy_ai_config_v2',
        'smartstudy_settings',
        'smartstudy_ai_assistant_enabled',
      ])
      const keysToRemove = []
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith('smartstudy_') && !preserveKeys.has(key)) {
          keysToRemove.push(key)
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k))
      setMessage({ type: 'success', text: `已清除 ${keysToRemove.length} 条旧 localStorage 数据（保留配置和迁移标记）。` })
      await loadReport()
    } catch (err) {
      setMessage({ type: 'error', text: '清除失败：' + err.message })
    }
  }

  return (
    <div className="max-w-4xl mx-auto p-6">
      {/* 标题 */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <HardDrive className="w-7 h-7 text-primary" />
            存储容量监控
          </h2>
          <p className="text-gray-700 mt-1">查看 IndexedDB 和 localStorage 存储使用情况</p>
        </div>
        <button
          onClick={loadReport}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>

      {/* 消息提示 */}
      {message && (
        <div className={`mb-4 px-4 py-3 rounded-lg flex items-center gap-2 ${
          message.type === 'success' ? 'bg-green-50 text-green-700' :
          message.type === 'warning' ? 'bg-yellow-50 text-yellow-700' :
          'bg-red-50 text-red-700'
        }`}>
          {message.type === 'success' && <CheckCircle className="w-5 h-5" />}
          {message.type === 'warning' && <AlertCircle className="w-5 h-5" />}
          {message.type === 'error' && <AlertCircle className="w-5 h-5" />}
          {message.text}
        </div>
      )}

      {loading && !report ? (
        <div className="text-center py-12 text-gray-400">
          <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3" />
          <p>正在加载存储报告...</p>
        </div>
      ) : report ? (
        <>
          {/* 容量监控面板 */}
          <CapacityMonitorPanel report={report} />

          {/* 迁移状态 & 操作 */}
          <div className="mt-6 bg-white rounded-xl shadow-sm border border-gray-100 p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
              <Database className="w-5 h-5 text-primary" />
              数据迁移状态
            </h3>

            {report.migration.migrated ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-green-600">
                  <CheckCircle className="w-5 h-5" />
                  <span className="font-medium">已完成迁移</span>
                  {report.migration.date && (
                    <span className="text-sm text-gray-500">
                      （{new Date(report.migration.date).toLocaleString('zh-CN')}）
                    </span>
                  )}
                </div>
                <button
                  onClick={handleClearLegacy}
                  className="flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  清除旧 localStorage 数据（保留配置）
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-yellow-600">
                  <AlertCircle className="w-5 h-5" />
                  <span className="font-medium">尚未迁移到 IndexedDB</span>
                </div>
                <p className="text-sm text-gray-600">
                  数据仍在 localStorage 中存储，容量受限（通常 5-10MB）。迁移到 IndexedDB 可支持更大容量。
                </p>
                <button
                  onClick={handleMigrate}
                  disabled={migrating}
                  className="flex items-center gap-2 px-6 py-3 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  {migrating ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
                  {migrating ? '正在迁移...' : '开始迁移到 IndexedDB'}
                </button>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}
