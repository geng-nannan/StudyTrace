/**
 * NoteCompletionGuide — 草稿来源标识测试（E-04 / G-04）
 *
 * AI 生成失败时，切片会退化成「按笔记前几行拼的本地草稿」。
 * 该降级必须与 AI 结果在界面上可区分，不能让用户以为是模型输出。
 */
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@phosphor-icons/react', () => ({
  CheckCircle: () => null,
  Plus: () => null,
}))

import NoteCompletionGuide from '../../components/notes/NoteCompletionGuide.jsx'

function renderGuide(generatedCards) {
  return render(
    <NoteCompletionGuide
      noteId="n1"
      noteKnowledgePointIds={['kp1']}
      allKnowledgePoints={[]}
      flashcardCount={0}
      generatedCards={generatedCards}
      onGenerateCards={vi.fn()}
      onConfirmCards={vi.fn()}
      onSkipDraft={vi.fn()}
    />
  )
}

const aiCards = [
  { front: 'AI 问题 1', back: '答案', _source: 'ai', _noteTruncated: false },
]
const fallbackCards = [
  { front: '本地问题 1', back: '答案', _source: 'local-fallback', _noteTruncated: false },
]

describe('NoteCompletionGuide 草稿来源提示', () => {
  it('AI 成功生成的草稿不显示本地回退提示', () => {
    renderGuide(aiCards)

    expect(screen.getByText(/已为这条知识生成 1 个复习问题/)).toBeInTheDocument()
    expect(screen.queryByText(/本地草稿/)).toBeNull()
  })

  it('本地回退草稿显示来源提示，并说明不是 AI 结果', () => {
    renderGuide(fallbackCards)

    expect(screen.getByText(/本地草稿/)).toBeInTheDocument()
    expect(screen.getByText(/不是 AI/)).toBeInTheDocument()
  })

  it('生成草稿前说明笔记正文会发送给 DeepSeek', () => {
    renderGuide([])

    expect(screen.getByText(/DeepSeek/)).toBeInTheDocument()
  })

  it('笔记被截断时说明只发送了前 256KB', () => {
    renderGuide([{ front: 'Q', back: 'A', _source: 'ai', _noteTruncated: true }])

    expect(screen.getByText(/已截断/)).toBeInTheDocument()
  })
})
