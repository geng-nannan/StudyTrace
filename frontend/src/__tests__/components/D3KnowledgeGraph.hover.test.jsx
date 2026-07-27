import { render, fireEvent, act } from '@testing-library/react'
import { vi } from 'vitest'
import D3KnowledgeGraph from '../../components/D3KnowledgeGraph.jsx'

// jsdom 没有 ResizeObserver，补一个空实现
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const nodes = [
  { id: 'n1', label: '节点一', group: 1 },
  { id: 'n2', label: '节点二', group: 2 },
  { id: 'n3', label: '节点三', group: 3 },
]
const links = [{ source: 'n1', target: 'n2', label: '相关' }]

// 回归测试：鼠标悬停节点不应导致力仿真被重建（图内容"往外弹"的根因）
test('悬停节点不应重建力仿真', async () => {
  const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  // 注意：故意不传 masteryColors 等可选数组 prop（复现 AdaptivePath 页面的用法）
  const { container } = render(
    <D3KnowledgeGraph nodes={nodes} links={links} animating={false} />
  )

  // 等挂载稳定（初次尺寸测量会合法地重建一次）
  await act(async () => { await new Promise(r => setTimeout(r, 150)) })

  const simStartCount = () =>
    logSpy.mock.calls.filter(c => String(c[0]).includes('力仿真启动')).length
  const before = simStartCount()

  const node = container.querySelector('.node-group')
  expect(node).toBeTruthy()

  // 模拟鼠标反复悬停/移出
  for (let i = 0; i < 5; i++) {
    fireEvent.mouseEnter(node)
    fireEvent.mouseLeave(node)
  }
  await act(async () => { await new Promise(r => setTimeout(r, 150)) })

  const after = simStartCount()
  logSpy.mockRestore()

  // 悬停不应产生任何新的力仿真重建
  expect(after).toBe(before)
})
