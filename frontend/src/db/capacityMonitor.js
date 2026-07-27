/**
 * IndexedDB 容量监控数据服务
 * 提供存储用量估算、表大小分解、迁移状态查询等功能
 */
import { db } from './db.js'
import { getMigrationStatus } from './migration.js'

/**
 * 估算 IndexedDB 总存储用量
 * 使用 navigator.storage.estimate() API（如可用）+ 逐表遍历估算
 * @returns {Object} { usageBytes, quotaBytes, usagePercent }
 */
export async function estimateStorage() {
  let usageBytes = 0
  let quotaBytes = 0

  // 优先使用 Storage API
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const estimate = await navigator.storage.estimate()
      usageBytes = estimate.usage || 0
      quotaBytes = estimate.quota || 0
    } catch (err) {
      console.warn('[CapacityMonitor] navigator.storage.estimate() 不可用:', err)
    }
  }

  // 如果 Storage API 不可用，手动逐表估算
  if (usageBytes === 0) {
    const breakdown = await getStorageBreakdown()
    usageBytes = breakdown.reduce((sum, t) => sum + t.sizeBytes, 0)
  }

  const usagePercent = quotaBytes > 0 ? Math.round((usageBytes / quotaBytes) * 100) : 0

  return {
    usageBytes,
    quotaBytes,
    usagePercent,
  }
}

/**
 * 估算单个 Dexie 表的存储大小（字节）
 * 遍历表记录，按 JSON.stringify 估算每条记录大小
 * @param {string} tableName - Dexie 表名
 * @returns {number} 估算的字节数
 */
export async function getTableSize(tableName) {
  try {
    const count = await db.table(tableName).count()
    if (count === 0) return 0

    // 采样估算：取前 10 条记录的平均大小
    const samples = await db.table(tableName).limit(10).toArray()
    const avgSize = samples.reduce((sum, item) => {
      return sum + new Blob([JSON.stringify(item)]).size
    }, 0) / samples.length

    return Math.round(avgSize * count)
  } catch (err) {
    console.warn(`[CapacityMonitor] 估算表 ${tableName} 大小失败:`, err)
    return 0
  }
}

/**
 * 获取所有 Dexie 表的大小分解
 * @returns {Array} [{ tableName, recordCount, sizeBytes, sizePercent }]
 */
export async function getStorageBreakdown() {
  const tableNames = db.tables.map(t => t.name)
  const breakdown = []
  let totalBytes = 0

  for (const tableName of tableNames) {
    const sizeBytes = await getTableSize(tableName)
    const recordCount = await db.table(tableName).count()
    totalBytes += sizeBytes
    breakdown.push({
      tableName,
      recordCount,
      sizeBytes,
    })
  }

  // 计算百分比
  return breakdown.map(t => ({
    ...t,
    sizePercent: totalBytes > 0 ? Math.round((t.sizeBytes / totalBytes) * 100) : 0,
  })).sort((a, b) => b.sizeBytes - a.sizeBytes)
}

/**
 * 获取 localStorage 用量估算
 * @returns {Object} { usageBytes, itemCount }
 */
export function getLocalStorageUsage() {
  let usageBytes = 0
  let itemCount = 0
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key) {
      const value = localStorage.getItem(key)
      if (value) {
        usageBytes += key.length + value.length
        itemCount++
      }
    }
  }
  // UTF-16 编码：每字符 2 字节
  return { usageBytes: usageBytes * 2, itemCount }
}

/**
 * 获取完整容量监控报告
 * @returns {Object} { indexedDB, localStorage, migration, breakdown }
 */
export async function getCapacityReport() {
  const indexedDB = await estimateStorage()
  const localStorageUsage = getLocalStorageUsage()
  const migration = getMigrationStatus()
  const breakdown = await getStorageBreakdown()

  return {
    indexedDB,
    localStorage: localStorageUsage,
    migration,
    breakdown,
  }
}
