/**
 * AI Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createAiSlice, sanitizeAiConfig, sanitizeBaseUrl } from '../../store/slices/aiSlice.js'
import { loadDataSync, saveDataSync } from '../../utils/storage.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
}))

vi.mock('../../config/env.js', () => ({
  env: { apiBase: '/api', appTitle: '智学笔记', isDev: true, isProd: false },
}))

function createTestStore() {
  return create((set, get) => ({
    ...createAiSlice(set, get),
  }))
}

describe('createAiSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should initialize with default AI config', () => {
    const state = useStore.getState()
    // 死字段 model 已移除（ST-PLAN-20260923-PATCH P1-2）：模型由后端统一决定
    expect(state.aiConfig.model).toBeUndefined()
    expect(state.aiConfig.baseUrl).toBe('/api')
    expect(state.aiConfig.apiKey).toBeUndefined()
    expect(state.isGenerating).toBe(false)
    expect(state.lastError).toBeNull()
    expect(state.aiAssistantEnabled).toBe(true)
  })

  it('should update AI config partially and never persist apiKey (ST-SEC-005)', () => {
    useStore.getState().setAiConfig({ apiKey: 'test-key-123', model: 'custom-model' })
    const state = useStore.getState()
    expect(state.aiConfig.apiKey).toBeUndefined()
    expect(state.aiConfig.model).toBe('custom-model')
    const persisted = vi.mocked(saveDataSync).mock.calls.at(-1)[1]
    expect(persisted.apiKey).toBeUndefined()
  })

  it('should set isGenerating flag', () => {
    useStore.getState().setIsGenerating(true)
    expect(useStore.getState().isGenerating).toBe(true)
    useStore.getState().setIsGenerating(false)
    expect(useStore.getState().isGenerating).toBe(false)
  })

  it('should set last error', () => {
    useStore.getState().setLastError('Network timeout')
    expect(useStore.getState().lastError).toBe('Network timeout')
    useStore.getState().setLastError(null)
    expect(useStore.getState().lastError).toBeNull()
  })

  it('should toggle AI assistant enabled', () => {
    useStore.getState().setAiAssistantEnabled(false)
    expect(useStore.getState().aiAssistantEnabled).toBe(false)
    useStore.getState().setAiAssistantEnabled(true)
    expect(useStore.getState().aiAssistantEnabled).toBe(true)
  })

  it('loadAiConfigFromDB strips legacy apiKey and cleans storage (ST-SEC-005)', () => {
    vi.mocked(loadDataSync).mockReturnValueOnce({ apiKey: 'loaded-key', model: 'custom-model', baseUrl: 'http://custom' })
    useStore.getState().loadAiConfigFromDB()
    const state = useStore.getState()
    expect(state.aiConfig.apiKey).toBeUndefined()
    expect(state.aiConfig.model).toBe('custom-model')
    // 不受控的绝对地址必须回退同源 /api，且清洗结果被回写以清除旧 Key
    expect(state.aiConfig.baseUrl).toBe('/api')
    expect(vi.mocked(saveDataSync).mock.calls.at(-1)[1].apiKey).toBeUndefined()
  })

  describe('sanitizeBaseUrl / sanitizeAiConfig (ST-SEC-005)', () => {
    it('keeps same-origin relative paths', () => {
      expect(sanitizeBaseUrl('/api')).toBe('/api')
      expect(sanitizeBaseUrl('')).toBe('/api')
    })

    it('rejects absolute URLs outside the allowlist', () => {
      expect(sanitizeBaseUrl('https://evil.example.com/api')).toBe('/api')
      expect(sanitizeBaseUrl('not a url')).toBe('/api')
    })

    it('rejects protocol-relative and backslash-normalized URLs', () => {
      expect(sanitizeBaseUrl('//evil.example.com')).toBe('/api')
      expect(sanitizeBaseUrl('///evil.example.com')).toBe('/api')
      expect(sanitizeBaseUrl('/\\\\evil.example.com')).toBe('/api')
      expect(sanitizeBaseUrl('\\\\evil.example.com')).toBe('/api')
    })

    it('strips apiKey from any config shape', () => {
      const cleaned = sanitizeAiConfig({ apiKey: 'sk-xxx', model: 'm', baseUrl: '/api', extra: 1 })
      expect(cleaned.apiKey).toBeUndefined()
      expect(cleaned.model).toBe('m')
      expect(cleaned.extra).toBe(1)
    })
  })
})
