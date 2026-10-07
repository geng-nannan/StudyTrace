/**
 * healthVerdict — 设置页「测试连接」的判定归类（C-01）
 *
 * 后端把三种失败分开回报：上游漂移（model_mismatch）、探测未核验（model_unverified）、
 * 环境变量误配（degraded + modelWarning）。界面必须分别显示对应原因，
 * 且误配与未核验都绝不能显示成「连接成功」。
 */
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../lib/supabase.js', () => ({ getAuthHeader: vi.fn(async () => ({})) }))

import { healthVerdict } from '../../services/aiClient.js'

describe('healthVerdict', () => {
  it('上游模型漂移 → 错误，并给出实际与期望模型', () => {
    const v = healthVerdict(null, {
      data: { status: 'model_mismatch', servedModel: 'deepseek-chat', model: 'deepseek-flash' },
    })
    expect(v.kind).toBe('error')
    expect(v.text).toContain('deepseek-chat')
    expect(v.text).toContain('deepseek-flash')
  })

  it('探测未核验 → 错误，明确说明无法确认（不显示成功）', () => {
    const v = healthVerdict(null, {
      data: { status: 'model_unverified', message: '上游未回报实际服务模型，无法确认模型一致性' },
    })
    expect(v.kind).toBe('error')
    expect(v.text).toContain('无法')
    expect(v.text).not.toContain('连接成功')
  })

  it('环境变量误配 → 警告，绝不显示为连接成功', () => {
    const v = healthVerdict(
      {
        status: 'degraded',
        model: 'deepseek-flash',
        configuredModel: 'deepseek-chat',
        modelWarning: { message: 'DEEPSEEK_MODEL=deepseek-chat 与统一目标 deepseek-flash 不一致' },
      },
      null
    )
    expect(v.kind).toBe('warning')
    expect(v.text).toContain('deepseek-chat')
    expect(v.text).not.toContain('连接成功')
  })

  it('模型一致 → 成功，并回报已核验的上游模型', () => {
    const v = healthVerdict(
      { status: 'ok', servedModel: 'deepseek-flash', model: 'deepseek-flash', modelMatch: true },
      null
    )
    expect(v.kind).toBe('success')
    expect(v.text).toContain('deepseek-flash')
  })

  it('无响应体（后端未启动） → 通用错误', () => {
    const v = healthVerdict(null, new Error('Network Error'))
    expect(v.kind).toBe('error')
    expect(v.text).toBeTruthy()
  })
})
