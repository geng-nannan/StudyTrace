import { describe, expect, it, vi } from 'vitest'
import { createTrackedLoaders } from '../../store/useStore.js'

function createHarness(originalLoader) {
  const state = {
    notesLoadStatus: 'idle',
    loadAllDataFromDB: vi.fn(() => Promise.resolve()),
  }
  const set = (updates) => Object.assign(state, updates)
  const get = () => state
  const store = { loadNotesFromDB: originalLoader }
  const loaders = createTrackedLoaders({ store, set, get })
  return { state, loaders }
}

describe('createTrackedLoaders', () => {
  it('并发调用共享同一个 Promise 且底层只加载一次', async () => {
    let release
    const originalLoader = vi.fn(() => new Promise(resolve => {
      release = resolve
    }))
    const { state, loaders } = createHarness(originalLoader)

    const first = loaders.loadNotesFromDB()
    const second = loaders.loadNotesFromDB()
    expect(first).toBe(second)
    expect(state.notesLoadStatus).toBe('loading')

    await Promise.resolve()
    release({ success: true, source: 'indexedDB' })
    await first

    expect(originalLoader).toHaveBeenCalledTimes(1)
    expect(state.notesLoadStatus).toBe('loaded')
  })

  it('失败后标记 error，并允许下一次调用重试', async () => {
    const originalLoader = vi.fn()
      .mockRejectedValueOnce(new Error('DB unavailable'))
      .mockResolvedValueOnce({ success: true, source: 'indexedDB' })
    const { state, loaders } = createHarness(originalLoader)

    await loaders.loadNotesFromDB()
    expect(state.notesLoadStatus).toBe('error')

    await loaders.loadNotesFromDB()
    expect(originalLoader).toHaveBeenCalledTimes(2)
    expect(state.notesLoadStatus).toBe('loaded')
  })
})
