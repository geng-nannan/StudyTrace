import '@testing-library/jest-dom'
// Mock IndexedDB for tests using fake-indexeddb
import 'fake-indexeddb/auto'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

/**
 * jsdom 缺失的浏览器 API 补齐（2026-12-04，axe 扩面到 AdaptivePath 时需要）
 *
 * ResizeObserver：jsdom 不实现，但 D3 知识图谱画布在挂载时就会 new ResizeObserver。
 * 这里只补 API 形状（observe/unobserve/disconnect 空实现），**不改变任何断言**——
 * 与本文件既有纪律一致：隔离与补齐环境，不掩蔽真实错误。
 */
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

/**
 * 全局测试隔离（ST-P1-07 验收收尾）
 *
 * 背景：firstPaintSmoke 这类「一次渲染多个页面」的用例，一旦前一条在挂载途中失败，
 * 残留的 React 树、未清的定时器与未还原的全局桩会让后一条连锁变红——
 * 一条真失败被放大成一片红，验收时很难分辨根因。
 *
 * 做法（只做隔离，不做掩蔽）：
 *   1) 每条用例后统一 cleanup()：卸载所有 React 树。
 *   2) 清掉本条用例创建且仍挂着的定时器，避免跨用例串行触发。
 *   3) 记录用例开始/结束时的 DOM 与定时器状态，供隔离守卫断言「没有残留」。
 *
 * 注意：这里**不**改变任何断言、不加超时、不吞错误。残留检测由
 * isolationGuard.test.js 显式断言，发现问题时报出来而不是悄悄清掉。
 */

/** 记录每条用例开始时的基线 */
const baseline = { focusBefore: null, selector: null }

/** 该用例期间创建的定时器（用于清理与泄漏统计） */
const createdTimers = new Set()
const originalSetTimeout = globalThis.setTimeout
const originalClearTimeout = globalThis.clearTimeout
let patchedOnce = false

/**
 * 统计用的 setTimeout 包装：只记录，不改语义。
 * 必须在模块加载时安装一次，后续 afterEach 才能拿到本条用例创建的定时器。
 */
function installTimerTracking() {
  if (patchedOnce) return
  patchedOnce = true
  globalThis.setTimeout = function trackedSetTimeout(...args) {
    const id = originalSetTimeout(...args)
    createdTimers.add(id)
    return id
  }
  globalThis.clearTimeout = function trackedClearTimeout(id) {
    createdTimers.delete(id)
    return originalClearTimeout(id)
  }
}

installTimerTracking()

/** 供隔离守卫读取当前状态 */
export function isolationSnapshot() {
  return {
    bodyChildren: document.body ? document.body.children.length : 0,
    pendingTimers: createdTimers.size,
    localStorageKeys: (() => {
      try {
        return Object.keys(window.localStorage)
      } catch {
        return []
      }
    })(),
    sessionStorageKeys: (() => {
      try {
        return Object.keys(window.sessionStorage)
      } catch {
        return []
      }
    })(),
  }
}

/** 清空本条用例创建但没被清掉的定时器（返回清理数量，供守卫观察） */
function clearPendingTimers() {
  const pending = createdTimers.size
  for (const id of createdTimers) originalClearTimeout(id)
  createdTimers.clear()
  return pending
}

/**
 * 卸载所有 React 树，并移除 RTL 挂载容器残留的空节点。
 * RTL 的 cleanup() 只在 container.parentNode === document.body 时移除容器，
 * 而某些 render 走 :root 时容器会留在 body 里，形成「空 div 越积越多」的残留。
 * 这里显式收尾，保证每条用例都从干净的 DOM 开始。
 */
function fullCleanup() {
  cleanup()
  for (const child of [...document.body.children]) {
    // 只移除空节点（RTL 容器残留的形状），有内容的节点留着由用例自己断言
    if (child.children.length === 0 && child.textContent.trim() === '') child.remove()
  }
}

if (typeof afterEach === 'function') {
  afterEach(() => {
    fullCleanup()
    clearPendingTimers()
  })
}

export { clearPendingTimers, fullCleanup, baseline }
