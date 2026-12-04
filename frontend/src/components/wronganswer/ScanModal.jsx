import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { useDropzone } from 'react-dropzone'
import imageCompression from 'browser-image-compression'
import { useStore } from '../../store/useStore.js'
import '../../config/env.js'
import { useToast } from '../ToastProvider.jsx'
import CuteIcon from '../CuteIcon.jsx'
import PageCornerEditor from './PageCornerEditor.jsx'
import { useModalA11y } from '../../hooks/useModalA11y.js'
import InlineSpinner from '../shared/InlineSpinner.jsx'
import { rectifyImageFile } from '../../lib/pageRectify.js'

const SUBJECTS = ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '道法', '其他']

/** 单次张数上限：必须与后端 aiLimits.images.maxCount 一致 */
const MAX_FILES = 5
/**
 * 「答题卡 + 原卷」模式的两个上传槽位。
 * 每类图片单独设上限，避免用户把 5 张全塞给原卷、答题卡一张都放不下：
 * 题目要看得清（原卷最多 3 页），作答要看得清（答题卡最多 2 页），合计仍受 MAX_FILES 约束。
 */
const SLOTS = [
  {
    key: 'origin',
    title: '① 原卷（题目）',
    hint: '只拍印着题目的试卷，尽量拍全题干、别裁掉题号',
    icon: 'file',
    max: 3,
    accept: 'image/jpeg,image/png',
    emptyText: '拖拽原卷照片到此处，或点击选择',
  },
  {
    key: 'sheet',
    title: '② 答题卡（你的作答）',
    hint: '只拍手写作答的答题卡，让字迹占满画面、拍正拍清楚',
    icon: 'pen',
    max: 2,
    accept: 'image/jpeg,image/png',
    emptyText: '拖拽答题卡照片到此处，或点击选择',
  },
]
/** 原图大小上限（选择阶段拦截，与压缩目标无关） */
const MAX_SIZE = 10 * 1024 * 1024 // 10MB
/** 压缩目标：正常图片压缩到 0.5MB 以内 */
const COMPRESS_OPTIONS = {
  maxWidthOrHeight: 2048,
  maxSizeMB: 0.5,
  useWebWorker: true,
}
/** 服务端硬限制（backend/src/utils/aiLimits.js）：单张解码 4MB、批次解码 12MB */
const MAX_DECODED_BYTES_PER_IMAGE = 4 * 1024 * 1024
const MAX_DECODED_BYTES_TOTAL = 12 * 1024 * 1024

const MB = 1024 * 1024

/**
 * 按角度旋转图片文件（返回新 File）。
 * 2026-09-24 实例：微信传输/裁剪后的照片像素可能是倒置的（EXIF Orientation=1，
 * 无方向信息可自动纠正），而倒置图会让 OCR 把选项方位搞反（选 D 识别成 A）。
 * 因此提供手动旋转，在上传前于像素层面转正。
 */
async function rotateImageFile(file, degrees) {
  if (!degrees) return file
  const bitmap = await createImageBitmap(file)
  const rad = (degrees * Math.PI) / 180
  const swap = degrees % 180 !== 0
  const canvas = document.createElement('canvas')
  canvas.width = swap ? bitmap.height : bitmap.width
  canvas.height = swap ? bitmap.width : bitmap.height
  const ctx = canvas.getContext('2d')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(rad)
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
  bitmap.close?.()
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92))
  if (!blob) return file
  return new File([blob], `rotated-${degrees}-${file.name.replace(/\.\w+$/, '')}.jpg`, { type: 'image/jpeg' })
}

/** 缩略图 key：文件名 + 体积在同一槽位内足以区分不同照片 */
const fileKey = (file) => `${file.name}-${file.size}`

/**
 * HTTP 200 也可能返回 { error, code }。抛出时必须带上后端业务 code，
 * 否则 catch 里按 code 分派的提示（如 ORIGIN_NO_QUESTIONS）会退化成一句干巴巴的 message。
 */
function throwIfApiError(result) {
  if (!result?.error) return
  const err = new Error(result.error)
  if (result.code) err.code = result.code
  throw err
}

/* ── 取消 / 错误提示（契约 §2.7 取消、§2.8 错误码表、§5.1 UI 契约） ────────── */

/**
 * 取消等待时的提示语。
 * 请求可能已经发出、上游可能仍在处理，所以只能说「不再等待、结果不采用」，
 * **不得**声称「已停止上游处理」这类做不到的承诺。
 */
export const SCAN_CANCELLED_MESSAGE =
  '已取消等待本次识别，这次的结果不会被采用。可以调整图片后重新开始识别。'

/** fetch 被 abort 时抛出的错误（DOMException.name === 'AbortError'） */
export function isAbortError(err) {
  return !!err && (err.name === 'AbortError' || err.code === 'ABORT_ERR')
}

/**
 * 401/403 优先解释为「应用登录 / 本机配对」，指向应用自身的设置入口，
 * 普通用户只看前半句即可操作。
 * 后半句按产品决策（2026-10-24）补回自部署自救路径：认证失败在自部署场景
 * 往往是后端 AI 密钥失效，只指向「服务配对」会把维护者卡住。
 * 仍不写任何准确率/成功率数字，也不引导普通用户改配置。
 */
const AUTH_MESSAGE =
  '登录状态已失效，请重新登录后重试。若使用本机模式，请到「设置 → 高级 → 服务配对」检查配对是否仍然有效。' +
  '以上处理后仍提示认证失败时，通常是后端 AI 密钥失效：自部署/维护者可检查 backend/.env 中的 DEEPSEEK_API_KEY_1 是否有效，修改后重启后端服务'
/** 部署方/AI 服务配置问题：归入维护者诊断，不引导普通用户去动配置或密钥 */
const MAINTAINER_MESSAGE =
  '维护者诊断：后端请求的 AI 模型与部署配置不一致。这属于服务端配置问题，请联系维护者处理，普通用户无需改动任何配置'
const RATE_MESSAGE = '请求过于频繁，请稍后重试'
const TIMEOUT_MESSAGE = '识别超时，请减少图片数量后重试'
const BUSY_MESSAGE = 'AI 服务排队已满，请稍后重试'
const OUTPUT_INVALID_MESSAGE = 'AI 返回格式异常，请重试'
const IMAGE_MESSAGE = '图片过多或过大：请减少图片数量，或压缩图片后重试'
const REJECTED_MESSAGE =
  '图片识别请求被拒绝。可能原因：\n' +
  '• 图片过大或过多：请减少图片数量后重试\n' +
  '• 图片质量问题：请确保是清晰的试卷照片\n' +
  '• 若以上均无问题，可能是 AI 服务暂时不可用，请稍后重试'
/** 既有文案（契约要求保持不变）：原卷槽位里没有题目 */
const ORIGIN_EMPTY_MESSAGE =
  '原卷上没有识别到题目。请确认「原卷」槽位放的是印有题目的试卷照片，题目拍全、题号拍清楚后重试'
/** 未知错误的通用可重试提示 */
const RETRY_SUFFIX = '请稍后重试；若反复失败，可减少图片数量或改用手动录入。'

/** 业务错误码 → 用户可执行提示（契约 §2.8） */
const MESSAGE_BY_CODE = {
  AUTH_REQUIRED: AUTH_MESSAGE,
  MODEL_CONFIG_MISMATCH: MAINTAINER_MESSAGE,
  RATE_LIMITED: RATE_MESSAGE,
  AI_TIMEOUT: TIMEOUT_MESSAGE,
  AI_BUSY: BUSY_MESSAGE,
  AI_OUTPUT_INVALID: OUTPUT_INVALID_MESSAGE,
  ORIGIN_NO_QUESTIONS: ORIGIN_EMPTY_MESSAGE,
  TOO_MANY_IMAGES: IMAGE_MESSAGE,
  IMAGE_TOO_LARGE: IMAGE_MESSAGE,
  IMAGES_TOO_LARGE_TOTAL: IMAGE_MESSAGE,
}

/** HTTP 状态兜底（顺序在错误码之后、message 之前） */
const MESSAGE_BY_STATUS = {
  400: REJECTED_MESSAGE,
  401: AUTH_MESSAGE,
  403: AUTH_MESSAGE,
  413: IMAGE_MESSAGE,
  429: RATE_MESSAGE,
  502: OUTPUT_INVALID_MESSAGE,
  503: BUSY_MESSAGE,
  504: TIMEOUT_MESSAGE,
}

/**
 * 后端或上游可能把「改 .env / 换 API Key」这类部署方诊断塞进 message。
 * 普通用户既没有那个文件也不该碰密钥，这类原文一律不透传。
 */
const DEPLOY_ONLY_HINT = /(\.env|api[_\s-]?key|密钥)/i

function safeDetail(message) {
  const text = typeof message === 'string' ? message.trim() : ''
  if (!text || DEPLOY_ONLY_HINT.test(text)) return ''
  return text.replace(/[。；;]\s*$/, '')
}

/**
 * 把一次识别失败映射成用户可执行的中文提示。
 * 优先级：业务错误码（err.code）→ HTTP 状态（err.status）→ message 里的状态码 → 通用可重试提示。
 */
export function mapScanError(err) {
  const code = err?.code
  if (code && MESSAGE_BY_CODE[code]) return MESSAGE_BY_CODE[code]

  const status = err?.status
  if (status && MESSAGE_BY_STATUS[status]) return MESSAGE_BY_STATUS[status]

  const message = typeof err?.message === 'string' ? err.message : ''
  const statusInMessage = message.match(/(?:^|\D)(400|401|403|413|429|502|503|504)(?:\D|$)/)
  if (statusInMessage) return MESSAGE_BY_STATUS[Number(statusInMessage[1])]

  const detail = safeDetail(message)
  return detail ? `${detail}。${RETRY_SUFFIX}` : RETRY_SUFFIX
}

/**
 * 过期响应判据（A13）：只有「仍是当前令牌」「请求没有被 abort」「响应批次号与当前活动批次一致」
 * 三个条件都成立，才允许写入结果（否则不得写状态、不得触发上层保存）。
 * batchId 由后端在响应里下发，请求发出时客户端还不知道，所以首个响应（活动批次为 null）总是接受。
 */
export function shouldAcceptScanResponse({
  requestToken, currentToken, aborted, responseBatchId, activeBatchId,
}) {
  if (requestToken !== currentToken) return false
  if (aborted) return false
  if (activeBatchId && responseBatchId && activeBatchId !== responseBatchId) return false
  return true
}

/**
 * 观测日志（契约 §2.7：SC-11 取消 / SC-14 可比较评测记录）：
 * 只记批次、阶段、耗时、题数、prompt 版本与错误码。
 * **绝不记**图片 Base64、凭证、题干全文——日志会留在用户机器上。
 */
function logScan(phase, { batchId, elapsedMs, count, code, promptVersion, mode } = {}) {
  const parts = [`阶段=${phase}`]
  if (mode) parts.push(`mode=${mode}`)
  if (batchId) parts.push(`batchId=${batchId}`)
  if (elapsedMs != null) parts.push(`耗时=${elapsedMs}ms`)
  if (count != null) parts.push(`题数=${count}`)
  // promptVersion 由后端下发（当前 'scan-v2'）：换 prompt 后必须还能区分「哪一版prompt 的结果」
  if (promptVersion) parts.push(`promptVersion=${promptVersion}`)
  if (code) parts.push(`code=${code}`)
  console.info(`[ScanModal] ${parts.join(' ')}`)
}

/**
 * 单个上传槽位。答题卡的识别质量取决于「题号能否看清、字迹是否占满画面」，
 * 因此原卷槽位与答题卡槽位要给不同的拍摄指引，而不是混在一个拖拽区里。
 */
function ScanSlot({
  slot, files, onAdd, onRemove, onRotate, onRectify, rotations, rectifiedKeys = [],
  disabled, totalCount, maxTotal, error,
}) {
  const onDrop = useCallback((accepted, rejections = []) => {
    if (rejections.length > 0) {
      const codes = rejections.flatMap(r => (r.errors || []).map(e => e.code))
      if (codes.includes('file-too-large')) onAdd(null, `单张图片不能超过 ${MAX_SIZE / MB}MB`)
      if (codes.includes('file-invalid-type')) onAdd(null, '只支持 JPG / PNG 图片')
      // react-dropzone 的 maxFiles 会静默丢掉多出来的图，必须说清「只收了几张」
      if (codes.includes('too-many-files')) {
        onAdd(null, `「${slot.title}」最多 ${slot.max} 张，请分次选择`)
      }
    }
    if (accepted.length === 0) return
    if (files.length + accepted.length > slot.max) {
      onAdd(null, `「${slot.title}」最多 ${slot.max} 张（已选 ${files.length} 张）`)
      return
    }
    if (totalCount + accepted.length > maxTotal) {
      onAdd(null, `原卷 + 答题卡合计最多 ${maxTotal} 张，当前已选 ${totalCount} 张`)
      return
    }
    onAdd(accepted)
  }, [files.length, onAdd, slot.max, slot.title, totalCount, maxTotal])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/jpeg': [], 'image/png': [] },
    maxSize: MAX_SIZE,
    maxFiles: slot.max,
    disabled,
  })

  return (
    <div className="rounded-xl border border-gray-200 p-3 bg-white">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-gray-700 inline-flex items-center gap-1.5">
          <CuteIcon name={slot.icon} size={15} />{slot.title}
        </span>
        <span
          data-testid={`slot-count-${slot.title}`}
          className={`text-xs ${files.length >= slot.max ? 'text-amber-600' : 'text-gray-400'}`}
        >
          {files.length}/{slot.max}
        </span>
      </div>

      <div
        {...(disabled ? {} : getRootProps())}
        className={`border-2 border-dashed rounded-lg px-4 py-6 text-center transition-all ${
          disabled
            ? 'border-gray-200 bg-gray-100 cursor-not-allowed opacity-60'
            : isDragActive
              ? 'border-primary bg-primary/5 cursor-pointer'
              : 'border-gray-300 hover:border-gray-400 bg-gray-50 cursor-pointer'
        }`}
      >
        {!disabled && <input {...getInputProps()} aria-label={`选择${slot.title}图片`} />}
        <CuteIcon name={isDragActive ? 'upload' : slot.icon} size={26} className="mx-auto text-gray-400" />
        <p className="text-xs text-gray-500 mt-1.5">
          {isDragActive ? '释放图片开始上传' : slot.emptyText}
        </p>
        <p className="text-xs text-gray-400 mt-0.5">{slot.hint}</p>
      </div>

      {error && (
        <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5 mt-2">
          {error}
        </p>
      )}

      {files.length > 0 && (
        <div className="grid grid-cols-3 gap-2 mt-2">
          {files.map((file, i) => {
            const key = fileKey(file)
            const deg = rotations[key] || 0
            const thumb = file.__thumb
            const rectified = rectifiedKeys.includes(key)
            return (
              <div key={key} className="relative group aspect-square rounded-lg overflow-hidden bg-gray-100">
                {thumb ? (
                  <img
                    src={thumb}
                    alt={file.name}
                    className="w-full h-full object-cover transition-transform duration-200"
                    style={deg ? { transform: `rotate(${deg}deg)` } : undefined}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-300">
                    <CuteIcon name="image" size={22} />
                  </div>
                )}
                {!disabled && (
                  <>
                    <button
                      type="button"
                      onClick={() => onRotate(file)}
                      className="absolute top-1 left-1 w-6 h-6 bg-gray-800/80 text-white rounded-full
                        text-xs flex items-center justify-center opacity-0 group-hover:opacity-100
                        focus:opacity-100 focus-visible:ring-2 focus-visible:ring-white
                        transition-opacity hover:bg-gray-900"
                      aria-label={`旋转图片 ${file.name} 90°`}
                      title="旋转 90°（照片方向不对时点这里）"
                    >
                      ⟳
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(i)}
                      className="absolute top-1 right-1 w-6 h-6 bg-red-500 text-white rounded-full
                        text-xs flex items-center justify-center opacity-0 group-hover:opacity-100
                        focus:opacity-100 focus-visible:ring-2 focus-visible:ring-white
                        transition-opacity hover:bg-red-600"
                      aria-label={`移除图片 ${file.name}`}
                      title="移除图片"
                    >
                      ✕
                    </button>
                    <button
                      type="button"
                      onClick={() => onRectify(file)}
                      className="absolute bottom-6 left-1 h-5 px-1.5 bg-blue-600/90 text-white rounded-md
                        text-[10px] leading-none flex items-center justify-center opacity-0
                        group-hover:opacity-100 focus:opacity-100 focus-visible:ring-2 focus-visible:ring-white
                        transition-opacity hover:bg-blue-700"
                      aria-label={`框选校正图片 ${file.name} 的纸面四角`}
                      title="框出纸面四角，裁掉桌面背景与梯形透视"
                    >
                      校边
                    </button>
                  </>
                )}
                {rectified && (
                  <span className="absolute bottom-6 right-1 text-[10px] leading-none px-1 py-0.5 rounded bg-blue-600 text-white">
                    已校
                  </span>
                )}
                <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-[10px] px-1 py-0.5 truncate">
                  {file.name}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function ScanModal({ open, onClose, onComplete }) {
  // ST-P1-05：焦点圈定 / Esc / 关闭后焦点归还
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open, onClose })
  const [scanMode, setScanMode] = useState('single')
  // 只保留 setter：当前没有消费方读取 activeSlot，但切换槽位仍需写入状态
  const [, setActiveSlot] = useState('origin')
  const [slotErrors, setSlotErrors] = useState({})
  const [filesBySlot, setFilesBySlot] = useState(() => ({ origin: [], sheet: [], single: [] }))
  // 每张图的旋转角度（key = fileKey），用于纠正倒置/侧躺照片
  const [rotations, setRotations] = useState({})
  // 每张图的校边四角（key = fileKey，值为归一化 [[x,y] 乘 4]），上传时据此做透视校正
  const [rectifyCorners, setRectifyCorners] = useState({})
  // 正在编辑四角的文件；null 表示四角编辑器关闭
  const [rectifyTarget, setRectifyTarget] = useState(null)
  // 取消提示单独存本地状态：用户主动取消不是「失败」，不该占用红色错误框
  const [cancelNotice, setCancelNotice] = useState('')

  /* A13：请求令牌 / AbortController / 已落地批次号。
     用 ref 而非 state，是因为它们不参与渲染，却必须在 await 之间读到最新值
     （同一个闭包里的 state 永远是发起时的旧值，挡不住迟到的响应）。 */
  const scanTokenRef = useRef(0)
  const abortRef = useRef(null)
  const activeBatchIdRef = useRef(null)
  const scanStartedAtRef = useRef(0)

  /**
   * 作废在途请求：令牌自增让所有迟到响应失效，再 abort 让后端/网络层尽快停下。
   * 取消、关闭弹窗、组件卸载都走这里（契约 §2.7）。
   */
  const abortInFlight = useCallback(() => {
    scanTokenRef.current += 1
    activeBatchIdRef.current = null
    const controller = abortRef.current
    abortRef.current = null
    if (controller && !controller.signal.aborted) controller.abort()
  }, [])

  const toast = useToast()
  const setScanningStatus = useStore(s => s.setScanningStatus)
  const scanningStatus = useStore(s => s.scanningStatus)
  const [isScanning, setIsScanning] = useState(false)
  const [subject, setSubject] = useState('')

  const isPaired = scanMode === 'paired'

  // 缩略图 objectURL 由「当前文件列表」派生，避免文件增删后留下泄漏的 blob URL
  const liveThumbs = useMemo(() => {
    const map = {}
    Object.values(filesBySlot).flat().forEach(f => {
      if (f.__thumb) map[fileKey(f)] = f.__thumb
    })
    return map
  }, [filesBySlot])

  // Reset state when modal opens/closes
  const resetState = useCallback(() => {
    setFilesBySlot({ origin: [], sheet: [], single: [] })
    setSubject('')
    setIsScanning(false)
    setRotations({})
    setRectifyCorners({})
    setRectifyTarget(null)
    setSlotErrors({})
    setScanMode('single')
    setActiveSlot('origin')
    setScanningStatus({ isScanning: false, progress: '', lastResult: null, error: null })
    // Revoke any object URLs
    Object.values(liveThumbs).forEach(url => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    })
  }, [setScanningStatus, liveThumbs])

  const handleClose = useCallback(() => {
    // 契约 §2.7 / A13：关闭弹窗必须中止在途请求，否则迟到的响应会写进已经关掉的面板
    abortInFlight()
    resetState()
    onClose()
  }, [abortInFlight, onClose, resetState])

  // 组件卸载（父级直接卸载本弹窗）同样要中止在途请求，避免对已卸载组件 setState
  useEffect(() => () => abortInFlight(), [abortInFlight])

  /**
   * 取消等待本次识别（契约 §2.7）。
   * 与「关闭」的区别：弹窗保持打开、已选图片与科目都不清空，用户可以直接重试。
   * 措辞上只承诺「不再等待、结果不采用」——请求可能已经发出、上游可能仍在处理，
   * 所以**不得**声称「已停止上游处理」。
   */
  const handleCancelScan = useCallback(() => {
    abortInFlight()
    // in-flight 的 catch 也会走一遍取消分支，但那里可能因为字段时序读不到最新状态，
    // 这里同步落一次，保证按钮点下去界面立刻有反馈
    setScanningStatus({ isScanning: false, progress: '', error: null })
    setIsScanning(false)
    setCancelNotice(SCAN_CANCELLED_MESSAGE)
  }, [abortInFlight, setScanningStatus])

  /**
   * 加入文件（在槽位内完成上限判断，这里只负责落盘 + 生成缩略图）。
   * 把原图挂在 File 对象的 __thumb 上，是为了让「跨槽位移动文件」不丢缩略图。
   */
  const addFiles = useCallback((slotKey, acceptedFiles) => {
    const withThumbs = acceptedFiles.map(f => {
      const next = new File([f], f.name, { type: f.type, lastModified: f.lastModified })
      next.__thumb = URL.createObjectURL(f)
      return next
    })
    setFilesBySlot(prev => ({ ...prev, [slotKey]: [...prev[slotKey], ...withThumbs] }))
    setSlotErrors(prev => (prev[slotKey] ? { ...prev, [slotKey]: null } : prev))
  }, [])

  /** 槽位内的校验拒绝（张数/体积/类型）只在对应槽位就地提示，不弹全局 toast */
  const reportSlotError = useCallback((slotKey, message) => {
    setSlotErrors(prev => ({ ...prev, [slotKey]: message }))
  }, [])

  const removeFile = useCallback((slotKey, index) => {
    const target = (filesBySlot[slotKey] || [])[index]
    if (target?.__thumb) URL.revokeObjectURL(target.__thumb)
    setFilesBySlot(prev => ({ ...prev, [slotKey]: prev[slotKey].filter((_, i) => i !== index) }))
  }, [filesBySlot])

  /** 顺时针旋转 +90°（缩略图即时预览，上传时按此角度在像素层面转正） */
  const rotateImage = useCallback((file) => {
    const key = fileKey(file)
    setRotations(prev => ({ ...prev, [key]: ((prev[key] || 0) + 90) % 360 }))
  }, [])

  /** 打开四角编辑器 */
  const openRectify = useCallback((file) => setRectifyTarget(file), [])

  /**
   * 确认四角：这里只记录参数，真正的重采样留到点「开始识别」时做。
   * 用户可能反复调四个角，每调一次就重算一张全尺寸图是纯浪费。
   */
  const confirmRectify = useCallback((corners) => {
    const file = rectifyTarget
    if (!file) return
    setRectifyCorners(prev => ({ ...prev, [fileKey(file)]: corners }))
    setRectifyTarget(null)
  }, [rectifyTarget])

  /** 切模式时保留另一类图片：单张扫描里选的那一摞通常就是答题卡 */
  const switchMode = useCallback((mode) => {
    if (mode === scanMode) return
    setScanMode(mode)
    setSlotErrors({})
    if (mode === 'paired') {
      setFilesBySlot(prev => ({ ...prev, origin: prev.origin.length ? prev.origin : prev.single, single: [] }))
      setActiveSlot('origin')
    } else {
      setFilesBySlot(prev => ({ ...prev, single: prev.single.length ? prev.single : prev.sheet, sheet: [] }))
    }
  }, [scanMode])

  const canStart = subject && !isScanning && (isPaired
    ? filesBySlot.origin.length > 0 && filesBySlot.sheet.length > 0
    : filesBySlot.single.length > 0)

  const handleStartScan = useCallback(async () => {
    if (!canStart) return

    // 每次开扫都是一次新批次：旧的在途请求先作废，再取新令牌与控制器
    abortInFlight()
    const controller = new AbortController()
    abortRef.current = controller
    const token = scanTokenRef.current
    const signal = controller.signal
    scanStartedAtRef.current = Date.now()
    setCancelNotice('')

    setIsScanning(true)
    setScanningStatus({ isScanning: true, progress: '正在压缩图片...', lastResult: null, error: null })

    try {
      // 分组顺序即上传顺序：AI 回报的「第 N 张」按这里数，原卷与答题卡分别从 1 起算
      const originSource = isPaired ? filesBySlot.origin : []
      const sheetSource = isPaired ? filesBySlot.sheet : filesBySlot.single
      const totalSource = originSource.length + sheetSource.length

      // Step 0: 应用用户旋转（倒置/侧躺照片会让 OCR 把选项方位搞反，必须在像素层面转正）
      setScanningStatus({ isScanning: true, progress: '正在校正图片方向...', lastResult: null, error: null })
      const prepGroup = async (list, label, offset) => {
        const upright = []
        for (let i = 0; i < list.length; i++) {
          const file = list[i]
          const key = fileKey(file)
          let next = file
          const deg = rotations[key] || 0
          if (deg) {
            try {
              next = await rotateImageFile(file, deg)
            } catch (rotateErr) {
              console.warn('图片旋转失败，使用原图:', rotateErr)
            }
          }
          // 校边必须排在旋转之后：四角是按「转正后看到的画面」框出来的
          const quad = rectifyCorners[key]
          if (quad) {
            setScanningStatus({ progress: `${label}正在校边 (${offset + i + 1}/${totalSource})...` })
            try {
              next = await rectifyImageFile(next, quad)
            } catch (rectifyErr) {
              console.warn('页面校正失败，使用原图:', rectifyErr)
            }
          }
          upright.push(next)
        }

        // Step 1: Compress images（识别质量取决于长边像素，压缩目标 2048px / 0.5MB）
        const compressed = []
        for (let i = 0; i < upright.length; i++) {
          setScanningStatus({ progress: `${label}正在压缩图片 (${offset + i + 1}/${totalSource})...` })
          try {
            compressed.push(await imageCompression(upright[i], COMPRESS_OPTIONS))
          } catch (compressErr) {
            console.warn(`图片压缩失败，使用原图: ${upright[i].name}`, compressErr)
            compressed.push(upright[i])
          }
        }

        // Step 1.5: 本地预检——压缩失败会退回原图，超限时不必发出必然被拒的请求
        const oversizeIndex = compressed.findIndex(f => f.size > MAX_DECODED_BYTES_PER_IMAGE)
        if (oversizeIndex >= 0) {
          const oversize = new Error(
            `「${label}」第 ${oversizeIndex + 1} 张图片超过 4MB（服务端单图上限）。请压缩该图或重新拍摄后再识别`
          )
          // 本地预检错误已经是给用户看的最终文案，catch 里原样透传（不叠加通用重试后缀）
          oversize.code = 'SCAN_LOCAL_PRECHECK'
          throw oversize
        }
        return compressed
      }

      const originReady = await prepGroup(originSource, isPaired ? '原卷' : '试卷照片', 0)
      const sheetReady = await prepGroup(sheetSource, isPaired ? '答题卡' : '', originReady.length)
      const allReady = [...originReady, ...sheetReady]

      const totalBytes = allReady.reduce((sum, f) => sum + f.size, 0)
      if (totalBytes > MAX_DECODED_BYTES_TOTAL) {
        const oversizeTotal = new Error(
          `图片总大小超过 12MB（服务端单次上限）。请减少张数或压缩后再识别`
        )
        oversizeTotal.code = 'SCAN_LOCAL_PRECHECK'
        throw oversizeTotal
      }

      // Step 2: Convert to base64
      setScanningStatus({ progress: '正在准备上传...' })
      const toBase64 = (file) => new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('FileReader 读取失败'))
        reader.readAsDataURL(file)
      })

      const { default: aiClient } = await import('../../services/aiClient.js')

      /**
       * A13：只有「仍是当前令牌」「请求没被 abort」「批次号与当前活动批次一致」
       * 三条都成立才允许落地结果。令牌在取消/关闭/重新开扫时自增，
       * 因此任何迟到响应到这里都会返回 false，既不写状态也不触发上层保存。
       */
      const acceptResponse = (data) => {
        const accepted = shouldAcceptScanResponse({
          requestToken: token,
          currentToken: scanTokenRef.current,
          aborted: signal.aborted,
          responseBatchId: data?.batchId,
          activeBatchId: activeBatchIdRef.current,
        })
        if (accepted) {
          if (data?.batchId != null) activeBatchIdRef.current = data.batchId
        } else {
          logScan('stale_response_dropped', { batchId: data?.batchId })
        }
        return accepted
      }

      if (isPaired) {
        // Step 3: 两轮识别——原卷出题目、答题卡出答案，由后端按题号对应
        setScanningStatus({
          progress: 'AI 正在识别原卷题目...（两轮识别需要 60-90 秒）',
          lastResult: null,
        })
        const [originImages, sheetImages] = await Promise.all([
          Promise.all(originReady.map(toBase64)),
          Promise.all(sheetReady.map(toBase64)),
        ])
        const result = await aiClient.wrongAnswerPaired({ originImages, sheetImages, subject }, { signal })
        throwIfApiError(result)
        if (!result.success || !result.data) throw new Error('AI 返回数据格式异常')
        if (!acceptResponse(result.data)) return

        logScan('done', {
          batchId: result.data.batchId,
          elapsedMs: Date.now() - scanStartedAtRef.current,
          count: result.data.questions?.length,
          promptVersion: result.data.promptVersion,
          mode: result.data.mode,
        })
        setScanningStatus({ isScanning: false, progress: '', lastResult: result.data, error: null })
        if (onComplete) onComplete({ ...result.data, subject })
      } else {
        // Step 3: 单批识别（题目与手写作答在同一批图里）
        setScanningStatus({ progress: 'AI 正在识别题目...（可能需要 30-60 秒）' })
        const base64Images = await Promise.all(allReady.map(toBase64))
        const result = await aiClient.wrongAnswer({ images: base64Images, subject }, { signal })
        throwIfApiError(result)
        if (!result.success || !result.data) throw new Error('AI 返回数据格式异常')
        if (!acceptResponse(result.data)) return

        logScan('done', {
          batchId: result.data.batchId,
          elapsedMs: Date.now() - scanStartedAtRef.current,
          count: result.data.questions?.length,
          promptVersion: result.data.promptVersion,
          mode: result.data.mode,
        })
        setScanningStatus({
          isScanning: false,
          progress: '',
          lastResult: result.data,
          error: null,
        })
        if (onComplete) onComplete({ ...result.data, subject })
      }
    } catch (err) {
      // 用户取消 / 关闭弹窗导致的 abort 不是失败：只提示「不再等待」，不占用红色错误框
      if (isAbortError(err) || signal.aborted) {
        logScan('cancelled', { elapsedMs: Date.now() - scanStartedAtRef.current })
        setScanningStatus({ isScanning: false, progress: '', error: null })
        setCancelNotice(SCAN_CANCELLED_MESSAGE)
        return
      }
      console.error('扫描失败:', err)
      logScan('failed', {
        elapsedMs: Date.now() - scanStartedAtRef.current,
        code: err?.code || err?.status,
      })
      // 本地预检的文案本身就是最终提示（含具体是哪一张、多少 MB），原样透传；
      // 其余一律走错误码映射：401/403 是应用登录问题，绝不引导用户去改 .env 或 API Key
      const errorMsg = err?.code === 'SCAN_LOCAL_PRECHECK'
        ? err.message
        : mapScanError(err)
      setScanningStatus({
        isScanning: false,
        progress: '',
        error: errorMsg,
      })
      toast.error('扫描失败：' + errorMsg.split('\n')[0])
    } finally {
      setIsScanning(false)
      if (abortRef.current === controller) abortRef.current = null
    }
  }, [canStart, isPaired, filesBySlot, subject, rotations, rectifyCorners, setScanningStatus, onComplete, toast, abortInFlight])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      onClick={handleClose}
      onKeyDown={onOverlayKeyDown}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-modal-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 id="scan-modal-title" className="text-lg font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="camera" size={19} />扫描试卷</h2>
          <button
            onClick={handleClose}
            aria-label={isScanning ? '关闭并取消本次识别' : '关闭扫描'}
            title={isScanning ? '关闭并取消本次识别' : '关闭'}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* 扫描模式：决定「题目」与「作答」是否分开上传 */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { key: 'single', label: '单张扫描', desc: '题目和作答在同一批照片里' },
              { key: 'paired', label: '答题卡 + 原卷', desc: '题目与作答分开拍，按题号对应' },
            ].map(m => {
              const on = scanMode === m.key
              return (
                <button
                  key={m.key}
                  type="button"
                  disabled={isScanning}
                  onClick={() => switchMode(m.key)}
                  className={`text-left rounded-xl border p-3 transition-all ${
                    on
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  } ${isScanning ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  <p className={`text-sm font-medium ${on ? 'text-primary' : 'text-gray-700'}`}>{m.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{m.desc}</p>
                </button>
              )
            })}
          </div>

          {isPaired ? (
            <>
              <p className="text-xs text-gray-400 leading-relaxed -mt-1">
                原卷只管题目、答题卡只管作答，AI 分开看两批图片就不会把题目文字和你的答案混在一起；
                两边都认到<b>题号</b>后按题号对应，认不出题号会单独标出来让你改。
              </p>

              {SLOTS.map((slot, si) => (
                <div key={slot.key} className="space-y-2">
                  <ScanSlot
                    slot={slot}
                    files={filesBySlot[slot.key]}
                    onAdd={(accepted, errorMsg) => (accepted ? addFiles(slot.key, accepted) : reportSlotError(slot.key, errorMsg))}
                    onRemove={(i) => removeFile(slot.key, i)}
                    onRotate={rotateImage}
                    onRectify={openRectify}
                    rectifiedKeys={Object.keys(rectifyCorners)}
                    rotations={rotations}
                    disabled={isScanning}
                    totalCount={filesBySlot.origin.length + filesBySlot.sheet.length}
                    maxTotal={MAX_FILES}
                    error={slotErrors[slot.key]}
                  />
                  {si === 0 && (
                    <p className="text-xs text-gray-400 leading-relaxed">
                      照片侧躺或倒置时，识别会明显变差，甚至编出你没写过的内容——
                      上传前点缩略图左上角的 <b>⟳</b> 把字转正；
                      纸面拍出梯形、画面里带进桌面和邻页时，点缩略图左下角的 <b>校边</b> 框出四个角
                    </p>
                  )}
                </div>
              ))}
            </>
          ) : (
            <ScanSlot
              slot={{ ...SLOTS[1], title: '试卷照片', emptyText: '拖拽试卷照片到此处，或点击选择', max: MAX_FILES, hint: '题目与你的作答可以拍在同一张里，拍全题干与题号' }}
              files={filesBySlot.single}
              onAdd={(accepted, errorMsg) => (accepted ? addFiles('single', accepted) : reportSlotError('single', errorMsg))}
              onRemove={(i) => removeFile('single', i)}
              onRotate={rotateImage}
              onRectify={openRectify}
              rectifiedKeys={Object.keys(rectifyCorners)}
              rotations={rotations}
              disabled={isScanning}
              totalCount={filesBySlot.single.length}
              maxTotal={MAX_FILES}
              error={slotErrors.single}
            />
          )}

          {!isPaired && !isScanning && (
            <p className="text-xs text-gray-400 leading-relaxed">
              拍歪会直接影响识别：侧躺倒置点缩略图左上角 <b>⟳</b> 转正；
              纸面拍出梯形、画面里带进桌面或邻页，点缩略图左下角 <b>校边</b> 框出四个角裁平
            </p>
          )}

          {/* 数据告知：图片会离开本机（E-07） */}
          {!isScanning && (
            <p className="text-xs text-gray-400 leading-relaxed">
              <b>数据说明</b>：{isPaired
                ? '「原卷」与「答题卡」两个槽位里的照片都会经本机后端发送给 DeepSeek 识别，仅用于本次识别与题号对应；'
                : '试卷图片会经本机后端发送给 DeepSeek 识别，仅用于本次识别与判分；'}
              识别失败时会明确报错，不会写入错题库。不想上传图片可用「手动录入」。
            </p>
          )}

          {/* Subject selector */}
          <div>
            <label htmlFor="scan-subject" className="block text-sm font-medium text-gray-700 mb-2">
              科目 <span className="text-red-500">*</span>
            </label>
            <select
              id="scan-subject"
              value={subject}
              onChange={e => setSubject(e.target.value)}
              disabled={isScanning}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20
                focus:border-primary outline-none transition-all disabled:bg-gray-100 disabled:cursor-not-allowed"
            >
              <option value="">请选择科目</option>
              {SUBJECTS.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Progress */}
          {isScanning && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
              <div className="flex items-center gap-3">
                <InlineSpinner size="md" className="text-blue-400" />
                <p className="text-sm text-blue-700">
                  {scanningStatus.progress || '正在识别...'}
                </p>
              </div>
              {scanningStatus.progress && scanningStatus.progress.includes('AI') && (
                <p className="text-xs text-blue-500 mt-2 ml-8">
                  {isPaired
                    ? '先看原卷认题目、再看答题卡认作答，比单张扫描慢一些；两轮都完成才会出结果'
                    : '首次识别可能需要较长时间，请耐心等待'}
                </p>
              )}
              <button
                type="button"
                onClick={handleCancelScan}
                className="mt-3 ml-8 px-3 py-1.5 text-xs rounded-lg border border-blue-300 text-blue-700
                  hover:bg-blue-100 transition-colors"
              >
                取消识别
              </button>
            </div>
          )}

          {/* 已取消：与「失败」分开显示，不占用红色错误框 */}
          {cancelNotice && !isScanning && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <p className="text-sm text-amber-800">{cancelNotice}</p>
            </div>
          )}

          {/* Error */}
          {scanningStatus.error && !isScanning && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4">
              <p className="text-sm text-red-700 flex items-center gap-2">
                <CuteIcon name="warning" size={16} /> {scanningStatus.error}
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
          <button
            onClick={isScanning ? handleCancelScan : handleClose}
            className="px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
          >
            {isScanning ? '取消识别' : '取消'}
          </button>
          <button
            onClick={handleStartScan}
            disabled={!canStart}
            className={`px-6 py-2.5 text-sm font-medium rounded-xl transition-all
              ${canStart
                ? 'bg-primary text-white hover:bg-primary/90 shadow-sm'
                : 'bg-gray-200 text-gray-400 cursor-not-allowed'
              }`}
          >
            {isScanning ? (
              <span className="flex items-center gap-2">
                <InlineSpinner size="sm" className="text-white" />
                识别中...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5"><CuteIcon name="search" size={16} />{isPaired ? '开始识别（原卷 + 答题卡）' : '开始识别'}</span>
            )}
          </button>
        </div>
      </div>

      {/* 四角编辑器：挂在弹窗内部（z-60 盖住弹窗），点自己内部不冒泡到外层关闭 */}
      <PageCornerEditor
        open={!!rectifyTarget}
        file={rectifyTarget}
        initialCorners={rectifyTarget ? rectifyCorners[fileKey(rectifyTarget)] : null}
        onCancel={() => setRectifyTarget(null)}
        onConfirm={confirmRectify}
      />
    </div>
  )
}
