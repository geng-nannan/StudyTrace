/**
 * AI Slice — AI 配置管理
 * 从原 useStore.js 行 576-580 区域提取
 * 配置类数据（aiConfig）保留在 localStorage（<1MB）
 *
 * 安全整改（ST-SEC-005）：
 * - 供应商 API Key 一律不入浏览器状态与 localStorage（历史残留自动清除）
 * - baseUrl 收敛为同源相对路径或受控 allowlist（VITE_AI_BASEURL_ALLOWLIST）
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { env } from '../../config/env.js'

const AI_CONFIG_KEY = 'smartstudy_ai_config'

// model 已不再是前端配置项（模型由后端 .env 的 DEEPSEEK_MODEL 统一决定）
const DEFAULT_AI_CONFIG = { baseUrl: env.apiBase }

/** baseUrl 收敛：空值/非法/不在 allowlist 的绝对地址一律回退同源 /api */
export function sanitizeBaseUrl(raw) {
  const url = (raw || '').trim()
  if (!url) return env.apiBase
  // Reject protocol-relative and backslash-normalized URLs: fetch() may treat
  // //host or /\\host as cross-origin even though both begin with "/".
  if (url.startsWith('/') && !url.startsWith('//') && !url.includes('\\')) return url
  try {
    const parsed = new URL(url)
    const allowlist = (import.meta.env?.VITE_AI_BASEURL_ALLOWLIST || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password && allowlist.includes(parsed.origin)) return url
  } catch {
    // 非法 URL
  }
  return env.apiBase
}

/** 剥离 apiKey 并规范化 baseUrl（旧 localStorage 数据中的 Key 在此被清除） */
export function sanitizeAiConfig(config) {
  const { apiKey: _dropped, ...rest } = config || {}
  return {
    ...DEFAULT_AI_CONFIG,
    ...rest,
    baseUrl: sanitizeBaseUrl(rest?.baseUrl),
  }
}

export const createAiSlice = (set, get) => ({
  // ==================== State ====================
  aiConfig: sanitizeAiConfig(loadDataSync(AI_CONFIG_KEY)),
  isGenerating: false,
  lastError: null,
  aiAssistantEnabled: loadDataSync('smartstudy_ai_assistant_enabled') ?? true,

  // ==================== Actions ====================
  setAiConfig: (updates) => {
    const updated = sanitizeAiConfig({ ...get().aiConfig, ...updates })
    set({ aiConfig: updated })
    saveDataSync(AI_CONFIG_KEY, updated)
  },

  setIsGenerating: (val) => set({ isGenerating: val }),
  setLastError: (error) => set({ lastError: error }),

  setAiAssistantEnabled: (enabled) => {
    set({ aiAssistantEnabled: enabled })
    saveDataSync('smartstudy_ai_assistant_enabled', enabled)
  },

  /** 从 localStorage 加载 AI 配置（配置不迁移到 IndexedDB） */
  loadAiConfigFromDB: () => {
    // AI 配置保留在 localStorage
    const stored = loadDataSync(AI_CONFIG_KEY)
    if (stored) {
      const hadKey = typeof stored.apiKey === 'string' && stored.apiKey.length > 0
      const aiConfig = sanitizeAiConfig(stored)
      set({ aiConfig })
      // 旧版本残留的供应商 Key：立即从存储中清除
      if (hadKey) saveDataSync(AI_CONFIG_KEY, aiConfig)
    }
  },
})
