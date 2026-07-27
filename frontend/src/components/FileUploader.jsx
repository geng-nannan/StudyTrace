import { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useStore } from '../store/useStore.js'

export default function FileUploader({ onAnalysisComplete }) {
  const [uploading, setUploading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const { updateGraphFromAnalysis } = useStore()

  const onDrop = useCallback(async (acceptedFiles) => {
    setUploading(true)
    setError(null)
    setResult(null)

    const file = acceptedFiles[0]
    if (!file) {
      setUploading(false)
      return
    }

    // 读取文件内容
    const reader = new FileReader()
    reader.onload = async (e) => {
      const content = e.target.result

      try {
        // 调用后端 AI 分析接口（通过 Vite 代理）
        const response = await fetch('/api/ai/analyze-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: file.name,
            fileContent: content, // 完整内容传给后端（后端已提升限制到 1GB）
          }),
        })

        const data = await response.json()
        if (data.error) throw new Error(data.error)

        setResult(data)

        // 自动更新知识图谱
        if (data.knowledgePoints && data.knowledgePoints.length > 0) {
          updateGraphFromAnalysis(data.knowledgePoints, data.suggestedLinks || [])
          if (onAnalysisComplete) {
            onAnalysisComplete(data.knowledgePoints)
          }
        }
      } catch (err) {
        console.error('文件分析失败:', err)
        setError(err.message || '文件分析失败，请重试')
      } finally {
        setUploading(false)
      }
    }

    reader.onerror = () => {
      setError('文件读取失败')
      setUploading(false)
    }

    // 只读取文件前 100KB（足够 AI 分析，避免大文件撑爆内存）
    const HEAD_BYTES = 100 * 1024 // 100KB
    const headBlob = file.slice(0, HEAD_BYTES)
    reader.readAsText(headBlob, 'UTF-8')
  }, [updateGraphFromAnalysis, onAnalysisComplete])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/*': ['.txt', '.md', '.json', '.js', '.jsx', '.ts', '.tsx', '.py', '.html', '.css'],
    },
    maxFiles: 1,
    maxSize: 1024 * 1024 * 1024, // 1GB
  })

  return (
    <div className="w-full">
      {/* 拖拽上传区 */}
      <div
        {...getRootProps()}
        className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${
          isDragActive
            ? 'border-primary bg-primary/5'
            : 'border-gray-300 hover:border-primary hover:bg-gray-50'
        }`}
      >
        <input {...getInputProps()} />
        {uploading ? (
          <div className="flex flex-col items-center gap-4">
            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-gray-500 text-sm">AI 正在分析文件内容...</p>
          </div>
        ) : (
          <>
            <div className="text-5xl mb-4">📄</div>
            {isDragActive ? (
              <p className="text-primary font-semibold">松开鼠标上传文件</p>
            ) : (
              <>
                <p className="text-gray-700 font-semibold">拖拽文件到此处，或点击上传</p>
                <p className="text-sm text-gray-400 mt-2">支持 .txt、.md 等文本文件（最大 1GB，仅分析前 100KB）</p>
              </>
            )}
          </>
        )}
      </div>

      {/* 错误信息 */}
      {error && (
        <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-600 text-sm">
          ❌ {error}
        </div>
      )}

      {/* 分析结果 */}
      {result && result.knowledgePoints && (
        <div className="mt-6 p-6 bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl border border-green-200">
          <div className="flex items-center gap-2 mb-4">
            <span className="text-2xl">✅</span>
            <h3 className="text-lg font-semibold text-green-800">AI 分析完成</h3>
          </div>

          <div className="mb-4">
            <h4 className="font-semibold text-green-700 mb-2">识别的知识点：</h4>
            <div className="flex flex-wrap gap-2">
              {result.knowledgePoints.map((kp, idx) => (
                <span
                  key={idx}
                  className="px-3 py-1 bg-white text-green-700 rounded-full text-sm border border-green-200"
                >
                  {typeof kp === 'string' ? kp : kp.name}
                </span>
              ))}
            </div>
          </div>

          {result.suggestedLinks && result.suggestedLinks.length > 0 && (
            <div className="mb-4">
              <h4 className="font-semibold text-green-700 mb-2">建议关联：</h4>
              <ul className="list-disc list-inside text-sm text-green-600">
                {result.suggestedLinks.map((link, idx) => (
                  <li key={idx}>{link}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 p-3 bg-white/50 rounded-lg">
            <p className="text-sm text-green-600">✨ 知识点已自动添加到知识图谱</p>
          </div>
        </div>
      )}
    </div>
  )
}
