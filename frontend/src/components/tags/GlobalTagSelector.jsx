import { useState, useMemo, useRef, memo } from 'react'
import { useStore } from '../../store/useStore.js'

/**
 * 统一标签选择器 — 从全局标签池读取，支持搜索/创建/颜色/计数
 * @param {string} mode - 'multi' | 'single'
 * @param {string[]} selected - 已选标签名数组
 * @param {function} onChange - 变更回调 (tagNames) => void
 * @param {boolean} allowCreate - 是否允许创建新标签
 * @param {boolean} showCounts - 是否显示引用计数
 */
const GlobalTagSelector = memo(function GlobalTagSelector({ mode = 'multi', selected = [], onChange, allowCreate = true, showCounts = false }) {
  const globalTags = useStore((s) => s.globalTags)
  const addGlobalTag = useStore((s) => s.addGlobalTag)
  const getTagsWithColors = useStore((s) => s.getTagsWithColors)
  const [search, setSearch] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const inputRef = useRef(null)

  // 带颜色的已选标签
  const selectedWithColors = useMemo(() => getTagsWithColors(selected), [selected, globalTags])

  // 过滤后的候选标签（排除已选的）
  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase()
    return globalTags
      .filter(t => !selected.includes(t.name))
      .filter(t => !q || t.name.toLowerCase().includes(q))
      .sort((a, b) => {
        // 搜索匹配度排序：完全匹配 > 开头匹配 > 包含匹配
        const aName = a.name.toLowerCase()
        const bName = b.name.toLowerCase()
        if (aName === q && bName !== q) return -1
        if (bName === q && aName !== q) return 1
        if (aName.startsWith(q) && !bName.startsWith(q)) return -1
        if (bName.startsWith(q) && !aName.startsWith(q)) return 1
        return a.name.localeCompare(bName.name, 'zh-CN')
      })
  }, [globalTags, selected, search])

  // 是否可以创建新标签（搜索词不为空，且不存在同名标签）
  const canCreate = allowCreate && search.trim() && !globalTags.some(t => t.name === search.trim()) && !selected.includes(search.trim())

  const handleSelect = (tagName) => {
    if (mode === 'single') {
      onChange([tagName])
      setIsOpen(false)
      setSearch('')
    } else {
      onChange([...selected, tagName])
      setSearch('')
    }
  }

  const handleCreate = () => {
    const name = search.trim()
    if (!name) return
    addGlobalTag(name)
    if (mode === 'single') {
      onChange([name])
      setIsOpen(false)
    } else {
      onChange([...selected, name])
    }
    setSearch('')
  }

  const handleRemove = (tagName) => {
    onChange(selected.filter(t => t !== tagName))
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && canCreate) {
      e.preventDefault()
      handleCreate()
    }
    if (e.key === 'Backspace' && !search && selected.length > 0) {
      // 删除最后一个已选标签
      handleRemove(selected[selected.length - 1])
    }
    if (e.key === 'Escape') {
      setIsOpen(false)
      setSearch('')
    }
  }

  return (
    <div className="relative">
      {/* 已选标签 + 搜索输入 */}
      <div
        className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 rounded-lg bg-white min-h-[38px] cursor-text hover:border-primary/50 focus-within:ring-2 focus-within:ring-primary/30 focus-within:border-primary/50 transition-all"
        onClick={() => { setIsOpen(true); inputRef.current?.focus() }}
      >
        {selectedWithColors.map(tag => (
          <span
            key={tag.name}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium transition-colors"
            style={{ backgroundColor: tag.color + '20', color: tag.color }}
          >
            {tag.name}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleRemove(tag.name) }}
              aria-label={`移除标签 ${tag.name}`}
              className="text-[10px] opacity-60 hover:opacity-100 leading-none"
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          value={search}
          onChange={e => { setSearch(e.target.value); setIsOpen(true) }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={selected.length === 0 ? '选择或搜索标签...' : ''}
          className="flex-1 min-w-[80px] text-sm border-none outline-none bg-transparent py-0.5"
        />
      </div>

      {/* 下拉候选列表 */}
      {isOpen && (filteredTags.length > 0 || canCreate) && (
        <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg z-50 max-h-[200px] overflow-y-auto">
          {/* 创建新标签选项 */}
          {canCreate && (
            <button
              onClick={handleCreate}
              className="w-full px-3 py-2 text-sm text-left hover:bg-primary/10 flex items-center gap-2 border-b border-gray-100"
            >
              <span className="text-primary font-medium">＋ 创建 "{search.trim()}"</span>
            </button>
          )}
          {/* 候选标签列表 */}
          {filteredTags.map(tag => (
            <button
              key={tag.id}
              onClick={() => handleSelect(tag.name)}
              className="w-full px-3 py-2 text-sm text-left hover:bg-gray-50 flex items-center justify-between transition-colors"
            >
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: tag.color }} />
                <span className="text-gray-700">{tag.name}</span>
              </span>
              {showCounts && tag.counts && (
                <span className="text-[10px] text-gray-400">
                  {Object.entries(tag.counts).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(' · ') || '0'}
                </span>
              )}
            </button>
          ))}
          {filteredTags.length === 0 && !canCreate && (
            <div className="px-3 py-3 text-sm text-gray-400 text-center">没有匹配的标签</div>
          )}
        </div>
      )}

      {/* 点击外部关闭下拉 */}
      {isOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
      )}
    </div>
  )
})

export default GlobalTagSelector
