/**
 * 版本 1.1.0 的界面渲染实测（不是链路推理，是真实渲染后的 DOM 断言）。
 *
 * 背景：版本号从 package.json 经 vite define 注入到 APP_VERSION，再被
 * Settings「关于」与 Layout 侧边栏消费。这条链路上任何一环断了——
 * define 没注入、版本模块读错文件、组件改回硬编码——静态扫描都发现不了，
 * 只有真的 render 出来看文本才能证明「用户看到的是 1.1.0」。
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const mockData = {}

vi.mock('../../store/useStore.js', () => ({
  default: (selector) => (selector ? selector(mockData) : mockData),
  useStore: (selector) => (selector ? selector(mockData) : mockData),
}))

vi.mock('../../components/ToastProvider.jsx', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}))

vi.mock('../../utils/applePress.js', () => ({
  useApplePress: () => ({ handlers: {}, style: {} }),
}))

vi.mock('../../lib/supabase.js', () => ({
  isSupabaseReady: () => false,
}))

vi.mock('../../db/migration.js', () => ({
  migrateV7KnowledgeModel: vi.fn(() => Promise.resolve({ success: true, subjectsCreated: 0, nodesTagged: 0, contentLinksCreated: 0 })),
}))

vi.mock('../../components/Layout.jsx', () => ({ default: ({ children }) => <div>{children}</div> }))
vi.mock('../../components/ObsidianVaultSetting.jsx', () => ({ default: () => null }))
vi.mock('../../components/ai/AiAssistant.jsx', () => ({ default: () => null }))

import Settings from '../../pages/Settings.jsx'
import { APP_VERSION, APP_VERSION_LABEL } from '../../config/version.js'

afterEach(() => cleanup())

describe('版本 1.1.0 界面渲染', () => {
  beforeEach(() => {
    Object.assign(mockData, {
      userProfile: { name: 'T', grade: '高一', subject: '数学', motto: '' },
      setUserProfile: vi.fn(),
      aiConfig: { baseUrl: '' },
      setAiConfig: vi.fn(),
      theme: 'light', setTheme: vi.fn(),
      themeFollowSystem: false, setThemeFollowSystem: vi.fn(),
      fontSize: 'md', setFontSize: vi.fn(),
      autoSaveInterval: 5, setAutoSaveInterval: vi.fn(),
      showNotifications: false, setShowNotifications: vi.fn(),
      nodeShape: 'circle', setNodeShape: vi.fn(),
      labelPosition: 'bottom', setLabelPosition: vi.fn(),
      connectionStyle: 'bezier', setConnectionStyle: vi.fn(),
      cardMode: false, toggleCardMode: vi.fn(),
      showGrid: true, toggleGrid: vi.fn(),
      edgeColorMode: 'default', setEdgeColorMode: vi.fn(),
      edgeWidthMode: 'default', setEdgeWidthMode: vi.fn(),
      forceParams: { charge: -300, linkDistance: 150, collisionRadius: 50 },
      setForceParams: vi.fn(),
      exportAllData: vi.fn(() => '{}'),
      importAllData: vi.fn(() => ({ success: true })),
      clearAllCache: vi.fn(),
      notes: [], flashcards: [], graphNodes: [], wrongAnswers: [],
      reviewAlgorithm: 'fsrs', setReviewAlgorithm: vi.fn(),
      interleaved: false, setInterleaved: vi.fn(),
      dailyGoals: { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 3, newCardsTarget: 5 },
      setDailyGoals: vi.fn(),
      getTodayGoalProgress: vi.fn(() => ({ review: { current: 5, target: 20 }, pomodoro: { current: 1, target: 4 }, note: { current: 0, target: 3 }, newCards: { current: 0, target: 5 } })),
      getTodayStudyMinutes: vi.fn(() => 30),
      supabaseUser: null, syncStatus: 'offline', lastSyncAt: null,
      signOut: vi.fn(), manualSync: vi.fn(),
    })
  })

  it('版本模块导出的就是 1.1.0', () => {
    expect(APP_VERSION).toBe('1.1.0')
    expect(APP_VERSION_LABEL).toBe('v1.1.0')
  })

  it('Settings「关于」渲染出 1.1.0', async () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Settings />
      </MemoryRouter>
    )
    // 「关于」区块挂在「高级设置」标签 → 可折叠的「展开高级设置」里
    fireEvent.click(screen.getByText('高级设置'))
    const expander = await screen.findByText('展开高级设置')
    fireEvent.click(expander)
    const label = await screen.findByText('版本')
    const row = label.parentElement
    expect(row.textContent).toContain('1.1.0')
    // 不得再出现修复前那几个互相矛盾的号
    expect(row.textContent).not.toMatch(/2\.0\.0|1\.0\.0/)
  })
})
