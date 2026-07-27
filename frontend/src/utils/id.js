/**
 * ID 生成工具
 * 统一的项目唯一 ID 生成函数
 */

/** 生成简短唯一 ID（26 进制时间戳 + 随机串） */
export function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}
