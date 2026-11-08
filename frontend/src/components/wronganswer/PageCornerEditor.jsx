/**
 * 页面四角编辑器 — 手动框出纸面，交给 pageRectify 做透视校正。
 *
 * 为什么不自动找边：实测三条无模型路线在真实手机照片上都不稳
 * （见 lib/pageRectify.js 顶部说明）。而「拖四次手柄」是确定性的，
 * 用户两秒就能做完，比一个 70% 准确率的自动检测更省事 —— 也省得
 * 出错了还要教用户怎么改。
 *
 * 坐标一律用归一化值（0~1）在组件内流转，与显示尺寸解耦：
 * 预览区无论被 CSS 缩成多大，换算回原图的都是同一组比例。
 */
import { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { defaultCorners, validateCorners } from '../../lib/pageRectify.js'
import { useModalA11y } from '../../hooks/useModalA11y.js'

const clamp01 = v => Math.min(1, Math.max(0, v))
const CORNER_LABELS = ['左上', '右上', '右下', '左下']

export default function PageCornerEditor({ open, file, initialCorners, onCancel, onConfirm }) {
  const [corners, setCorners] = useState(() => initialCorners || defaultCorners())
  const [natural, setNatural] = useState(null)
  const [imgError, setImgError] = useState('')
  const [activeIdx, setActiveIdx] = useState(null)
  const imgRef = useRef(null)
  const dragRef = useRef(null)

  // ST-P1-05：焦点圈定 / Esc / 关闭后焦点归还（原来的 window keydown 只管 Esc）
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open, onClose: onCancel })

  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])

  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  // 每次打开都回到「用户上次调好的位置」，没有就用默认内缩
  useEffect(() => {
    if (!open) return
    setCorners(initialCorners || defaultCorners())
    setNatural(null)
    setImgError('')
    setActiveIdx(null)
  }, [open, initialCorners])

  const moveTo = useCallback((clientX, clientY) => {
    const idx = dragRef.current
    const img = imgRef.current
    if (idx === null || !img) return
    const rect = img.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const nx = clamp01((clientX - rect.left) / rect.width)
    const ny = clamp01((clientY - rect.top) / rect.height)
    setCorners(prev => prev.map((c, i) => (i === idx ? [nx, ny] : c)))
  }, [])

  useEffect(() => {
    if (!open) return
    const onMove = (e) => {
      if (dragRef.current === null) return
      e.preventDefault()
      moveTo(e.clientX, e.clientY)
    }
    const onUp = () => {
      if (dragRef.current !== null) setActiveIdx(null)
      dragRef.current = null
    }
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [open, moveTo])

  const startDrag = (idx) => (e) => {
    e.preventDefault()
    e.stopPropagation()
    dragRef.current = idx
    setActiveIdx(idx)
    moveTo(e.clientX, e.clientY)
  }

  const validity = useMemo(() => {
    if (!natural) return null
    return validateCorners(corners, natural.w, natural.h)
  }, [corners, natural])

  if (!open || !file) return null

  const polygon = corners.map(([x, y]) => `${(x * 100).toFixed(2)},${(y * 100).toFixed(2)}`).join(' ')
  const invalidReason = !natural
    ? ''
    : !validity
      ? '四个角围出的区域太小或互相交叉了，把角拖到纸的四个边上'
      : ''

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel() }}
      onKeyDown={onOverlayKeyDown}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-corner-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3 border-b border-gray-100 flex items-center justify-between">
          <div>
            <p id="page-corner-title" className="text-sm font-medium text-gray-800">框出纸面四角</p>
            <p className="text-xs text-gray-400 mt-0.5">
              拖动四个圆点对准纸张的四个角，会把桌面、相邻页和梯形透视一起裁掉
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="取消框选"
            className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1 tap-target"
            title="取消"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-auto bg-gray-900/95 flex items-center justify-center p-4">
          <div className="relative inline-block select-none">
            <img
              ref={imgRef}
              src={url}
              alt={file.name}
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget
                if (el.naturalWidth && el.naturalHeight) {
                  setNatural({ w: el.naturalWidth, h: el.naturalHeight })
                } else {
                  setImgError('这张图读不出尺寸，换一张试试')
                }
              }}
              onError={() => setImgError('图片加载失败，换一张试试')}
              className="block max-h-[62vh] max-w-full rounded-lg"
            />

            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <polygon
                points={polygon}
                fill={validity ? 'rgba(59,130,246,0.16)' : 'rgba(239,68,68,0.16)'}
                stroke={validity ? '#3b82f6' : '#ef4444'}
                strokeWidth="1"
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {corners.map(([x, y], i) => (
              <div
                key={i}
                role="button"
                tabIndex={0}
                aria-label={`${CORNER_LABELS[i]}角`}
                onPointerDown={startDrag(i)}
                className={`absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-2 border-white shadow-md
                  flex items-center justify-center cursor-grab active:cursor-grabbing touch-none
                  ${activeIdx === i ? 'bg-blue-600 scale-110' : 'bg-blue-500 hover:bg-blue-600'}
                  transition-transform`}
                style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                title={`${CORNER_LABELS[i]}角`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white/90" />
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between gap-3">
          <p className={`text-xs flex-1 ${invalidReason || imgError ? 'text-red-600' : 'text-gray-400'}`}>
            {imgError || invalidReason || '提示：纸边超出画面的部分裁不回来，拍的时候留一圈余量'}
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCorners(defaultCorners())}
              className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
            >
              重置
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!validity}
              onClick={() => onConfirm(corners)}
              className={`text-xs px-4 py-1.5 rounded-lg text-white ${
                validity ? 'bg-blue-600 hover:bg-blue-700' : 'bg-gray-300 cursor-not-allowed'
              }`}
            >
              应用裁切
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
