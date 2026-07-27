import { useState, useRef, useCallback } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../utils/applePress.js'
import { useToast } from '../components/ToastProvider.jsx'
import { isSupabaseReady } from '../lib/supabase.js'
import { migrateV7KnowledgeModel } from '../db/migration.js'

const TABS = [
  { id: 'profile', label: '个人信息', icon: '👤' },
  { id: 'general', label: '学习提醒', icon: '🔔' },
  { id: 'appearance', label: '外观', icon: '🎨' },
  { id: 'data', label: '数据备份', icon: '💾' },
  { id: 'account', label: '账号', icon: '☁️' },
]

// ----- 个人资料 -----
function ProfileSettings() {
  const userProfile = useStore(s => s.userProfile)
  const setUserProfile = useStore(s => s.setUserProfile)
  const toast = useToast()
  const [draft, setDraft] = useState(userProfile)

  const handleSave = () => {
    setUserProfile(draft)
    toast?.success('个人资料已保存 ✅')
  }

  const gradeOptions = ['初一', '初二', '初三', '高一', '高二', '高三', '其他']
  const subjectOptions = ['数学', '语文', '英语', '物理', '化学', '生物', '历史', '地理', '政治', '综合']

  return (
    <div className="space-y-6">
      <SettingCard title="学习身份" desc="设置你的名字和年级，让 AI 给出更个性化的建议">
        <div className="flex items-center gap-5 mb-5">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-400 to-indigo-500 flex items-center justify-center text-2xl shadow-lg">
            {draft.name ? draft.name[0] : '🎓'}
          </div>
          <div>
            <p className="font-semibold text-gray-800">{draft.name || '未设置昵称'}</p>
            <p className="text-sm text-gray-400">{draft.grade || '未设置年级'} {draft.subject ? `· 侧重 ${draft.subject}` : ''}</p>
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">昵称</label>
            <input
              type="text"
              placeholder="你叫什么？（AI 会用这个称呼你）"
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
              maxLength={20}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">年级</label>
              <select value={draft.grade} onChange={e => setDraft({ ...draft, grade: e.target.value })}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm bg-white">
                <option value="">请选择年级</option>
                {gradeOptions.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">侧重科目</label>
              <select value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm bg-white">
                <option value="">请选择科目</option>
                {subjectOptions.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">学习格言（选填）</label>
            <input
              type="text"
              placeholder="写下激励你的一句话..."
              value={draft.motto}
              onChange={e => setDraft({ ...draft, motto: e.target.value })}
              maxLength={50}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm"
            />
          </div>
        </div>
        <button onClick={handleSave}
          className="mt-4 w-full py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors">
          保存个人资料
        </button>
      </SettingCard>

      {draft.motto && (
        <SettingCard title="格言预览" desc="这将显示在你的今日学习顶部">
          <div className="p-4 bg-gradient-to-r from-primary/5 to-primary/10 rounded-xl border border-primary/15">
            <p className="text-sm text-primary font-medium italic">"{draft.motto}"</p>
            <p className="text-xs text-gray-400 mt-1">— {draft.name || '你'}</p>
          </div>
        </SettingCard>
      )}
    </div>
  )
}

// ----- AI 配置 -----
function AiSettings() {
  const aiConfig = useStore(s => s.aiConfig)
  const setAiConfig = useStore(s => s.setAiConfig)
  const toast = useToast()
  const [draft, setDraft] = useState(aiConfig)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)

  const handleSave = () => {
    setAiConfig(draft)
    toast?.success('AI 配置已保存 ✅')
  }

  const handleTest = async () => {
    setTesting(true)
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const data = await aiClient.health()
      if (data?.status === 'ok') {
        toast?.success('✅ 服务端连接成功！')
      } else {
        toast?.error(`❌ 后端异常：${data?.message || '请检查后端服务是否已启动'}`)
      }
    } catch (e) {
      toast?.error('❌ 无法连接后端，请确保服务已启动')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-6">
      <SettingCard title="🤖 DeepSeek API 配置" desc="配置 AI 功能所需的 API Key，数据仅存储在本地浏览器">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">API Key</label>
            <div className="flex gap-2">
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="sk-..."
                value={draft.apiKey}
                onChange={e => setDraft({ ...draft, apiKey: e.target.value })}
                className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm font-mono"
              />
              <button onClick={() => setShowKey(v => !v)}
                className="px-3 py-2 bg-gray-100 text-gray-500 rounded-xl hover:bg-gray-200 text-sm transition-colors">
                {showKey ? '🙈' : '👁️'}
              </button>
            </div>
            <p className="text-xs text-gray-400 mt-1.5">
              前往 <a href="https://platform.deepseek.com" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">platform.deepseek.com</a> 获取 API Key
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">模型</label>
            <select value={draft.model} onChange={e => setDraft({ ...draft, model: e.target.value })}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm bg-white">
              <option value="deepseek-chat">deepseek-chat（通用，推荐）</option>
              <option value="deepseek-reasoner">deepseek-reasoner（深度推理）</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Base URL（高级）</label>
            <input
              type="text"
              value={draft.baseUrl}
              onChange={e => setDraft({ ...draft, baseUrl: e.target.value })}
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm font-mono"
            />
            <p className="text-xs text-gray-400 mt-1">默认：https://api.deepseek.com/v1</p>
          </div>
        </div>
        <div className="flex gap-3 mt-5">
          <button onClick={handleSave}
            className="flex-1 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors">
            保存配置
          </button>
          <button onClick={handleTest} disabled={testing}
            className="flex-1 py-2.5 bg-gray-100 text-gray-700 rounded-xl font-medium hover:bg-gray-200 transition-colors disabled:opacity-50">
            {testing ? '测试中...' : '🔌 测试连接'}
          </button>
        </div>
      </SettingCard>

      <SettingCard title="📋 AI 功能说明" desc="StudyTrace 中使用 AI 的所有功能">
        <div className="space-y-2">
          {[
            { icon: '📝', name: '笔记 AI 生成', desc: '根据知识点自动生成结构化笔记' },
            { icon: '🃏', name: '闪卡 AI 生成', desc: '从笔记内容自动提取问答对' },
            { icon: '🕸️', name: '知识图谱 AI', desc: '智能生成图谱结构和问答' },
            { icon: '🗺️', name: '思维导图生成', desc: '生成知识点思维导图' },
            { icon: '🎓', name: '费曼学习评审', desc: 'AI 扮演学生评估理解深度' },
          ].map((f, i) => (
            <div key={i} className="flex items-start gap-3 p-3 bg-gray-50 rounded-xl">
              <span className="text-xl mt-0.5">{f.icon}</span>
              <div>
                <p className="text-sm font-medium text-gray-700">{f.name}</p>
                <p className="text-xs text-gray-400">{f.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-400 mt-3">
          ⚠️ API Key 仅存储在本地浏览器，不会上传至任何服务器。请勿分享给他人。
        </p>
      </SettingCard>
    </div>
  )
}

// ----- 通用设置 -----
function GeneralSettings() {
  const theme = useStore(s => s.theme)
  const setTheme = useStore(s => s.setTheme)
  const themeFollowSystem = useStore(s => s.themeFollowSystem)
  const setThemeFollowSystem = useStore(s => s.setThemeFollowSystem)
  const fontSize = useStore(s => s.fontSize)
  const setFontSize = useStore(s => s.setFontSize)
  const autoSaveInterval = useStore(s => s.autoSaveInterval)
  const setAutoSaveInterval = useStore(s => s.setAutoSaveInterval)
  const showNotifications = useStore(s => s.showNotifications)
  const setShowNotifications = useStore(s => s.setShowNotifications)
  const toast = useToast()

  const handleTheme = useCallback((t) => {
    if (t === 'system') { setThemeFollowSystem(true); toast?.success('已切换为跟随系统主题') }
    else { setThemeFollowSystem(false); setTheme(t); toast?.success(`已切换为${t === 'dark' ? '深色' : '浅色'}主题`) }
  }, [setTheme, setThemeFollowSystem, toast])

  const handleFontSize = useCallback((s) => {
    setFontSize(s); toast?.success(`字体大小已设为${s === 'sm' ? '小' : s === 'md' ? '中' : '大'}`)
  }, [setFontSize, toast])

  const handleNotifications = useCallback((val) => {
    if (val && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then(perm => {
        setShowNotifications(perm === 'granted')
        if (perm === 'granted') toast?.success('浏览器通知已开启')
        else toast?.error('通知权限被拒绝，请在浏览器设置中手动开启')
      })
    } else {
      setShowNotifications(val)
      toast?.success(val ? '学习提醒已开启' : '学习提醒已关闭')
    }
  }, [setShowNotifications, toast])

  return (
    <div className="space-y-6">
      {/* 主题 */}
      <SettingCard title="外观主题" desc="选择界面显示模式">
        <div className="flex gap-2">
          {['light', 'dark', 'system'].map(t => (
            <button key={t} onClick={() => handleTheme(t)}
            className={`flex-1 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
              (t === 'system' ? themeFollowSystem : !themeFollowSystem && theme === t)
                ? 'bg-primary text-white shadow-lg shadow-primary/25'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}>
              {t === 'light' ? '☀️ 浅色' : t === 'dark' ? '🌙 深色' : '🖥️ 跟随系统'}
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 字体大小 */}
      <SettingCard title="字体大小" desc="调整界面文字大小">
        <div className="flex gap-2">
          {[
            { id: 'sm', label: '小', preview: 'text-sm' },
            { id: 'md', label: '中', preview: 'text-base' },
            { id: 'lg', label: '大', preview: 'text-lg' },
          ].map(f => (
            <button key={f.id} onClick={() => handleFontSize(f.id)}
              className={`flex-1 px-4 py-3 rounded-xl transition-all ${
                fontSize === f.id
                  ? 'bg-primary text-white shadow-lg shadow-primary/25'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              <span className={`block font-medium ${f.preview}`}>Aa</span>
              <span className="block text-xs mt-0.5 opacity-75">{f.label}</span>
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 笔记自动保存 */}
      <SettingCard title="笔记自动保存" desc="编辑笔记时的自动保存间隔">
        <div className="flex items-center gap-3">
          <input type="range" min="1" max="30" value={autoSaveInterval}
            onChange={e => { setAutoSaveInterval(Number(e.target.value)); toast?.success(`自动保存间隔已设为 ${e.target.value} 秒`) }}
            className="flex-1 accent-primary" />
          <span className="text-sm font-medium text-gray-700 w-16 text-right">{autoSaveInterval} 秒</span>
        </div>
      </SettingCard>

      {/* 通知 */}
      <SettingCard title="学习提醒" desc="在侧边栏显示关键学习提醒">
        <Toggle checked={showNotifications} onChange={handleNotifications} />
      </SettingCard>

      {/* Obsidian vault 路径 */}
      <ObsidianVaultSetting />

      {/* 应用信息 */}
      <SettingCard title="关于" desc="StudyTrace 学习管理工具">
        <div className="space-y-2 text-sm text-gray-500">
          <div className="flex justify-between"><span>版本</span><span className="text-gray-700 font-medium">1.1.0</span></div>
          <div className="flex justify-between"><span>技术栈</span><span className="text-gray-700">React + Tailwind + D3</span></div>
          <div className="flex justify-between"><span>数据存储</span><span className="text-gray-700">本地浏览器</span></div>
        </div>
      </SettingCard>

      {/* 重置默认值 */}
      <SettingCard title="恢复默认设置" desc="将所有通用设置恢复为默认值">
        <ResetDefaultsButton onReset={() => {
          setThemeFollowSystem(false); setTheme('light'); setFontSize('md');
          setAutoSaveInterval(5); setShowNotifications(true);
          toast?.success('已恢复默认通用设置')
        }} />
      </SettingCard>
    </div>
  )
}

// ----- Obsidian vault 路径设置 -----
function ObsidianVaultSetting() {
  const [vaultPath, setVaultPath] = useState('')
  const [effectivePath, setEffectivePath] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [status, setStatus] = useState(null)
  const toast = useToast()

  // 加载当前配置
  useEffect(() => {
    fetch('/api/config/vault')
      .then(r => r.json())
      .then(json => {
        if (json.success) {
          setVaultPath(json.data.vaultPath || '')
          setEffectivePath(json.data.effectivePath || '')
        }
      })
      .catch(() => {})
  }, [])

  const handleSave = async () => {
    setSaving(true)
    setStatus(null)
    try {
      const res = await fetch('/api/config/vault', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vaultPath }),
      })
      const json = await res.json()
      if (json.success) {
        setEffectivePath(vaultPath.trim())
        setStatus({ type: 'success', msg: 'vault 路径已保存 ✅' })
        toast?.success('vault 路径已保存！可在笔记页切换本地模式查看')
      } else {
        setStatus({ type: 'error', msg: json.error })
        toast?.error('保存失败')
      }
    } catch (err) {
      setStatus({ type: 'error', msg: err.message })
      toast?.error('保存失败：' + err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setStatus(null)
    try {
      const res = await fetch('/api/local-notes')
      const json = await res.json()
      if (json.success) {
        setStatus({ type: 'success', msg: `连接成功！vault 中找到 ${json.data.length} 篇笔记` })
      } else {
        setStatus({ type: 'error', msg: json.error || '无法连接 vault' })
      }
    } catch (err) {
      setStatus({ type: 'error', msg: err.message })
    } finally {
      setTesting(false)
    }
  }

  return (
    <SettingCard title="📁 Obsidian vault 路径" desc="设置本地 Markdown 笔记存放目录，启用后可在知识库切换「本地文件」模式">
      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">vault 路径</label>
          <input
            type="text"
            value={vaultPath}
            onChange={e => setVaultPath(e.target.value)}
            placeholder="/Users/yourname/Documents/Obsidian Vault"
            className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/40 text-sm font-mono"
          />
          {effectivePath && (
            <p className="text-xs text-green-600 mt-1">
              ✅ 当前有效路径：{effectivePath}
            </p>
          )}
          {!effectivePath && (
            <p className="text-xs text-gray-400 mt-1">
              未配置，可在下方保存后测试连接
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <button onClick={handleSave} disabled={saving}
            className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">
            {saving ? '保存中...' : '保存路径'}
          </button>
          <button onClick={handleTest} disabled={testing}
            className="px-4 py-2 bg-gray-100 text-gray-600 rounded-lg text-sm hover:bg-gray-200 transition-colors disabled:opacity-50">
            {testing ? '测试中...' : '🔌 测试连接'}
          </button>
        </div>
        {status && (
          <div className={`text-xs px-3 py-2 rounded-lg ${status.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
            {status.msg}
          </div>
        )}
        <p className="text-xs text-gray-400 pt-1">
          ⚡ 笔记存放在 vault/StudyTrace/ 子目录下，保留 YAML frontmatter 元数据
        </p>
      </div>
    </SettingCard>
  )
}

// ----- 学习设置 -----
function LearningSettings() {
  const goals = useStore(s => s.dailyGoals)
  const setDailyGoals = useStore(s => s.setDailyGoals)
  const toast = useToast()

  const goalItems = [
    { key: 'reviewTarget', label: '每日复习卡片数', icon: '🗂️', min: 1, max: 200 },
    { key: 'pomodoroTarget', label: '每日番茄钟次数', icon: '🍅', min: 1, max: 20 },
    { key: 'noteTarget', label: '每日新增笔记数', icon: '📝', min: 1, max: 50 },
    { key: 'newCardsTarget', label: '每日新建闪卡数', icon: '🃏', min: 1, max: 100 },
  ]

  // 今日进度
  const progress = useStore(s => s.getTodayGoalProgress())
  const studyMinutes = useStore(s => s.getTodayStudyMinutes())
  const [showAdvanced, setShowAdvanced] = useState(false)
  const reviewAlgorithm = useStore(s => s.reviewAlgorithm || 'fsrs')
  const setReviewAlgorithm = useStore(s => s.setReviewAlgorithm)
  const interleaved = useStore(s => s.interleaved)
  const setInterleaved = useStore(s => s.setInterleaved)
  const showPreStudy = useStore(s => s.showPreStudy)
  const setShowPreStudy = useStore(s => s.setShowPreStudy)
  const enableBkt = useStore(s => s.enableBkt)
  const setEnableBkt = useStore(s => s.setEnableBkt)

  return (
    <div className="space-y-6">
      {goalItems.map(item => (
        <SettingCard key={item.key} title={item.label} desc={`设置每日目标（当前：${goals[item.key]}）`}>
          <div className="flex items-center gap-3">
            <span className="text-lg">{item.icon}</span>
            <input type="range" min={item.min} max={item.max} value={goals[item.key]}
              onChange={e => { setDailyGoals({ [item.key]: Number(e.target.value) }); toast?.success(`${item.label}已更新`) }}
              className="flex-1 accent-primary" />
            <span className="text-sm font-medium text-gray-700 w-12 text-right">{goals[item.key]}</span>
          </div>
        </SettingCard>
      ))}

      {/* 今日进度概览 */}
      <div className="p-5 bg-gradient-to-br from-primary/5 to-primary/10 rounded-2xl border border-primary/10">
        <h4 className="text-sm font-semibold text-gray-700 mb-3">📊 今日进度概览</h4>
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: '复习', current: progress.review.current, target: progress.review.target },
            { label: '番茄钟', current: progress.pomodoro.current, target: progress.pomodoro.target },
            { label: '笔记', current: progress.note.current, target: progress.note.target },
            { label: '新闪卡', current: progress.newCards.current, target: progress.newCards.target },
          ].map((p, i) => (
            <div key={i} className="bg-white/80 rounded-xl p-3">
              <div className="text-xs text-gray-500 mb-1">{p.label}</div>
              <div className="flex items-baseline gap-1">
                <span className={`text-lg font-bold ${p.current >= p.target ? 'text-green-500' : 'text-gray-700'}`}>{p.current}</span>
                <span className="text-xs text-gray-400">/ {p.target}</span>
              </div>
              <div className="mt-1.5 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all ${p.current >= p.target ? 'bg-green-400' : 'bg-primary'}`}
                  style={{ width: `${Math.min(100, Math.round((p.current / Math.max(p.target, 1)) * 100))}%` }} />
              </div>
            </div>
          ))}
        </div>
        {studyMinutes > 0 && (
          <div className="mt-3 text-xs text-gray-500 flex items-center gap-2">
            <span>⏱️</span>
            <span>今日已学习 <strong className="text-gray-700">{studyMinutes}</strong> 分钟</span>
          </div>
        )}
      </div>

      {/* 高级设置 */}
      <SettingCard title="🔬 高级" desc="复习算法与学习模式（默认即可，非必要时无需调整）">
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors"
        >
          <span className={`text-xs transition-transform ${showAdvanced ? 'rotate-90' : ''}`}>▶</span>
          {showAdvanced ? '收起高级设置' : '展开高级设置'}
        </button>
        {showAdvanced && (
          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">复习算法</label>
              <select value={reviewAlgorithm} onChange={e => setReviewAlgorithm(e.target.value)}
                className="w-full px-4 py-2 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/40">
                <option value="fsrs">智能复习安排（推荐）</option>
                <option value="sm2">SM-2 经典算法</option>
                <option value="simple">固定间隔</option>
              </select>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-700">交错复习</p>
                <p className="text-xs text-gray-400">混合不同知识点复习</p>
              </div>
              <Toggle checked={interleaved} onChange={() => setInterleaved(!interleaved)} />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-700">学习前预判</p>
                <p className="text-xs text-gray-400">复习前评估熟悉程度</p>
              </div>
              <Toggle checked={showPreStudy} onChange={() => setShowPreStudy(!showPreStudy)} />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-700">知识点掌握追踪</p>
                <p className="text-xs text-gray-400">基于贝叶斯模型评估掌握度</p>
              </div>
              <Toggle checked={enableBkt} onChange={() => setEnableBkt(!enableBkt)} />
            </div>
          </div>
        )}
      </SettingCard>
    </div>
  )
}

// ----- 图谱设置 -----
function AppearanceSettings() {
  const nodeShape = useStore(s => s.nodeShape)
  const setNodeShape = useStore(s => s.setNodeShape)
  const labelPosition = useStore(s => s.labelPosition)
  const setLabelPosition = useStore(s => s.setLabelPosition)
  const connectionStyle = useStore(s => s.connectionStyle)
  const setConnectionStyle = useStore(s => s.setConnectionStyle)
  const cardMode = useStore(s => s.cardMode)
  const toggleCardMode = useStore(s => s.toggleCardMode)
  const showGrid = useStore(s => s.showGrid)
  const toggleGrid = useStore(s => s.toggleGrid)
  const edgeColorMode = useStore(s => s.edgeColorMode)
  const setEdgeColorMode = useStore(s => s.setEdgeColorMode)
  const edgeWidthMode = useStore(s => s.edgeWidthMode)
  const setEdgeWidthMode = useStore(s => s.setEdgeWidthMode)
  const forceParams = useStore(s => s.forceParams)
  const setForceParams = useStore(s => s.setForceParams)
  const toast = useToast()

  return (
    <div className="space-y-6">
      {/* 节点形状 */}
      <SettingCard title="节点形状" desc="知识图谱中节点的显示样式">
        <div className="flex gap-2 flex-wrap">
          {[
            { id: 'circle', label: '圆形', icon: '⭕' },
            { id: 'square', label: '方形', icon: '⬜' },
            { id: 'diamond', label: '菱形', icon: '💎' },
            { id: 'star', label: '星形', icon: '⭐' },
          ].map(s => (
            <button key={s.id} onClick={() => { setNodeShape(s.id); toast?.success(`节点形状已设为${s.label}`) }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm transition-all ${
                nodeShape === s.id ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              <span>{s.icon}</span><span>{s.label}</span>
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 标签位置 */}
      <SettingCard title="标签位置" desc="节点标签相对于节点的位置">
        <div className="flex gap-2">
          {[
            { id: 'top', label: '上方' },
            { id: 'center', label: '居中' },
            { id: 'bottom', label: '下方' },
          ].map(p => (
            <button key={p.id} onClick={() => { setLabelPosition(p.id); toast?.success(`标签位置已设为${p.label}`) }}
              className={`flex-1 px-4 py-2.5 rounded-lg text-sm transition-all ${
                labelPosition === p.id ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              {p.label}
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 连线样式 */}
      <SettingCard title="连线样式" desc="图谱节点间连线的显示方式">
        <div className="flex gap-2">
          {[
            { id: 'bezier', label: '🎨 贝塞尔曲线' },
            { id: 'line', label: '📏 直线' },
          ].map(s => (
            <button key={s.id} onClick={() => { setConnectionStyle(s.id); toast?.success(`连线样式已更新`) }}
              className={`flex-1 px-4 py-2.5 rounded-lg text-sm transition-all ${
                connectionStyle === s.id ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              {s.label}
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 边颜色 */}
      <SettingCard title="边颜色模式" desc="连线颜色依据什么变化">
        <div className="flex gap-2">
          {[
            { id: 'default', label: '默认' },
            { id: 'byType', label: '按类型' },
            { id: 'byStrength', label: '按强度' },
          ].map(m => (
            <button key={m.id} onClick={() => { setEdgeColorMode(m.id); toast?.success(`边颜色模式已更新`) }}
              className={`flex-1 px-4 py-2.5 rounded-lg text-sm transition-all ${
                edgeColorMode === m.id ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              {m.label}
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 边粗细 */}
      <SettingCard title="边粗细模式" desc="连线粗细依据什么变化">
        <div className="flex gap-2">
          {[
            { id: 'default', label: '默认' },
            { id: 'byStrength', label: '按强度' },
          ].map(m => (
            <button key={m.id} onClick={() => { setEdgeWidthMode(m.id); toast?.success(`边粗细模式已更新`) }}
              className={`flex-1 px-4 py-2.5 rounded-lg text-sm transition-all ${
                edgeWidthMode === m.id ? 'bg-primary text-white shadow' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}>
              {m.label}
            </button>
          ))}
        </div>
      </SettingCard>

      {/* 力布局参数 */}
      <SettingCard title="力布局参数" desc="控制节点间距与排斥力">
        <div className="space-y-3">
          {[
            { key: 'charge', label: '排斥力', min: -1000, max: -50, icon: '🔵' },
            { key: 'linkDistance', label: '连线距离', min: 50, max: 400, icon: '📏' },
            { key: 'collisionRadius', label: '碰撞半径', min: 20, max: 150, icon: '⭕' },
          ].map(p => (
            <div key={p.key} className="flex items-center gap-3">
              <span>{p.icon}</span>
              <span className="text-xs text-gray-500 w-16">{p.label}</span>
              <input type="range" min={p.min} max={p.max} value={forceParams[p.key]}
                onChange={e => setForceParams({ [p.key]: Number(e.target.value) })}
                className="flex-1 accent-primary" />
              <span className="text-xs font-medium text-gray-700 w-10 text-right">{forceParams[p.key]}</span>
            </div>
          ))}
        </div>
      </SettingCard>

      {/* 开关类设置 */}
      <div className="space-y-3">
        <SettingCard title="画布网格" desc="在知识图谱背景显示网格">
          <Toggle checked={showGrid} onChange={() => { toggleGrid(); toast?.success(showGrid ? '画布网格已关闭' : '画布网格已开启') }} />
        </SettingCard>
        <SettingCard title="卡片模式" desc="节点以卡片样式显示">
          <Toggle checked={cardMode} onChange={() => { toggleCardMode(); toast?.success(cardMode ? '卡片模式已关闭' : '卡片模式已开启') }} />
        </SettingCard>
      </div>
    </div>
  )
}

// ----- 数据管理 -----
function DataSettings() {
  const exportAllData = useStore(s => s.exportAllData)
  const importAllData = useStore(s => s.importAllData)
  const clearAllCache = useStore(s => s.clearAllCache)
  const notesCount = useStore(s => s.notes.length)
  const flashcardsCount = useStore(s => s.flashcards.length)
  const graphNodesCount = useStore(s => s.graphNodes.length)
  const [importStatus, setImportStatus] = useState(null)
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const fileInputRef = useRef(null)
  const toast = useToast()

  const exportBtn = useApplePress()
  const importBtn = useApplePress()
  const resetBtn = useApplePress()
  const confirmBtn = useApplePress()
  const cancelBtn = useApplePress({ scale: 0.92 })

  const handleExport = useCallback(() => {
    const data = exportAllData()
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `StudyTrace-backup-${new Date().toISOString().split('T')[0]}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast?.success('数据已导出！')
  }, [exportAllData, toast])

  const handleImport = useCallback((e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const result = importAllData(ev.target.result)
      if (result.success) {
        setImportStatus({ type: 'success', msg: '✅ 数据导入成功！请刷新页面查看。' })
        toast?.success('数据导入成功！')
      } else {
        setImportStatus({ type: 'error', msg: `❌ 导入失败：${result.error}` })
        toast?.error(`导入失败：${result.error}`)
      }
    }
    reader.readAsText(file)
  }, [importAllData, toast])

  const handleReset = useCallback(() => {
    clearAllCache()
    setShowResetConfirm(false)
    setImportStatus({ type: 'success', msg: '✅ 所有数据已清除，请刷新页面查看。' })
    toast?.success('所有数据已清除')
  }, [clearAllCache, toast])

  return (
    <div className="space-y-6">
      {/* 数据统计 */}
      <SettingCard title="📊 数据概览" desc="当前本地存储的数据量">
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: '笔记', count: notesCount, color: 'text-blue-500' },
            { label: '闪卡', count: flashcardsCount, color: 'text-amber-500' },
            { label: '图谱节点', count: graphNodesCount, color: 'text-purple-500' },
          ].map((d, i) => (
            <div key={i} className="bg-gray-50 rounded-xl p-3 text-center">
              <div className={`text-2xl font-bold ${d.color}`}>{d.count}</div>
              <div className="text-xs text-gray-500 mt-0.5">{d.label}</div>
            </div>
          ))}
        </div>
      </SettingCard>

      {/* 导入导出 */}
      <SettingCard title="📦 数据备份" desc="导出或导入完整的学习数据">
        <div className="flex gap-3">
          <button onClick={handleExport}
            {...exportBtn.handlers} style={exportBtn.style}
            className="flex-1 px-4 py-3 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary-dark transition-colors shadow-lg shadow-primary/25">
            📥 导出全部数据
          </button>
          <button onClick={() => fileInputRef.current?.click()}
            {...importBtn.handlers} style={importBtn.style}
            className="flex-1 px-4 py-3 bg-gray-100 text-gray-700 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors">
            📤 导入数据
          </button>
          <input ref={fileInputRef} type="file" accept=".json" onChange={handleImport} className="hidden" />
        </div>
        {importStatus && (
          <div className={`mt-3 p-3 rounded-lg text-sm ${
            importStatus.type === 'success' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
          }`}>
            {importStatus.msg}
          </div>
        )}
      </SettingCard>

      {/* 高级设置 */}
      <AdvancedSettings />

      {/* v7 知识模型迁移 */}
      <MigrationCard />

      {/* 危险操作 */}
      <SettingCard title="⚠️ 危险操作" desc="以下操作不可撤销，请谨慎使用">
        <div className="space-y-4">
          <p className="text-sm text-gray-600 font-medium">删除全部学习数据</p>
          <p className="text-xs text-gray-400">
            此操作将永久删除所有笔记、闪卡、错题、知识图谱和复习记录。
            <br />建议先点击上方「导出全部数据」进行备份。
          </p>
          {!showResetConfirm ? (
            <button onClick={() => setShowResetConfirm(true)}
              {...resetBtn.handlers} style={resetBtn.style}
              className="px-5 py-2.5 bg-red-50 text-red-600 border border-red-200 rounded-xl text-sm font-medium hover:bg-red-100 transition-colors">
              删除全部学习数据
            </button>
          ) : (
            <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-3">
              <p className="text-sm text-red-700 font-medium">
                ⚠️ 请先确认已导出备份
              </p>
              <p className="text-xs text-red-600">
                请在下方输入「删除全部数据」以确认此操作：
              </p>
              <input
                type="text"
                placeholder="输入「删除全部数据」确认"
                className="w-full px-4 py-2 border border-red-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                onChange={(e) => {
                  if (e.target.value === '删除全部数据') {
                    handleReset()
                    setShowResetConfirm(false)
                  }
                }}
              />
              <button onClick={() => setShowResetConfirm(false)}
                {...cancelBtn.handlers} style={cancelBtn.style}
                className="text-xs text-gray-500 hover:text-gray-700 transition-colors">
                取消
              </button>
            </div>
          )}
        </div>
      </SettingCard>
    </div>
  )
}

// ----- 高级设置 -----
function AdvancedSettings() {
  const [showAdvanced, setShowAdvanced] = useState(false)
  const toast = useToast()

  // Algorithm
  const reviewAlgorithm = useStore(s => s.reviewAlgorithm || 'fsrs')
  const setReviewAlgorithm = useStore(s => s.setReviewAlgorithm)
  const interleaved = useStore(s => s.interleaved)
  const setInterleaved = useStore(s => s.setInterleaved)

  // AI
  const aiConfig = useStore(s => s.aiConfig)
  const setAiConfig = useStore(s => s.setAiConfig)
  const [aiDraft, setAiDraft] = useState(aiConfig)

  // Storage
  const notesCount = useStore(s => s.notes.length || 0)
  const flashcardsCount = useStore(s => s.flashcards.length || 0)
  const wrongAnswersCount = useStore(s => s.wrongAnswers.length || 0)

  const handleSaveAi = () => {
    setAiConfig(aiDraft)
    toast?.success('AI 配置已保存')
  }

  const estimatedSize = useMemo(() => {
    return (notesCount * 2 + flashcardsCount * 1.5 + wrongAnswersCount * 3).toFixed(1)
  }, [notesCount, flashcardsCount, wrongAnswersCount])

  return (
    <SettingCard title="🔬 高级设置" desc="复习算法、AI 服务等技术配置（默认即可）">
      <button
        onClick={() => setShowAdvanced(!showAdvanced)}
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors"
      >
        <span className={`text-xs transition-transform ${showAdvanced ? 'rotate-90' : ''}`}>▶</span>
        {showAdvanced ? '收起高级设置' : '展开高级设置'}
      </button>
      {showAdvanced && (
        <div className="mt-4 space-y-5">
          {/* 复习算法 */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">复习算法</p>
            <p className="text-xs text-gray-400 mb-2">选择复习排期算法</p>
            <select value={reviewAlgorithm} onChange={e => setReviewAlgorithm(e.target.value)}
              className="w-full px-4 py-2 border border-gray-200 rounded-xl text-sm bg-white">
              <option value="fsrs">智能复习安排（推荐）</option>
              <option value="sm2">SM-2 经典算法</option>
              <option value="simple">固定间隔</option>
            </select>
            <div className="flex items-center justify-between mt-3">
              <span className="text-sm text-gray-600">交错复习</span>
              <Toggle checked={interleaved} onChange={() => setInterleaved(!interleaved)} />
            </div>
          </div>

          {/* AI 服务 */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">AI 服务</p>
            <p className="text-xs text-gray-400 mb-2">用于闪卡生成、错题分析等功能</p>
            <div className="space-y-2">
              <input type="text" value={aiDraft.apiKey || ''}
                onChange={e => setAiDraft({ ...aiDraft, apiKey: e.target.value })}
                placeholder="API Key" className="w-full px-4 py-2 border border-gray-200 rounded-xl text-sm font-mono" />
              <div className="flex gap-2">
                <button onClick={handleSaveAi}
                  className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl text-sm hover:bg-gray-200 transition-colors">
                  保存 API 配置
                </button>
              </div>
            </div>
          </div>

          {/* 存储容量 */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">存储容量</p>
            <p className="text-xs text-gray-400 mb-2">当前本地存储使用情况</p>
            <div className="space-y-1 text-sm text-gray-600">
              <div className="flex justify-between"><span>📝 笔记</span><span>{notesCount} 篇</span></div>
              <div className="flex justify-between"><span>🃏 闪卡</span><span>{flashcardsCount} 张</span></div>
              <div className="flex justify-between"><span>❌ 错题</span><span>{wrongAnswersCount} 道</span></div>
              <div className="border-t border-gray-100 pt-1 mt-1 flex justify-between font-medium">
                <span>估计占用</span><span>{estimatedSize} KB</span>
              </div>
            </div>
          </div>

          {/* 开发诊断 */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-1">开发诊断</p>
            <p className="text-xs text-gray-400 mb-2">用于排查问题的技术信息</p>
            <button onClick={() => {
              console.log('[Diagnostic]', {
                version: '2.0.0',
                algorithm: reviewAlgorithm,
                interleaved,
                notesCount,
                flashcardsCount,
                wrongAnswersCount,
              })
              toast?.success('诊断信息已输出到控制台')
            }}
              className="px-4 py-2 bg-gray-50 text-gray-600 border border-gray-200 rounded-xl text-sm hover:bg-gray-100 transition-colors">
              输出诊断信息到控制台
            </button>
          </div>
        </div>
      )}
    </SettingCard>
  )
}

// ----- v7 数据迁移 -----
function MigrationCard() {
  const [status, setStatus] = useState(null)
  const [migrating, setMigrating] = useState(false)
  const toast = useToast()

  const handleMigrate = async () => {
    setMigrating(true)
    setStatus(null)
    try {
      const result = await migrateV7KnowledgeModel()
      setStatus(result)
      if (result.success && (result.subjectsCreated > 0 || result.nodesTagged > 0 || result.contentLinksCreated > 0)) {
        toast?.success(`数据迁移完成：${result.subjectsCreated} 个科目，${result.nodesTagged} 个节点已标记`)
      } else if (result.success) {
        toast?.success('数据已是最新，无需迁移')
      } else {
        toast?.error('迁移遇到错误，请查看详情')
      }
    } catch (err) {
      setStatus({ success: false, errors: [{ error: err.message }] })
      toast?.error(`迁移失败：${err.message}`)
    } finally {
      setMigrating(false)
    }
  }

  return (
    <SettingCard title="🔄 知识模型升级" desc="将错题/考试中的科目提取到统一知识模型（幂等安全，可多次执行）">
      <button onClick={handleMigrate} disabled={migrating}
        className="px-4 py-2.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-sm font-medium hover:bg-indigo-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
        {migrating ? '迁移中...' : '执行 v7 数据迁移'}
      </button>
      {migrating && <p className="text-xs text-indigo-500 mt-2 animate-pulse">正在扫描数据并创建知识模型...</p>}
      {status && (
        <div className={`mt-3 p-3 rounded-lg text-sm ${status.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
          {status.success ? (
            <div className="space-y-1">
              <p>✅ 迁移完成</p>
              <ul className="text-xs space-y-0.5 opacity-75">
                <li>创建科目：{status.subjectsCreated} 个</li>
                <li>标记待整理节点：{status.nodesTagged} 个</li>
                <li>建立内容关联：{status.contentLinksCreated} 条</li>
              </ul>
            </div>
          ) : (
            <div>
              <p>❌ 迁移出错</p>
              {(status.errors || []).map((e, i) => <p key={i} className="text-xs mt-1">{typeof e === 'string' ? e : e.error || e.message}</p>)}
            </div>
          )}
        </div>
      )}
    </SettingCard>
  )
}

// ----- 工具组件 -----
function SettingCard({ title, desc, children }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-5">
      <h4 className="text-sm font-semibold text-gray-800 mb-1">{title}</h4>
      {desc && <p className="text-xs text-gray-400 mb-4">{desc}</p>}
      {children}
    </div>
  )
}

function Toggle({ checked, onChange }) {
  return (
    <button onClick={onChange}
      className={`relative w-12 h-7 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-gray-300'}`}>
      <span className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-6' : 'translate-x-1'}`} />
    </button>
  )
}

function ResetDefaultsButton({ onReset }) {
  const [confirming, setConfirming] = useState(false)
  const confirmPress = useApplePress()
  const resetPress = useApplePress()

  if (!confirming) {
    return (
      <button onClick={() => setConfirming(true)}
        {...resetPress.handlers} style={resetPress.style}
        className="px-4 py-2.5 bg-gray-100 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-200 transition-colors">
        🔄 恢复默认设置
      </button>
    )
  }
  return (
    <div className="flex gap-2">
      <button onClick={() => { onReset(); setConfirming(false) }}
        {...confirmPress.handlers} style={confirmPress.style}
        className="px-4 py-2.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary-dark transition-colors">
        确认恢复
      </button>
      <button onClick={() => setConfirming(false)}
        className="px-4 py-2.5 bg-gray-100 text-gray-600 rounded-lg text-sm hover:bg-gray-200 transition-colors">
        取消
      </button>
    </div>
  )
}

// ----- 云账户设置 -----
function AccountSettings() {
  const navigate = useNavigate()
  const supabaseUser = useStore((s) => s.supabaseUser)
  const syncStatus = useStore((s) => s.syncStatus)
  const lastSyncAt = useStore((s) => s.lastSyncAt)
  const signOut = useStore((s) => s.signOut)
  const manualSync = useStore((s) => s.manualSync)
  const toast = useToast()
  const btn = useApplePress()

  const [syncing, setSyncing] = useState(false)

  const handleManualSync = async () => {
    setSyncing(true)
    try {
      await manualSync()
      toast?.success('同步完成 ✅')
    } catch {
      toast?.error('同步失败')
    } finally {
      setSyncing(false)
    }
  }

  const handleLogout = async () => {
    await signOut()
    toast?.success('已退出登录')
  }

  const handleLogin = () => {
    navigate('/auth')
  }

  const syncStatusLabels = {
    idle: '学习统计已同步',
    syncing: '同步中...',
    error: '同步失败',
    offline: '离线',
  }

  const syncStatusColors = {
    idle: 'text-green-600 bg-green-50 border-green-200',
    syncing: 'text-yellow-600 bg-yellow-50 border-yellow-200',
    error: 'text-red-600 bg-red-50 border-red-200',
    offline: 'text-gray-500 bg-gray-50 border-gray-200',
  }

  // ---- 未登录 ----
  if (!supabaseUser) {
    return (
      <div className="space-y-6">
        <SettingCard title="云账户同步" desc="仅同步学习统计和账号信息。笔记、闪卡和错题内容仍保存在当前设备，请定期导出备份。">
          <div className="text-center py-4">
            <div className="text-5xl mb-4">☁️</div>
            <p className="text-gray-600 mb-2 font-medium">尚未登录云账户</p>
            <p className="text-sm text-gray-400 mb-6">
              {isSupabaseReady()
                ? '同步你的学习进度、成就和统计数据'
                : '云服务尚未配置，请在 .env 中设置 Supabase 参数'}
            </p>
            <button
              onClick={handleLogin}
              disabled={!isSupabaseReady()}
              {...btn.handlers} style={btn.style}
              className="px-6 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
            >
              登录 / 注册
            </button>
          </div>
        </SettingCard>

        <SettingCard title="同步范围说明" desc="以下数据会同步到云端">
          <ul className="space-y-2 text-sm text-gray-600">
            <li className="flex items-center gap-2">
              <span className="text-green-500">✅</span> 用户画像（昵称、年级、科目）
            </li>
            <li className="flex items-center gap-2">
              <span className="text-green-500">✅</span> 学习统计（连续天数、学习时长、热力图）
            </li>
            <li className="flex items-center gap-2">
              <span className="text-green-500">✅</span> 每日目标和成就
            </li>
            <li className="flex items-center gap-2">
              <span className="text-green-500">✅</span> 考试得分
            </li>
            <li className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-100">
              <span className="text-gray-400">🔒</span> 笔记和闪卡内容保存在本地，不会上传
            </li>
          </ul>
        </SettingCard>
      </div>
    )
  }

  // ---- 已登录 ----
  const avatarLetter = supabaseUser.email?.charAt(0).toUpperCase() || 'U'

  return (
    <div className="space-y-6">
      {/* 账号信息 */}
      <SettingCard title="账号信息" desc="你的云账户详情">
        <div className="flex items-center gap-4 mb-5">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-400 to-indigo-500 flex items-center justify-center text-xl font-bold text-white shadow-lg">
            {avatarLetter}
          </div>
          <div>
            <p className="font-semibold text-gray-800">{supabaseUser.email}</p>
            <p className="text-sm text-gray-400">云账户已关联</p>
          </div>
        </div>
        <button
          onClick={handleLogout}
          className="px-4 py-2 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50 transition-colors"
        >
          退出登录
        </button>
      </SettingCard>

      {/* 同步状态 */}
      <SettingCard title="同步状态" desc="数据的云同步情况">
        <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-medium ${syncStatusColors[syncStatus] || syncStatusColors.offline}`}>
          <span className={`w-2 h-2 rounded-full ${syncStatus === 'syncing' ? 'bg-yellow-400 animate-pulse' : syncStatus === 'idle' ? 'bg-green-500' : syncStatus === 'error' ? 'bg-red-500' : 'bg-gray-400'}`} />
          {syncStatusLabels[syncStatus] || syncStatusLabels.offline}
        </div>
        {lastSyncAt && (
          <p className="text-sm text-gray-400 mt-3">
            上次同步：{new Date(lastSyncAt).toLocaleString('zh-CN')}
          </p>
        )}
        <button
          onClick={handleManualSync}
          disabled={syncing || syncStatus === 'offline'}
          {...btn.handlers} style={btn.style}
          className="mt-4 px-4 py-2 text-sm bg-primary/10 text-primary rounded-lg hover:bg-primary/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {syncing ? '同步中...' : '🔄 立即同步'}
        </button>
      </SettingCard>

      {/* 同步范围 */}
      <SettingCard title="同步范围说明" desc="以下数据会同步到云端">
        <ul className="space-y-2 text-sm text-gray-600">
          <li className="flex items-center gap-2">
            <span className="text-green-500">✅</span> 用户画像（昵称、年级、科目）
          </li>
          <li className="flex items-center gap-2">
            <span className="text-green-500">✅</span> 学习统计（连续天数、学习时长、热力图）
          </li>
          <li className="flex items-center gap-2">
            <span className="text-green-500">✅</span> 每日目标和成就
          </li>
          <li className="flex items-center gap-2">
            <span className="text-green-500">✅</span> 考试得分和心流数据
          </li>
          <li className="flex items-center gap-2 mt-3 pt-3 border-t border-gray-100">
            <span className="text-gray-400">🔒</span> 笔记和闪卡内容保存在本地，不会上传
          </li>
        </ul>
      </SettingCard>
    </div>
  )
}

// ----- 主设置页面 -----
export default function Settings() {
  const [activeTab, setActiveTab] = useState('profile')
  const tabBtn = useApplePress()

  const renderContent = () => {
    switch (activeTab) {
      case 'profile': return <ProfileSettings />
      case 'general': return <GeneralSettings />
      case 'appearance': return <AppearanceSettings />
      case 'data': return <DataSettings />
      case 'account': return <AccountSettings />
      default: return null
    }
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* 头部 */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-800 mb-1">⚙️ 设置</h1>
        <p className="text-sm text-gray-400">自定义你的学习体验</p>
      </div>

      <div className="flex gap-6">
        {/* 左侧标签导航 */}
        <div className="w-48 shrink-0 space-y-1">
          {TABS.map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              {...tabBtn.handlers} style={tabBtn.style}
              className={`w-full flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                activeTab === tab.id
                  ? 'bg-primary/10 text-primary shadow-sm'
                  : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700'
              }`}>
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* 右侧设置内容 */}
        <div className="flex-1 min-w-0">
          {renderContent()}
        </div>
      </div>
    </div>
  )
}
