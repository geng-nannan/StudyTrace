/**
 * AI Slice — AI 配置管理
 * 从原 useStore.js 行 576-580 区域提取
 * 配置类数据（aiConfig）保留在 localStorage（<1MB）
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { env } from '../../config/env.js'

export const createAiSlice = (set, get) => ({
  // ==================== State ====================
  aiConfig: loadDataSync('smartstudy_ai_config') || { apiKey: '', model: 'deepseek-chat', baseUrl: env.apiBase },
  isGenerating: false,
  lastError: null,
  aiAssistantEnabled: loadDataSync('smartstudy_ai_assistant_enabled') ?? true,

  // ==================== Actions ====================
  setAiConfig: (updates) => {
    const updated = { ...get().aiConfig, ...updates }
    set({ aiConfig: updated })
    saveDataSync('smartstudy_ai_config', updated)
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
    const aiConfig = loadDataSync('smartstudy_ai_config')
    if (aiConfig) set({ aiConfig })
  },
})
