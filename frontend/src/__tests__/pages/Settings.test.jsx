/**
 * Settings 页面验收测试
 *
 * 覆盖：
 * - 首次进入显示外观设置
 * - 四个标签逐一点击不白屏
 * - 通知页不出现"番茄钟""复习算法""BKT"
 * - 学习提醒开关向回调传递布尔值
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Settings from '../../pages/Settings.jsx'

// ─── 可变的 mock store ─────────────────────────────────────────
let mockData = {}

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

afterEach(() => { cleanup(); mockData = {} })

function renderSettings() {
  return render(<MemoryRouter initialEntries={['/settings']}>{React.createElement(Settings)}</MemoryRouter>)
}

describe('Settings 页面', () => {
  beforeEach(() => {
    mockData = {
      userProfile: { name: 'Test', grade: '高一', subject: '数学', motto: '' },
      setUserProfile: vi.fn(),
      aiConfig: { baseUrl: '' },
      setAiConfig: vi.fn(),
      theme: 'light',
      setTheme: vi.fn(),
      themeFollowSystem: false,
      setThemeFollowSystem: vi.fn(),
      fontSize: 'md',
      setFontSize: vi.fn(),
      autoSaveInterval: 5,
      setAutoSaveInterval: vi.fn(),
      showNotifications: false,
      setShowNotifications: vi.fn(),
      nodeShape: 'circle',
      setNodeShape: vi.fn(),
      labelPosition: 'bottom',
      setLabelPosition: vi.fn(),
      connectionStyle: 'bezier',
      setConnectionStyle: vi.fn(),
      cardMode: false,
      toggleCardMode: vi.fn(),
      showGrid: true,
      toggleGrid: vi.fn(),
      edgeColorMode: 'default',
      setEdgeColorMode: vi.fn(),
      edgeWidthMode: 'default',
      setEdgeWidthMode: vi.fn(),
      forceParams: { charge: -300, linkDistance: 150, collisionRadius: 50 },
      setForceParams: vi.fn(),
      exportAllData: vi.fn(() => '{}'),
      importAllData: vi.fn(() => ({ success: true })),
      clearAllCache: vi.fn(),
      notes: [],
      flashcards: [],
      graphNodes: [],
      reviewAlgorithm: 'fsrs',
      setReviewAlgorithm: vi.fn(),
      interleaved: false,
      setInterleaved: vi.fn(),
      dailyGoals: { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 3, newCardsTarget: 5 },
      setDailyGoals: vi.fn(),
      getTodayGoalProgress: vi.fn(() => ({ review: { current: 5, target: 20 }, pomodoro: { current: 1, target: 4 }, note: { current: 0, target: 3 }, newCards: { current: 0, target: 5 } })),
      getTodayStudyMinutes: vi.fn(() => 30),
      wrongAnswers: [],
      supabaseUser: null,
      syncStatus: 'offline',
      lastSyncAt: null,
      signOut: vi.fn(),
      manualSync: vi.fn(),
    }
  })

  it('首次进入显示外观设置', () => {
    renderSettings()
    expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument()
    expect(screen.getByText('节点形状')).toBeInTheDocument()
  })

  it('四个标签逐一点击不白屏', () => {
    renderSettings()
    const tabs = ['外观', '数据备份与恢复', '通知', '高级设置']
    for (const label of tabs) {
      const btn = screen.getByText(label)
      fireEvent.click(btn)
      expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument()
    }
  })

  it('通知页不出现番茄钟、复习算法、BKT', () => {
    renderSettings()
    fireEvent.click(screen.getByText('通知'))
    expect(screen.getByRole('heading', { name: '学习提醒' })).toBeInTheDocument()
    expect(screen.queryByText(/番茄钟/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/复习算法/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/BKT|贝叶斯|知识点掌握追踪/i)).not.toBeInTheDocument()
  })

  it('学习提醒开关将布尔值传给状态更新器，而不是点击事件', () => {
    renderSettings()
    fireEvent.click(screen.getByText('通知'))

    const toggle = screen.getByRole('button', { name: '学习提醒' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)

    expect(mockData.setShowNotifications).toHaveBeenCalledWith(true)
  })

  // 回归：旋钮溢出轨道右外侧（截图里"蓝色药丸 + 旁边一个小白圆"）
  // button 默认 text-align:center，absolute 元素省略 left-* 时会以居中静态位置(24px)为基准，
  // 再叠加 translate-x-6 就把旋钮整个推出轨道；修复为显式 left-1 + 20px 行程。
  it('关闭状态：旋钮锚定 left-1、位移为 0', () => {
    mockData.showNotifications = false
    renderSettings()
    fireEvent.click(screen.getByText('通知'))

    const knob = screen.getByRole('button', { name: '学习提醒' }).querySelector('span')
    expect(knob.className).toMatch(/\bleft-1\b/)
    expect(knob.className).toMatch(/\btranslate-x-0\b/)
  })

  it('开启状态：旋钮保持锚定 left-1、位移 20px（48-20-4），仍留在轨道内', () => {
    mockData.showNotifications = true
    renderSettings()
    fireEvent.click(screen.getByText('通知'))

    const knob = screen.getByRole('button', { name: '学习提醒' }).querySelector('span')
    expect(knob.className).toMatch(/\bleft-1\b/)
    expect(knob.className).toMatch(/\btranslate-x-5\b/)
    expect(knob.className).not.toMatch(/\btranslate-x-6\b/)
  })

  it('数据备份页不含每日番茄钟次数和复习算法', () => {
    renderSettings()
    fireEvent.click(screen.getByText('数据备份与恢复'))
    expect(screen.getByRole('heading', { name: '数据概览' })).toBeInTheDocument()
    expect(screen.queryByText('每日番茄钟次数')).not.toBeInTheDocument()
    expect(screen.queryByText(/复习算法/i)).not.toBeInTheDocument()
  })

  it('高级设置页包含每日目标', () => {
    const { container } = renderSettings()
    fireEvent.click(screen.getByText('高级设置'))
    expect(screen.getByRole('heading', { name: '每日目标' })).toBeInTheDocument()
    // 高级设置内的每日目标包含各项目标条目
    expect(container.textContent).toMatch(/每日番茄钟次数/)
  })
})
