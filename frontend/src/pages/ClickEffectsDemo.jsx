/**
 * ClickEffectsDemo — 点击效果系统演示页面
 *
 * 展示所有功能：
 * - 7 种动画效果选择
 * - 实时演示区域
 * - 撤销/重做操作
 * - 参数实时调节
 * - 统计信息
 * - 完整回退演示
 */

import { useState, useCallback } from 'react'
import { ClickEffectsProvider, ClickEffectsOverlay, useClickEffects } from '../components/ClickEffects.jsx'
import CuteIcon from '../components/CuteIcon.jsx'

// ==================== 演示主组件 ====================

function ClickEffectsDemoContent() {
  const [selectedAnimation, setSelectedAnimation] = useState('ripple')
  const [clickCount, setClickCount] = useState(0)

  const {
    triggerFromEvent,
    undo,
    redo,
    canUndo,
    canRedo,
    updateConfig,
    config,
    stats,
    isEnabled,
    toggleEnabled,
    clearAll,
    activeCount,
    ANIMATION_TYPES,
  } = useClickEffects()

  const handleDemoAreaClick = useCallback((e) => {
    triggerFromEvent(e, selectedAnimation)
    setClickCount(c => c + 1)
  }, [triggerFromEvent, selectedAnimation])

  const animationNames = {
    ripple: '涟漪扩散',
    particle: '粒子爆发',
    scale: '缩放弹跳',
    pulse: '脉冲波纹',
    sparkle: '星光闪烁',
    explosion: '爆炸效果',
    wave: '波浪扩散',
  }

  return (
    <div className="click-effects-demo">
      <ClickEffectsOverlay />

      <div className="demo-container">
        <header className="demo-header">
          <h1>交互式点击动态效果系统</h1>
          <p>单文件架构 · 零路径问题 · 随时可改 · 随时可回退</p>
        </header>

        <div className="demo-content">
          {/* 左侧：动画选择 + 演示区域 */}
          <div className="demo-main">
            {/* 动画选择器 */}
            <section className="animation-selector">
              <h2>选择动画效果</h2>
              <div className="animation-grid">
                {Object.values(ANIMATION_TYPES).map(type => (
                  <button
                    key={type}
                    className={`animation-card ${selectedAnimation === type ? 'active' : ''}`}
                    onClick={() => setSelectedAnimation(type)}
                  >
                    <div className="animation-preview" data-type={type} />
                    <span className="animation-name">{animationNames[type]}</span>
                    <code className="animation-code">{type}</code>
                  </button>
                ))}
              </div>
            </section>

            {/* 演示区域 */}
            <section
              className="demo-area"
              onClick={handleDemoAreaClick}
            >
              <div className="demo-area-hint">
                <span className="hint-title">
                  点击此区域查看「{animationNames[selectedAnimation]}」
                </span>
                <span className="hint-stats">
                  已点击 {clickCount} 次 · 活跃效果 {activeCount} 个
                </span>
              </div>
              <div className="grid-background" />
            </section>
          </div>

          {/* 右侧：控制面板 */}
          <aside className="demo-sidebar">
            {/* 快捷操作 */}
            <section className="control-panel">
              <h3 className="inline-flex items-center gap-1.5"><CuteIcon name="zap" size={16} />快捷操作</h3>
              <div className="button-group">
                <button
                  className="control-btn undo-btn"
                  onClick={undo}
                  disabled={!canUndo}
                >
                  <span className="btn-icon">↩️</span>
                  撤销
                  <kbd>Ctrl+Z</kbd>
                </button>
                <button
                  className="control-btn redo-btn"
                  onClick={redo}
                  disabled={!canRedo}
                >
                  <span className="btn-icon">↪️</span>
                  重做
                  <kbd>Ctrl+Y</kbd>
                </button>
              </div>
            </section>

            {/* 参数调节 */}
            <section className="control-panel">
              <h3 className="inline-flex items-center gap-1.5"><CuteIcon name="sliders" size={16} />参数调节</h3>
              <div className="param-group">
                <label>
                  <span>持续时间</span>
                  <strong>{config.duration}ms</strong>
                </label>
                <input
                  type="range"
                  min="200"
                  max="2000"
                  step="100"
                  aria-label="持续时间"
                  value={config.duration}
                  onChange={(e) => updateConfig({ duration: parseInt(e.target.value) })}
                />
              </div>
              <div className="param-group">
                <label>
                  <span>粒子数量</span>
                  <strong>{config.particleCount}</strong>
                </label>
                <input
                  type="range"
                  min="4"
                  max="30"
                  step="1"
                  aria-label="粒子数量"
                  value={config.particleCount}
                  onChange={(e) => updateConfig({ particleCount: parseInt(e.target.value) })}
                />
              </div>
              <div className="param-group">
                <label>
                  <span>节流延迟</span>
                  <strong>{config.throttle}ms</strong>
                </label>
                <input
                  type="range"
                  min="10"
                  max="200"
                  step="10"
                  aria-label="节流延迟"
                  value={config.throttle}
                  onChange={(e) => updateConfig({ throttle: parseInt(e.target.value) })}
                />
              </div>
              <div className="param-group">
                <label>
                  <span>涟漪圈数</span>
                  <strong>{config.rippleCount}</strong>
                </label>
                <input
                  type="range"
                  min="1"
                  max="6"
                  step="1"
                  aria-label="涟漪圈数"
                  value={config.rippleCount}
                  onChange={(e) => updateConfig({ rippleCount: parseInt(e.target.value) })}
                />
              </div>
            </section>

            {/* 统计信息 */}
            <section className="control-panel">
              <h3 className="inline-flex items-center gap-1.5"><CuteIcon name="analytics" size={16} />统计信息</h3>
              <div className="stats-list">
                <div className="stat-row">
                  <span>总点击次数</span>
                  <strong>{stats.total}</strong>
                </div>
                <div className="stat-row">
                  <span>撤销次数</span>
                  <strong>{stats.undo}</strong>
                </div>
                <div className="stat-row">
                  <span>重做次数</span>
                  <strong>{stats.redo}</strong>
                </div>
                <div className="stat-row">
                  <span>系统状态</span>
                  <strong className={isEnabled ? 'status-on' : 'status-off'}>
                    {isEnabled ? '✅ 已启用' : '❌ 已禁用'}
                  </strong>
                </div>
              </div>
            </section>

            {/* 危险操作 */}
            <section className="control-panel danger-panel">
              <h3 className="inline-flex items-center gap-1.5"><CuteIcon name="warning" size={16} />回退操作</h3>
              <p className="danger-desc">
                点击下方按钮可完全禁用并清除所有效果。
              </p>
              <div className="danger-actions">
                <button
                  className="danger-btn toggle-btn"
                  onClick={toggleEnabled}
                >
                  {isEnabled ? '🔴 完全禁用' : '🟢 重新启用'}
                </button>
                <button
                  className="danger-btn clear-btn"
                  onClick={clearAll}
                >
                  <CuteIcon name="trash" size={14} className="inline mr-1" />清除所有历史
                </button>
              </div>
            </section>
          </aside>
        </div>

        {/* 使用说明 */}
        <section className="usage-guide">
          <h2 className="inline-flex items-center gap-1.5"><CuteIcon name="book" size={18} />使用说明</h2>
          <div className="guide-grid">
            <div className="guide-card">
              <h3>1️⃣ 全局启用</h3>
              <pre>{`// App.jsx
import { ClickEffectsProvider, ClickEffectsOverlay } from './components/ClickEffects.jsx'

function App() {
  return (
    <ClickEffectsProvider>
      <YourApp />
      <ClickEffectsOverlay />
    </ClickEffectsProvider>
  )
}`}</pre>
            </div>
            <div className="guide-card">
              <h3>2️⃣ 编程式调用</h3>
              <pre>{`import { useClickEffects } from './components/ClickEffects.jsx'

function MyComponent() {
  const { triggerFromEvent } = useClickEffects()

  return (
    <button onClick={(e) => triggerFromEvent(e, 'particle')}>
      点我
    </button>
  )
}`}</pre>
            </div>
            <div className="guide-card">
              <h3>3️⃣ 完全回退</h3>
              <pre>{`// 删除 2 个文件：
// - components/ClickEffects.jsx
// - pages/ClickEffectsDemo.jsx

// 删除 1 行 App.jsx：
// - import { ClickEffectsProvider, ClickEffectsOverlay } ...`}</pre>
            </div>
          </div>
        </section>
      </div>

      {/* 样式 */}
      <style>{`
        .click-effects-demo {
          min-height: 100vh;
          background: linear-gradient(135deg, #0f0f1a 0%, #1a1a2e 100%);
          color: #e5e7eb;
          padding: 40px 20px;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }

        .demo-container {
          max-width: 1400px;
          margin: 0 auto;
        }

        .demo-header {
          text-align: center;
          margin-bottom: 40px;
        }

        .demo-header h1 {
          font-size: 36px;
          font-weight: 800;
          margin: 0 0 12px 0;
          background: linear-gradient(135deg, #818cf8, #c084fc);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          background-clip: text;
        }

        .demo-header p {
          color: #9ca3af;
          margin: 0;
          font-size: 16px;
        }

        .demo-content {
          display: grid;
          grid-template-columns: 1fr 380px;
          gap: 24px;
          margin-bottom: 40px;
        }

        @media (max-width: 1024px) {
          .demo-content {
            grid-template-columns: 1fr;
          }
        }

        /* 动画选择器 */
        .animation-selector h2 {
          margin: 0 0 20px 0;
          font-size: 20px;
          color: #d1d5db;
        }

        .animation-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
          gap: 12px;
          margin-bottom: 24px;
        }

        .animation-card {
          background: rgba(255, 255, 255, 0.05);
          border: 2px solid transparent;
          border-radius: 12px;
          padding: 16px 12px;
          cursor: pointer;
          transition: all 0.2s ease;
          text-align: center;
        }

        .animation-card:hover {
          background: rgba(99, 102, 241, 0.15);
          border-color: rgba(99, 102, 241, 0.3);
          transform: translateY(-2px);
        }

        .animation-card.active {
          background: rgba(99, 102, 241, 0.2);
          border-color: #6366f1;
          box-shadow: 0 0 20px rgba(99, 102, 241, 0.3);
        }

        .animation-preview {
          width: 48px;
          height: 48px;
          margin: 0 auto 12px;
          border-radius: 50%;
          background: rgba(99, 102, 241, 0.2);
          position: relative;
        }

        .animation-preview::after {
          content: '';
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #818cf8;
        }

        .animation-name {
          display: block;
          font-size: 14px;
          font-weight: 500;
          color: #d1d5db;
          margin-bottom: 4px;
        }

        .animation-code {
          display: block;
          font-size: 11px;
          color: #6b7280;
          font-family: 'SF Mono', Monaco, monospace;
        }

        /* 演示区域 */
        .demo-area {
          position: relative;
          min-height: 400px;
          background: rgba(255, 255, 255, 0.03);
          border: 2px dashed rgba(99, 102, 241, 0.3);
          border-radius: 16px;
          overflow: hidden;
          cursor: crosshair;
          transition: border-color 0.2s;
        }

        .demo-area:hover {
          border-color: rgba(99, 102, 241, 0.6);
        }

        .demo-area-hint {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          text-align: center;
          pointer-events: none;
          z-index: 1;
        }

        .hint-title {
          display: block;
          font-size: 18px;
          color: #9ca3af;
          margin-bottom: 8px;
        }

        .hint-stats {
          display: block;
          font-size: 13px;
          color: #6b7280;
        }

        .grid-background {
          position: absolute;
          inset: 0;
          background-image:
            linear-gradient(rgba(99, 102, 241, 0.05) 1px, transparent 1px),
            linear-gradient(90deg, rgba(99, 102, 241, 0.05) 1px, transparent 1px);
          background-size: 40px 40px;
          pointer-events: none;
        }

        /* 侧边栏 */
        .demo-sidebar {
          display: flex;
          flex-direction: column;
          gap: 20px;
        }

        .control-panel {
          background: rgba(255, 255, 255, 0.05);
          border-radius: 12px;
          padding: 20px;
          border: 1px solid rgba(255, 255, 255, 0.08);
        }

        .control-panel h3 {
          margin: 0 0 16px 0;
          font-size: 16px;
          color: #d1d5db;
        }

        .button-group {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .control-btn {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 12px 16px;
          background: rgba(99, 102, 241, 0.15);
          border: 1px solid rgba(99, 102, 241, 0.3);
          color: #818cf8;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
        }

        .control-btn:hover:not(:disabled) {
          background: rgba(99, 102, 241, 0.25);
          border-color: rgba(99, 102, 241, 0.5);
        }

        .control-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .btn-icon {
          font-size: 16px;
        }

        .control-btn kbd {
          padding: 2px 6px;
          background: rgba(255, 255, 255, 0.08);
          border: 1px solid rgba(255, 255, 255, 0.15);
          border-radius: 4px;
          font-size: 11px;
          font-family: monospace;
        }

        /* 参数组 */
        .param-group {
          margin-bottom: 14px;
        }

        .param-group label {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 13px;
          color: #9ca3af;
          margin-bottom: 6px;
        }

        .param-group label strong {
          color: #d1d5db;
        }

        .param-group input[type="range"] {
          width: 100%;
          accent-color: #6366f1;
        }

        /* 统计列表 */
        .stats-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .stat-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 13px;
          padding: 10px 12px;
          background: rgba(255, 255, 255, 0.03);
          border-radius: 6px;
        }

        .stat-row span {
          color: #9ca3af;
        }

        .stat-row strong {
          color: #d1d5db;
        }

        /* 作用域已限定在 .click-effects-demo 内，父选择器优先级已高于全局，无需强制覆盖 */
        .click-effects-demo .status-on {
          color: #34d399;
        }

        .click-effects-demo .status-off {
          color: #f87171;
        }

        /* 危险面板 */
        .danger-panel {
          border-color: rgba(239, 68, 68, 0.2);
          background: rgba(239, 68, 68, 0.05);
        }

        .danger-desc {
          font-size: 13px;
          color: #fca5a5;
          line-height: 1.5;
          margin: 0 0 12px 0;
        }

        .danger-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .danger-btn {
          width: 100%;
          padding: 12px 16px;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
          border: 1px solid;
        }

        .toggle-btn {
          background: rgba(239, 68, 68, 0.15);
          border-color: rgba(239, 68, 68, 0.3);
          color: #f87171;
        }

        .toggle-btn:hover {
          background: rgba(239, 68, 68, 0.25);
        }

        .clear-btn {
          background: rgba(251, 191, 36, 0.15);
          border-color: rgba(251, 191, 36, 0.3);
          color: #fbbf24;
        }

        .clear-btn:hover {
          background: rgba(251, 191, 36, 0.25);
        }

        /* 使用说明 */
        .usage-guide h2 {
          font-size: 22px;
          margin: 0 0 20px 0;
          color: #d1d5db;
        }

        .guide-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
          gap: 20px;
        }

        .guide-card {
          background: rgba(255, 255, 255, 0.05);
          border-radius: 12px;
          padding: 20px;
          border: 1px solid rgba(255, 255, 255, 0.08);
        }

        .guide-card h3 {
          margin: 0 0 12px 0;
          font-size: 15px;
          color: #818cf8;
        }

        .guide-card pre {
          background: rgba(0, 0, 0, 0.3);
          padding: 14px;
          border-radius: 8px;
          overflow-x: auto;
          font-size: 12px;
          line-height: 1.6;
          color: #d1d5db;
          margin: 0;
        }

        @media (max-width: 768px) {
          .demo-header h1 {
            font-size: 28px;
          }

          .animation-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .guide-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  )
}

// ==================== 导出的演示页面 ====================

export default function ClickEffectsDemo() {
  return (
    <ClickEffectsProvider>
      <ClickEffectsDemoContent />
    </ClickEffectsProvider>
  )
}
