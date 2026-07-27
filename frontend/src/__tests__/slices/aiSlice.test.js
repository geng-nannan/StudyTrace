/**
 * AI Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createAiSlice } from '../../store/slices/aiSlice.js'
import { loadDataSync } from '../../utils/storage.js'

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
    expect(state.aiConfig.model).toBe('deepseek-chat')
    expect(state.aiConfig.baseUrl).toBe('/api')
    expect(state.isGenerating).toBe(false)
    expect(state.lastError).toBeNull()
    expect(state.aiAssistantEnabled).toBe(true)
  })

  it('should update AI config partially', () => {
    useStore.getState().setAiConfig({ apiKey: 'test-key-123' })
    expect(useStore.getState().aiConfig.apiKey).toBe('test-key-123')
    expect(useStore.getState().aiConfig.model).toBe('deepseek-chat')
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

  it('loadAiConfigFromDB should load config from localStorage', () => {
    vi.mocked(loadDataSync).mockReturnValueOnce({ apiKey: 'loaded-key', model: 'custom-model', baseUrl: 'http://custom' })
    useStore.getState().loadAiConfigFromDB()
    expect(useStore.getState().aiConfig.apiKey).toBe('loaded-key')
  })
})
