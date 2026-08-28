# 交互式点击动态效果系统（单文件版）

## 🎯 核心特性

- ✅ **零路径问题**：单文件架构，所有代码在 `ClickEffects.jsx`
- ✅ **随时可改**：通过 `useClickEffects()` Hook 实时调整配置
- ✅ **随时可回退**：删 2 文件 + 删 1 行引用即可
- ✅ **7 种动画效果**：涟漪、粒子、缩放、脉冲、星光、爆炸、波浪
- ✅ **完整撤销/重做**：Ctrl+Z / Ctrl+Y + 按钮触发
- ✅ **高性能**：CSS 动画 + 节流 + 自动清理
- ✅ **响应式**：移动端/桌面端均可用

---

## 📁 文件结构（极简）

```
frontend/src/
├── components/
│   └── ClickEffects.jsx          # 核心组件（单文件）
└── pages/
    └── ClickEffectsDemo.jsx      # 演示页面（可选）
```

---

## 🚀 快速开始

### 方式一：全局启用（推荐）

在 `App.jsx` 中添加：

```jsx
import { ClickEffectsProvider, ClickEffectsOverlay } from './components/ClickEffects.jsx'

function App() {
  return (
    <ClickEffectsProvider>
      <YourExistingApp />
      <ClickEffectsOverlay />  {/* 添加这一行 */}
    </ClickEffectsProvider>
  )
}
```

现在整个应用的点击都会有动画效果！

### 方式二：仅特定组件使用

```jsx
import { ClickEffectsProvider, useClickEffects } from './components/ClickEffects.jsx'

function MyComponent() {
  const { triggerFromEvent, undo, redo } = useClickEffects()

  return (
    <div>
      <button onClick={(e) => triggerFromEvent(e, 'particle')}>
        点我试试粒子效果！
      </button>
      <button onClick={undo}>↩️ 撤销</button>
      <button onClick={redo}>↪️ 重做</button>
    </div>
  )
}

// 使用时需要用 Provider 包裹
function App() {
  return (
    <ClickEffectsProvider>
      <MyComponent />
    </ClickEffectsProvider>
  )
}
```

### 方式三：查看演示页面

启动开发服务器后访问：
```
http://localhost:5173/click-effects-demo
```

---

## ⌨️ 快捷键

| 快捷键 | 功能 |
|--------|------|
| `Ctrl+Z` / `Cmd+Z` | 撤销上一次点击效果 |
| `Ctrl+Y` / `Cmd+Shift+Z` | 重做已撤销的效果 |

---

## 🎨 7 种动画效果

| 类型 | 常量名 | 描述 |
|------|--------|------|
| 涟漪扩散 | `ripple` | 默认效果，水波纹状扩散 |
| 粒子爆发 | `particle` | 从中心向外发射彩色粒子 |
| 缩放弹跳 | `scale` | 弹性缩放效果 |
| 脉冲波纹 | `pulse` | 多层脉冲波纹 |
| 星光闪烁 | `sparkle` | 四角星闪烁效果 |
| 爆炸效果 | `explosion` | 爆炸碎片飞散 |
| 波浪扩散 | `wave` | 旋转波浪扩散 |

---

## 🔧 useClickEffects() Hook API

### 状态

```jsx
const {
  // 数据
  effects,        // 当前活跃的效果列表
  undoStack,      // 撤销栈
  redoStack,      // 重做栈
  config,         // 当前配置
  stats,          // 统计信息

  // 计算属性
  canUndo,        // 是否可以撤销
  canRedo,        // 是否可以重做
  isEnabled,      // 是否启用
  activeCount,    // 活跃效果数量
} = useClickEffects()
```

### 方法

```jsx
const {
  // 触发效果
  triggerClick(x, y, animationType),           // 直接指定坐标
  triggerFromEvent(e, animationType),          // 从事件触发

  // 撤销/重做
  undo(),              // 撤销
  redo(),              // 重做

  // 配置管理
  updateConfig({ duration: 1000, particleCount: 20 }),  // 更新配置
  toggleEnabled(),     // 切换启用/禁用
  clearAll(),          // 清除所有历史和效果

  // 常量
  ANIMATION_TYPES,     // 动画类型常量
} = useClickEffects()
```

---

## ⚙️ 可配置参数

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `duration` | 600 | 动画持续时间 (ms) |
| `maxHistory` | 50 | 最大历史记录数 |
| `throttle` | 50 | 点击节流延迟 (ms) |
| `particleCount` | 12 | 粒子数量 |
| `rippleCount` | 3 | 涟漪圈数 |
| `enabled` | true | 是否启用 |
| `autoCleanup` | 1000 | 自动清理延迟 (ms) |

---

## 🗑️ 完全回退指南

### 方法一：禁用系统（保留代码）

```jsx
// 在任意组件中
const { toggleEnabled } = useClickEffects()
toggleEnabled()  // 禁用后所有效果停止
```

### 方法二：清除所有数据

```jsx
const { clearAll } = useClickEffects()
clearAll()  // 清除所有历史记录和当前效果
```

### 方法三：完全移除（推荐）

#### 步骤 1：删除 2 个文件

```bash
rm frontend/src/components/ClickEffects.jsx
rm frontend/src/pages/ClickEffectsDemo.jsx
```

#### 步骤 2：删除 1 行 App.jsx 引用

```diff
// App.jsx
-import { ClickEffectsProvider, ClickEffectsOverlay } from './components/ClickEffects.jsx'

 function App() {
   return (
-    <ClickEffectsProvider>
       <YourExistingApp />
-      <ClickEffectsOverlay />
-    </ClickEffectsProvider>
   )
 }
```

#### 步骤 3：（可选）删除演示路由

```diff
// App.jsx
-const LazyClickEffectsDemo = lazy(() => import('./pages/ClickEffectsDemo.jsx'))
-<Route path="click-effects-demo" element={...} />
```

完成！项目将完全恢复到未集成前的状态。

---

## 💡 技术亮点

### 单文件架构的优势

1. **零路径问题**：所有代码在一个文件，导入路径只有 `./components/ClickEffects.jsx`
2. **易于理解**：Redux 风格的 Context + useReducer，逻辑清晰
3. **易于维护**：修改一个文件即可，不用在多个文件间跳转
4. **易于回退**：删除 2 个文件 + 删 1 行引用即可完全移除

### 性能优化

1. **CSS 动画为主**：GPU 加速，性能极佳
2. **节流防卡顿**：默认 50ms 节流，可配置
3. **自动清理**：已完成动画自动从 DOM 移除
4. **内联样式**：避免外部 CSS 文件加载

### 响应式设计

- 移动端：触摸事件支持
- 桌面端：鼠标事件支持
- 自适应布局：演示页面支持移动端

---

## 🧪 测试

构建验证：
```bash
cd frontend && npm run build
# ✅ built in 3.37s
```

访问演示页面：
```
http://localhost:5173/click-effects-demo
```

---

## 📝 更新日志

### v2.0.0 (2026-08-26)
- ✅ 重构为单文件架构（零路径问题）
- ✅ 使用 React Context + useReducer（无需外部 Store）
- ✅ 简化回退流程（删 2 文件 + 删 1 行）
- ✅ 添加演示页面（`/click-effects-demo`）
- ✅ 构建验证通过

---

## 📄 许可证

本项目部分遵循 StudyTrace 主项目的许可证。
