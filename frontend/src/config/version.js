/**
 * 版本号单一真值（ST-P1-02）
 *
 * 唯一来源：frontend/package.json 的 version 字段。
 *
 * 取值链路：
 *   构建/开发 —— vite.config.js 读 package.json，用 define 注入 __APP_VERSION__
 *   单元测试 —— vitest.config.ts 同样注入，保证测试环境与构建环境读到同一个值
 *   兜底     —— 两个全局都没注入时（例如在纯 Node 里 require），退回 package.json 字面导入
 *
 * 为什么不在别处再写一遍版本号：版本号出现在界面（侧边栏/关于）、诊断输出、
 * 备份导出元数据三个地方。任何一处单独硬编码都会和发布版本对不上账——
 * 修复前的实际状况就是 Layout 写 v2.0.0、关于页写 1.1.0、诊断写 2.0.0，
 * 而 package.json 是 1.0.0。
 */
import pkg from '../../package.json'

/** package.json 里的版本号（构建期由 vite define 覆盖） */
const INJECTED = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : null

/** 对外唯一版本入口：所有界面与导出都应该读这个常量 */
export const APP_VERSION = INJECTED || pkg.version

/** 带 v 前缀的展示形式（侧边栏等处使用） */
export const APP_VERSION_LABEL = 'v' + APP_VERSION

export default APP_VERSION
