import { useState, useCallback, useMemo } from 'react'
import { useDropzone } from 'react-dropzone'
import imageCompression from 'browser-image-compression'
import { useStore } from '../../store/useStore.js'
import { env } from '../../config/env.js'
import { useToast } from '../ToastProvider.jsx'
import CuteIcon from '../CuteIcon.jsx'

const SUBJECTS = ['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '道法', '其他']

/** 单次张数上限：必须与后端 aiLimits.images.maxCount 一致 */
const MAX_FILES = 5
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

export default function ScanModal({ open, onClose, onComplete }) {
  const toast = useToast()
  const setScanningStatus = useStore(s => s.setScanningStatus)
  const scanningStatus = useStore(s => s.scanningStatus)

  const [files, setFiles] = useState([])
  const [subject, setSubject] = useState('')
  const [isScanning, setIsScanning] = useState(false)
  const [thumbnails, setThumbnails] = useState({})
  // 每张图的旋转角度（key 同缩略图：file.name + file.size），用于纠正倒置/侧躺照片
  const [rotations, setRotations] = useState({})

  // Reset state when modal opens/closes
  const resetState = useCallback(() => {
    setFiles([])
    setSubject('')
    setIsScanning(false)
    setThumbnails({})
    setRotations({})
    setScanningStatus({ isScanning: false, progress: '', lastResult: null, error: null })
    // Revoke any object URLs
    Object.values(thumbnails).forEach(url => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    })
  }, [setScanningStatus, thumbnails])

  const handleClose = useCallback(() => {
    resetState()
    onClose()
  }, [onClose, resetState])

  const onDrop = useCallback(async (acceptedFiles, rejections = []) => {
    // 被 dropzone 直接拒绝的文件（张数/体积/类型）也要给出可读原因，不能静默丢弃
    if (rejections.length > 0) {
      const codes = rejections.flatMap(r => (r.errors || []).map(e => e.code))
      if (codes.includes('too-many-files')) toast.warning(`最多只能上传 ${MAX_FILES} 张图片`)
      if (codes.includes('file-too-large')) toast.warning(`单张图片不能超过 ${MAX_SIZE / MB}MB`)
      if (codes.includes('file-invalid-type')) toast.warning('只支持 JPG / PNG 图片')
    }
    if (acceptedFiles.length === 0) return

    // 累计上限（dropzone 的 maxFiles 只管单次拖入）
    if (files.length + acceptedFiles.length > MAX_FILES) {
      toast.warning(`最多只能上传 ${MAX_FILES} 张图片（已选 ${files.length} 张）`)
      return
    }
    const newFiles = [...files, ...acceptedFiles]
    setFiles(newFiles)

    // Generate thumbnails
    const newThumbs = { ...thumbnails }
    for (const file of acceptedFiles) {
      const url = URL.createObjectURL(file)
      newThumbs[file.name + file.size] = url
    }
    setThumbnails(newThumbs)
  }, [files, thumbnails, toast])

  const removeFile = useCallback((index) => {
    const file = files[index]
    const key = file.name + file.size
    const newThumbs = { ...thumbnails }
    if (newThumbs[key] && newThumbs[key].startsWith('blob:')) {
      URL.revokeObjectURL(newThumbs[key])
    }
    delete newThumbs[key]
    setThumbnails(newThumbs)
    setFiles(prev => prev.filter((_, i) => i !== index))
  }, [files, thumbnails])

  /** 顺时针旋转 +90°（缩略图即时预览，上传时按此角度在像素层面转正） */
  const rotateImage = useCallback((file) => {
    const key = file.name + file.size
    setRotations(prev => ({ ...prev, [key]: ((prev[key] || 0) + 90) % 360 }))
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/jpeg': [], 'image/png': [] },
    maxSize: MAX_SIZE,
    maxFiles: MAX_FILES,
    disabled: isScanning,
  })

  const canStart = files.length > 0 && subject && !isScanning

  const handleStartScan = useCallback(async () => {
    if (!canStart) return

    setIsScanning(true)
    setScanningStatus({ isScanning: true, progress: '正在压缩图片...', lastResult: null, error: null })

    try {
      // Step 0: 应用用户旋转（倒置/侧躺照片会让 OCR 把选项方位搞反，必须在像素层面转正）
      setScanningStatus({ isScanning: true, progress: '正在校正图片方向...', lastResult: null, error: null })
      const uprightFiles = []
      for (const file of files) {
        const deg = rotations[file.name + file.size] || 0
        if (!deg) {
          uprightFiles.push(file)
          continue
        }
        try {
          uprightFiles.push(await rotateImageFile(file, deg))
        } catch (rotateErr) {
          console.warn('图片旋转失败，使用原图:', rotateErr)
          uprightFiles.push(file)
        }
      }

      // Step 1: Compress images
      const compressedFiles = []
      for (let i = 0; i < uprightFiles.length; i++) {
        setScanningStatus({ progress: `正在压缩图片 (${i + 1}/${uprightFiles.length})...` })
        try {
          const compressed = await imageCompression(uprightFiles[i], COMPRESS_OPTIONS)
          compressedFiles.push(compressed)
        } catch (compressErr) {
          console.warn(`图片压缩失败，使用原图: ${uprightFiles[i].name}`, compressErr)
          compressedFiles.push(uprightFiles[i])
        }
      }

      // Step 1.5: 本地预检——压缩失败会退回原图，超限时不必发出必然被拒的请求
      const oversizeIndex = compressedFiles.findIndex(f => f.size > MAX_DECODED_BYTES_PER_IMAGE)
      if (oversizeIndex >= 0) {
        throw new Error(
          `第 ${oversizeIndex + 1} 张图片超过 4MB（服务端单图上限）。请压缩该图或重新拍摄后再识别`
        )
      }
      const totalBytes = compressedFiles.reduce((sum, f) => sum + f.size, 0)
      if (totalBytes > MAX_DECODED_BYTES_TOTAL) {
        throw new Error(
          `图片总大小超过 12MB（服务端单次上限）。请减少张数或压缩后再识别`
        )
      }

      // Step 2: Convert to base64
      setScanningStatus({ progress: '正在准备上传...' })
      const base64Images = await Promise.all(
        compressedFiles.map(file =>
          new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = () => reject(new Error('FileReader 读取失败'))
            reader.readAsDataURL(file)
          })
        )
      )

      // Step 3: Call API
      setScanningStatus({ progress: 'AI 正在识别题目...（可能需要 30-60 秒）' })
      const { default: aiClient } = await import('../../services/aiClient.js')
      const result = await aiClient.wrongAnswer({ images: base64Images, subject })
      if (result.error) {
        throw new Error(result.error || `请求失败 (${response.status})`)
      }

      if (!result.success || !result.data) {
        throw new Error('AI 返回数据格式异常')
      }

      // Step 4: Call onComplete with results
      setScanningStatus({
        isScanning: false,
        progress: '',
        lastResult: result.data,
        error: null,
      })

      if (onComplete) {
            onComplete({ ...result.data, subject })
          }
    } catch (err) {
      console.error('扫描失败:', err)
      // 检测 401/403 认证错误，提供可操作的中文提示
      let errorMsg = err.message || '扫描失败'
      if (err.message && (err.message.includes('401') || err.message.includes('403'))) {
        errorMsg = 'DeepSeek API 认证失败。请检查 backend/.env 中的 API Key 是否有效：\n' +
          '1. 打开 backend/.env 文件\n' +
          '2. 确认 DEEPSEEK_API_KEY_1 的值是有效的 DeepSeek API Key\n' +
          '3. 如 Key 已过期，请到 https://platform.deepseek.com 重新获取\n' +
          '4. 修改后重启后端服务'
      } else if (err.message && err.message.includes('400')) {
        errorMsg = '图片识别请求被拒绝。可能原因：\n' +
          '• 图片过大或过多：请减少图片数量后重试\n' +
          '• 图片质量问题：请确保是清晰的试卷照片\n' +
          '• 若以上均无问题，可能是 AI 服务暂时不可用，请稍后重试'
      }
      setScanningStatus({
        isScanning: false,
        progress: '',
        error: errorMsg,
      })
      toast.error('扫描失败：' + (err.message || '请重试'))
    } finally {
      setIsScanning(false)
    }
  }, [canStart, files, subject, setScanningStatus, onComplete, toast])

  const dropzoneStyle = useMemo(() => ({
    base: 'border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all',
    active: 'border-primary bg-primary/5',
    inactive: 'border-gray-300 hover:border-gray-400 bg-gray-50',
    disabled: 'border-gray-200 bg-gray-100 cursor-not-allowed opacity-60',
  }), [])

  if (!open) return null

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={handleClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="camera" size={19} />扫描试卷</h2>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1"
            disabled={isScanning}
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Dropzone */}
          <div
            {...(isScanning ? {} : getRootProps())}
            className={`${dropzoneStyle.base} ${
              isScanning ? dropzoneStyle.disabled :
              isDragActive ? dropzoneStyle.active :
              dropzoneStyle.inactive
            }`}
          >
            {!isScanning && <input {...getInputProps()} />}
            <div className="space-y-2">
              <span className="text-4xl block">
                {isScanning ? <CuteIcon name="clock" size={40} /> : isDragActive ? <CuteIcon name="upload" size={40} /> : <CuteIcon name="camera" size={40} />}
              </span>
              {isScanning ? (
                <p className="text-gray-500 text-sm">正在处理中...</p>
              ) : isDragActive ? (
                <p className="text-primary font-medium">释放图片开始上传</p>
              ) : (
                <>
                  <p className="text-gray-600 font-medium">
                    拖拽试卷图片到此处，或点击选择
                  </p>
                  <p className="text-gray-400 text-xs">
                    支持 JPG/PNG，单张原图 ≤10MB，最多 {MAX_FILES} 张
                  </p>
                  <p className="text-gray-400 text-xs">
                    上传前会自动压缩（约 0.5MB/张）；服务端单张上限 4MB、单次总量上限 12MB
                  </p>
                </>
              )}
            </div>
          </div>

          {/* 数据告知：图片会离开本机（E-07） */}
          {!isScanning && (
            <p className="text-xs text-gray-400 leading-relaxed">
              <b>数据说明</b>：试卷图片会经本机后端发送给 DeepSeek 识别，仅用于本次识别与判分；
              识别失败时会明确报错，不会写入错题库。不想上传图片可用「手动录入」。
            </p>
          )}

          {/* Thumbnail grid */}
          {files.length > 0 && (
            <div>
              <p className="text-sm text-gray-500 mb-2">
                已选择 {files.length}/{MAX_FILES} 张图片
              </p>
              <div className="text-xs px-3 py-2 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 mb-2 leading-relaxed">
                <b>⚠️ 上传前先确认图片方向</b>：文字必须是<b>正常可读</b>的（不能是倒置或侧躺的）。实测方向不对时识别准确度会从 ~95% 掉到 ~25%，还会编出你没写的内容——点缩略图左上角的 <b>⟳</b> 转正后再识别
              </div>
              <p className="text-xs text-gray-400 mb-2">
                主观题、手写答案：建议<b>一次拍一整道题（含题干）</b>并拍清楚，字迹在画面里占比越大识别越准
              </p>
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
                {files.map((file, i) => {
                  const key = file.name + file.size
                  const deg = rotations[key] || 0
                  return (
                    <div key={key} className="relative group aspect-square rounded-lg overflow-hidden bg-gray-100">
                      <img
                        src={thumbnails[key]}
                        alt={file.name}
                        className="w-full h-full object-cover transition-transform duration-200"
                        style={deg ? { transform: `rotate(${deg}deg)` } : undefined}
                      />
                      {!isScanning && (
                        <>
                          <button
                            onClick={() => rotateImage(file)}
                            className="absolute top-1 left-1 w-6 h-6 bg-gray-800/80 text-white rounded-full
                              text-xs flex items-center justify-center opacity-0 group-hover:opacity-100
                              transition-opacity hover:bg-gray-900"
                            title="旋转 90°（照片方向不对时点这里）"
                          >
                            ⟳
                          </button>
                          <button
                            onClick={() => removeFile(i)}
                            className="absolute top-1 right-1 w-6 h-6 bg-red-500 text-white rounded-full
                              text-xs flex items-center justify-center opacity-0 group-hover:opacity-100
                              transition-opacity hover:bg-red-600"
                            title="移除图片"
                          >
                            ✕
                          </button>
                        </>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-xs px-1 py-0.5 truncate">
                        {file.name}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Subject selector */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              科目 <span className="text-red-500">*</span>
            </label>
            <select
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
                <div className="w-5 h-5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-blue-700">
                  {scanningStatus.progress || '正在识别...'}
                </p>
              </div>
              {scanningStatus.progress && scanningStatus.progress.includes('AI') && (
                <p className="text-xs text-blue-500 mt-2 ml-8">
                  首次识别可能需要较长时间，请耐心等待
                </p>
              )}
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
            onClick={handleClose}
            disabled={isScanning}
            className="px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl transition-colors
              disabled:opacity-50 disabled:cursor-not-allowed"
          >
            取消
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
                <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                识别中...
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5"><CuteIcon name="search" size={16} />开始识别</span>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
