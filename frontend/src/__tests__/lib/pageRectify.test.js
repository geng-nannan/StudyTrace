/**
 * pageRectify 单测 — 四点透视校正的几何正确性。
 *
 * 只测**纯数值**部分：单应矩阵求解、重采样、四角校验。
 * canvas / createImageBitmap 在 jsdom 里没有实现，rectifyImageFile 与
 * renderCornerPreview 属于浏览器侧胶水，靠 build + 手工验收，不进单测。
 */
import { describe, it, expect } from 'vitest'
import {
  orderCorners,
  defaultCorners,
  cornersToPixels,
  quadArea,
  isSelfIntersecting,
  solveHomography,
  applyHomography,
  warpPixels,
  validateCorners,
} from '../../lib/pageRectify.js'

const UNIT = [[0, 0], [1, 0], [1, 1], [0, 1]]

/** 造一张纯色 RGBA 图，用于重采样测试 */
function solidImage(w, h, rgba) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = rgba[0]
    data[i * 4 + 1] = rgba[1]
    data[i * 4 + 2] = rgba[2]
    data[i * 4 + 3] = rgba[3] ?? 255
  }
  return { data, width: w, height: h }
}

/** 每个像素写入可区分的颜色：R 通道放 x，G 通道放 y */
function indexedImage(w, h) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      data[i] = x
      data[i + 1] = y
      data[i + 2] = 0
      data[i + 3] = 255
    }
  }
  return { data, width: w, height: h }
}

describe('orderCorners', () => {
  it('把乱序四点排成 左上/右上/右下/左下', () => {
    const messy = [[1, 1], [0, 0], [1, 0], [0, 1]]
    expect(orderCorners(messy)).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]])
  })

  it('对已经是正确顺序的输入保持幂等', () => {
    expect(orderCorners(UNIT)).toEqual(UNIT)
  })

  it('非 4 点输入直接抛错', () => {
    expect(() => orderCorners([[0, 0], [1, 1]])).toThrow()
  })
})

describe('defaultCorners', () => {
  it('按 inset 内缩且四角闭合', () => {
    const c = defaultCorners(0.1)
    expect(c[0]).toEqual([0.1, 0.1])
    expect(c[2]).toEqual([0.9, 0.9])
    expect(c).toHaveLength(4)
  })
})

describe('quadArea', () => {
  it('2×3 矩形面积为 6', () => {
    expect(quadArea([[0, 0], [2, 0], [2, 3], [0, 3]])).toBeCloseTo(6)
  })

  it('与顶点绕行方向无关', () => {
    const cw = [[0, 0], [0, 3], [2, 3], [2, 0]]
    expect(quadArea(cw)).toBeCloseTo(6)
  })
})

describe('isSelfIntersecting', () => {
  it('正常四边形不算自交', () => {
    expect(isSelfIntersecting([[0, 0], [1, 0], [1, 1], [0, 1]])).toBe(false)
  })

  it('蝴蝶结形判定为自交', () => {
    expect(isSelfIntersecting([[0, 0], [1, 1], [1, 0], [0, 1]])).toBe(true)
  })
})

describe('cornersToPixels', () => {
  it('归一化坐标按宽高放大', () => {
    expect(cornersToPixels([[0.5, 0.5]], 200, 100)).toEqual([[100, 50]])
  })
})

describe('solveHomography', () => {
  it('同源同目标时退化为单位矩阵', () => {
    const H = solveHomography(UNIT, UNIT)
    expect(H).not.toBeNull()
    expect(H[0]).toBeCloseTo(1, 6)
    expect(H[1]).toBeCloseTo(0, 6)
    expect(H[4]).toBeCloseTo(1, 6)
    expect(H[6]).toBeCloseTo(0, 6)
    expect(H[8]).toBeCloseTo(1, 6)
  })

  it('两倍缩放把中心点映射到 (1,1)', () => {
    const H = solveHomography(UNIT, [[0, 0], [2, 0], [2, 2], [0, 2]])
    const p = applyHomography(H, 0.5, 0.5)
    expect(p[0]).toBeCloseTo(1, 6)
    expect(p[1]).toBeCloseTo(1, 6)
  })

  it('把矩形映射成梯形时，四个角点精确落位', () => {
    const rect = [[0, 0], [100, 0], [100, 100], [0, 100]]
    const trap = [[10, 0], [90, 0], [100, 100], [0, 100]]
    const H = solveHomography(rect, trap)
    rect.forEach((p, i) => {
      const q = applyHomography(H, p[0], p[1])
      expect(q[0]).toBeCloseTo(trap[i][0], 4)
      expect(q[1]).toBeCloseTo(trap[i][1], 4)
    })
  })

  it('退化输入（四点共线）返回 null', () => {
    const H = solveHomography(UNIT, [[0, 0], [1, 0], [2, 0], [3, 0]])
    expect(H).toBeNull()
  })
})

describe('warpPixels', () => {
  it('单位矩阵逐像素还原原图', () => {
    const img = indexedImage(4, 3)
    const H = solveHomography(
      [[0, 0], [4, 0], [4, 3], [0, 3]],
      [[0, 0], [4, 0], [4, 3], [0, 3]],
    )
    const out = warpPixels(img, H, 4, 3)
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 4; x++) {
        const i = (y * 4 + x) * 4
        expect(out.data[i]).toBe(x)
        expect(out.data[i + 1]).toBe(y)
      }
    }
  })

  it('采样到源图之外时填白', () => {
    const img = solidImage(4, 4, [10, 20, 30])
    // 输出坐标整体右移 100px，全部落到源图外
    const H = solveHomography(
      [[0, 0], [4, 0], [4, 4], [0, 4]],
      [[100, 0], [104, 0], [104, 4], [100, 4]],
    )
    const out = warpPixels(img, H, 4, 4)
    expect(out.data[0]).toBe(255)
    expect(out.data[1]).toBe(255)
    expect(out.data[3]).toBe(255)
  })

  it('取一半区域时输出尺寸与内容都跟着变', () => {
    const img = indexedImage(8, 8)
    const H = solveHomography(
      [[0, 0], [4, 0], [4, 4], [0, 4]],
      [[4, 4], [8, 4], [8, 8], [4, 8]],
    )
    const out = warpPixels(img, H, 4, 4)
    expect(out.width).toBe(4)
    expect(out.height).toBe(4)
    expect(out.data[0]).toBe(4)
    expect(out.data[1]).toBe(4)
  })

  it('输出像素数等于 outW × outH', () => {
    const img = solidImage(6, 6, [1, 2, 3])
    const H = solveHomography(UNIT, [[0, 0], [6, 0], [6, 6], [0, 6]])
    const out = warpPixels(img, H, 10, 5)
    expect(out.data.length).toBe(10 * 5 * 4)
  })
})

describe('validateCorners', () => {
  const W = 1000
  const H = 1400

  it('正常四角返回输出尺寸，短边取对边较长者', () => {
    const r = validateCorners([[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]], W, H)
    expect(r).not.toBeNull()
    expect(r.outW).toBe(800)
    expect(r.outH).toBe(1120)
  })

  it('面积过小（点在纸面内部）被拒绝', () => {
    const tiny = [[0.4, 0.4], [0.5, 0.4], [0.5, 0.5], [0.4, 0.5]]
    expect(validateCorners(tiny, W, H)).toBeNull()
  })

  it('拖成蝴蝶结被拒绝', () => {
    const bow = [[0.1, 0.1], [0.9, 0.9], [0.9, 0.1], [0.1, 0.9]]
    expect(validateCorners(bow, W, H)).toBeNull()
  })

  it('超长边会被压到上限之内', () => {
    const r = validateCorners([[0, 0], [1, 0], [1, 1], [0, 1]], 6000, 8000)
    expect(r).not.toBeNull()
    expect(Math.max(r.outW, r.outH)).toBeLessThanOrEqual(2200)
  })

  it('坐标越界自动夹到 [0,1]', () => {
    const r = validateCorners([[-0.2, -0.2], [1.3, -0.1], [1.2, 1.2], [-0.1, 1.1]], W, H)
    expect(r).not.toBeNull()
    expect(r.outW).toBe(W)
    expect(r.outH).toBe(H)
  })
})
