/**
 * 页面四点透视校正（纯几何，零依赖）。
 *
 * 背景（2026-10-30）：拍试卷时页面常带梯形透视 —— 手机没正对纸面，
 * 上下边不等长、左右边不平行。作业帮那类「曲面展平」需要神经网络学
 * 任意曲面的位移场，这里**做不到**也不打算做；本模块只解决几何部分：
 * 给定页面四角，做单应变换把纸面拉成矩形，顺带裁掉桌面和相邻页。
 *
 * 为什么用四点单应而不是自动检测：实测（deliverables/ai-ocr-debug-20260924/sample-8.jpg）
 * 三条无模型路线全部不稳 —— 条带互相关把「去倾斜」误当「展平」、
 * 亮度投影掩膜被阴影判错只覆盖半页、RANSAC 纸边拟合残差 80~185px。
 * 手机实拍的光照不均与相邻页干扰会打碎「纸是亮的、边是直的」这两个前提。
 * 所以这里只做**用户给点、算法算几何**：四点由界面上的手柄拖出来，可靠可预期。
 *
 * 坐标系约定：四角一律用**归一化坐标**（0~1，相对原图宽高）传递，
 * 与显示尺寸解耦，缩略图画布多大都不影响结果。
 */

/** 输出图长边上限：压缩目标是 2048px（COMPRESS_OPTIONS），再大只是白算 */
const MAX_OUTPUT_EDGE = 2200
/** 源图读入前的长边上限：4000×3000 直接读会吃掉 ~48MB 内存 */
const MAX_SOURCE_EDGE = 3000
/** 四边形面积占比低于此值视为误操作（点到了纸面内部），拒绝执行 */
const MIN_AREA_RATIO = 0.12

/**
 * 把任意顺序的四个点排成 [左上, 右上, 右下, 左下]。
 * 用户拖手柄时不保证按顺序传，界面缩放/旋转后顺序也可能乱。
 * 判据：x+y 最小是左上、最大是右下；x−y 最小是右上、最大是左下。
 */
export function orderCorners(points) {
  if (!Array.isArray(points) || points.length !== 4) {
    throw new Error('orderCorners 需要 4 个点')
  }
  const sum = points.map(p => p[0] + p[1])
  const diff = points.map(p => p[0] - p[1])
  const tl = points[sum.indexOf(Math.min(...sum))]
  const br = points[sum.indexOf(Math.max(...sum))]
  const tr = points[diff.indexOf(Math.max(...diff))]
  const bl = points[diff.indexOf(Math.min(...diff))]
  return [tl, tr, br, bl]
}

/** 默认四角：整幅内缩，用户打开编辑器时手柄不至于贴死画面边缘而点不到 */
export function defaultCorners(inset = 0.04) {
  const a = inset
  const b = 1 - inset
  return [[a, a], [b, a], [b, b], [a, b]]
}

/** 归一化四角 → 像素四角 */
export function cornersToPixels(points, width, height) {
  return points.map(([x, y]) => [x * width, y * height])
}

/** 四边形面积（鞋带公式），用来判定用户是否把四个角拖成了一条线 */
export function quadArea(points) {
  let s = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]
    const [x2, y2] = points[(i + 1) % points.length]
    s += x1 * y2 - x2 * y1
  }
  return Math.abs(s) / 2
}

/**
 * 四边形是否有自交（拖成蝴蝶结）——自交时单应矩阵会退化成翻折，必须拦住。
 * 判据用对角线：简单四边形的两条对角线一定相交，自交的则不相交。
 * （不用「邻边叉积异号」，那套判据在共享顶点处会误判。）
 */
export function isSelfIntersecting(points) {
  const [a, b, c, d] = points
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])
  const d1 = cross(a, c, b)
  const d2 = cross(a, c, d)
  const d3 = cross(b, d, a)
  const d4 = cross(b, d, c)
  const straddle = (p, q) => (p > 0 && q < 0) || (p < 0 && q > 0)
  return !(straddle(d1, d2) && straddle(d3, d4))
}

/** 8×8 线性方程组的高斯消元（带部分主元）。矩阵规模固定，不引第三方库 */
function solveLinear8(A, b) {
  const n = 8
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r
    }
    if (Math.abs(A[piv][col]) < 1e-12) return null
    if (piv !== col) {
      const tmpA = A[piv]; A[piv] = A[col]; A[col] = tmpA
      const tmpB = b[piv]; b[piv] = b[col]; b[col] = tmpB
    }
    const pv = A[col][col]
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / pv
      if (!f) continue
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c]
      b[r] -= f * b[col]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]
    for (let c = r + 1; c < n; c++) s -= A[r][c] * x[c]
    x[r] = s / A[r][r]
  }
  return x
}

/**
 * 求 3×3 单应矩阵（返回长度为 9 的数组，最后一维固定为 1）。
 *
 * 方向很重要：入参是 `src`（输出图上的目标矩形四角）和 `dst`（源图上的页面四角），
 * 解出来的矩阵把**输出坐标映射回源图坐标**，也就是反向映射（backward mapping）。
 * 反向映射才不会出现前向映射那种「多个源像素挤到同一目标位置」的空洞，
 * 不需要额外的补洞步骤。
 */
export function solveHomography(src, dst) {
  if (!Array.isArray(src) || src.length !== 4 || !Array.isArray(dst) || dst.length !== 4) {
    throw new Error('solveHomography 需要两组各 4 个点')
  }
  const A = []
  const b = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]
    const [u, v] = dst[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  const h = solveLinear8(A, b)
  if (!h) return null
  if (h.some(v => !Number.isFinite(v))) return null
  return [...h, 1]
}

/** 用单应矩阵把一个点从输出坐标系变换到源图坐标系 */
export function applyHomography(H, x, y) {
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H
  const den = h6 * x + h7 * y + h8
  if (Math.abs(den) < 1e-12) return null
  return [(h0 * x + h1 * y + h2) / den, (h3 * x + h4 * y + h5) / den]
}

/**
 * 按单应矩阵重采样整幅图。
 *
 * 入参/出参都是裸的 `{ data, width, height }`（RGBA 字节 + 尺寸），
 * 不依赖浏览器的 ImageData 构造器 —— 这样 vitest 里能直接用假数据测。
 * 采样约定：像素 (x,y) 的取样中心是 (x+0.5, y+0.5)，恒等变换时能逐像素还原。
 * 越界像素填白：页面外的桌面/相邻页不该被拉进来。
 */
export function warpPixels(source, H, outW, outH, fill = 255) {
  const { data: src, width: sw, height: sh } = source
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H
  const out = new Uint8ClampedArray(outW * outH * 4)

  for (let y = 0; y < outH; y++) {
    const yc = y + 0.5
    const oy1 = h1 * yc + h2
    const oy3 = h4 * yc + h5
    const oy6 = h7 * yc + h8
    let dstIdx = y * outW * 4
    for (let x = 0; x < outW; x++) {
      const xc = x + 0.5
      const den = h6 * xc + oy6
      let sx = -1
      let sy = -1
      if (Math.abs(den) >= 1e-12) {
        sx = (h0 * xc + oy1) / den - 0.5
        sy = (h3 * xc + oy3) / den - 0.5
      }
      if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) {
        out[dstIdx] = fill
        out[dstIdx + 1] = fill
        out[dstIdx + 2] = fill
        out[dstIdx + 3] = 255
      } else {
        const x0 = sx | 0
        const y0 = sy | 0
        const x1 = x0 + 1 < sw ? x0 + 1 : x0
        const y1 = y0 + 1 < sh ? y0 + 1 : y0
        const fx = sx - x0
        const fy = sy - y0
        const i00 = (y0 * sw + x0) * 4
        const i01 = (y0 * sw + x1) * 4
        const i10 = (y1 * sw + x0) * 4
        const i11 = (y1 * sw + x1) * 4
        const w00 = (1 - fx) * (1 - fy)
        const w01 = fx * (1 - fy)
        const w10 = (1 - fx) * fy
        const w11 = fx * fy
        out[dstIdx] = src[i00] * w00 + src[i01] * w01 + src[i10] * w10 + src[i11] * w11
        out[dstIdx + 1] = src[i00 + 1] * w00 + src[i01 + 1] * w01 + src[i10 + 1] * w10 + src[i11 + 1] * w11
        out[dstIdx + 2] = src[i00 + 2] * w00 + src[i01 + 2] * w01 + src[i10 + 2] * w10 + src[i11 + 2] * w11
        out[dstIdx + 3] = 255
      }
      dstIdx += 4
    }
  }
  return { data: out, width: outW, height: outH }
}

/**
 * 校验用户给出的四角，返回可直接用于 warp 的像素坐标；不合格返回 null。
 *
 * 注意：**四角必须已按 [左上, 右上, 右下, 左下] 传入**，这里不做重排。
 * 界面上四个手柄天然绑定固定角色，重排只会把「用户把左上角拖过了右下角」
 * 这种真实错误洗白成一个合法矩形 —— 那才是必须拦住的翻折。
 * 若四角来自自动检测等顺序不可靠的来源，先过一遍 orderCorners。
 *
 * 拦三件事：面积太小（点到了纸内部）、自交（拖成蝴蝶结）、边长过短（拉成一条线）。
 */
export function validateCorners(normalizedCorners, width, height, minAreaRatio = MIN_AREA_RATIO) {
  if (!Array.isArray(normalizedCorners) || normalizedCorners.length !== 4) return null
  const clamped = normalizedCorners.map(([x, y]) => [
    Math.min(1, Math.max(0, x)),
    Math.min(1, Math.max(0, y)),
  ])
  const pixels = cornersToPixels(clamped, width, height)
  if (isSelfIntersecting(pixels)) return null
  if (quadArea(pixels) < width * height * minAreaRatio) return null

  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1])
  const wTop = dist(pixels[0], pixels[1])
  const wBot = dist(pixels[3], pixels[2])
  const hLeft = dist(pixels[0], pixels[3])
  const hRight = dist(pixels[1], pixels[2])
  if (wTop < 32 || wBot < 32 || hLeft < 32 || hRight < 32) return null

  let outW = Math.round(Math.max(wTop, wBot))
  let outH = Math.round(Math.max(hLeft, hRight))
  const ratio = Math.min(1, MAX_OUTPUT_EDGE / Math.max(outW, outH))
  outW = Math.max(32, Math.round(outW * ratio))
  outH = Math.max(32, Math.round(outH * ratio))

  return { pixels, outW, outH }
}

/**
 * 对外入口：按归一化四角把图片文件校正成矩形。
 *
 * 与 rotateImageFile 同构（都返回新 File），失败时**抛错由调用方降级为原图** ——
 * 校正不该成为阻断识别的新单点。
 */
export async function rectifyImageFile(file, normalizedCorners) {
  const bitmap = await createImageBitmap(file)
  try {
    const plan = validateCorners(normalizedCorners, bitmap.width, bitmap.height)
    if (!plan) {
      throw new Error('四角位置不构成有效页面')
    }
    const { pixels, outW, outH } = plan

    // 源图先缩到与输出同量级，避免读 4000×3000 的整幅 ImageData
    const srcScale = Math.min(1, MAX_SOURCE_EDGE / Math.max(bitmap.width, bitmap.height))
    const readW = Math.max(32, Math.round(bitmap.width * srcScale))
    const readH = Math.max(32, Math.round(bitmap.height * srcScale))

    const srcCanvas = document.createElement('canvas')
    srcCanvas.width = readW
    srcCanvas.height = readH
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true })
    srcCtx.imageSmoothingQuality = 'high'
    srcCtx.drawImage(bitmap, 0, 0, readW, readH)
    const srcImage = srcCtx.getImageData(0, 0, readW, readH)

    // 四角同步缩放到读入尺寸
    const scaledCorners = pixels.map(([x, y]) => [x * (readW / bitmap.width), y * (readH / bitmap.height)])
    const dstRect = [[0, 0], [outW, 0], [outW, outH], [0, outH]]
    const H = solveHomography(dstRect, scaledCorners)
    if (!H) throw new Error('页面四角无法构成有效变换')

    const warped = warpPixels(srcImage, H, outW, outH)
    const outCanvas = document.createElement('canvas')
    outCanvas.width = outW
    outCanvas.height = outH
    const outCtx = outCanvas.getContext('2d')
    outCtx.putImageData(new ImageData(warped.data, outW, outH), 0, 0)

    const blob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/jpeg', 0.92))
    if (!blob) throw new Error('导出图片失败')
    const base = file.name.replace(/\.\w+$/, '')
    return new File([blob], `rectified-${base}.jpg`, { type: 'image/jpeg', lastModified: file.lastModified })
  } finally {
    bitmap.close?.()
  }
}

export const PAGE_RECTIFY_LIMITS = {
  MAX_OUTPUT_EDGE,
  MAX_SOURCE_EDGE,
  MIN_AREA_RATIO,
}
