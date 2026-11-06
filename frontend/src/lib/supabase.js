/**
 * Supabase 客户端初始化
 * 提供统一的 Supabase 实例和辅助函数
 */
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    '[Supabase] 未配置 VITE_SUPABASE_URL 或 VITE_SUPABASE_ANON_KEY。\n' +
    '云同步功能将不可用。请在 frontend/.env 中配置这两个环境变量。'
  )
}

/** Supabase 客户端实例 */
export const supabase = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null

/**
 * 检查 Supabase 是否可用
 * @returns {boolean}
 */
export function isSupabaseReady() {
  return supabase !== null
}

/**
 * 获取当前 session 的 Authorization header
 * 用于后端 API 调用
 * @returns {Promise<{ Authorization?: string }>}
 */
export async function getAuthHeader() {
  if (!supabase) return {}
  const { data: { session } } = await supabase.auth.getSession()
  if (session?.access_token) {
    return { Authorization: `Bearer ${session.access_token}` }
  }
  return {}
}

/**
 * 检查网络连接状态
 * @returns {boolean}
 */
export function isOnline() {
  return typeof navigator !== 'undefined' && navigator.onLine !== false
}
