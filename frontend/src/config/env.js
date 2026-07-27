/**
 * Environment configuration for StudyTrace
 */

/** 基础 env 导出（兼容现有代码） */
export const env = {
  apiBase: '/api',
  appTitle: '智学笔记',
  isDev: import.meta.env?.DEV ?? false,
  isProd: import.meta.env?.PROD ?? false,
}

/**
 * PathFlow adaptive feature configuration
 */
export const ADAPTIVE_CONFIG = {
  /** ZPD 区间 [low, high] — 掌握度在此区间视为"最近发展区" */
  ZPD_RANGE: [0.30, 0.70],

  /** ZPD 推荐最大数量 */
  ZPD_MAX_RECOMMENDATIONS: 5,

  /** BKT 默认参数 */
  BKT_DEFAULTS: {
    pL0: 0.50,
    pT: 0.15,
    pG: 0.10,
    pS: 0.08,
    pL: 0.50,
  },

  /** 心流得分权重 (9维) */
  FLOW_WEIGHTS: [0.15, 0.12, 0.18, 0.12, 0.10, 0.08, 0.05, 0.10, 0.10],

  /** 心流阈值 */
  FLOW_THRESHOLDS: {
    HIGH: 80,
    MEDIUM: 60,
    LOW: 40,
  },

  /** 心流快照间隔（毫秒，默认每5分钟） */
  FLOW_SNAPSHOT_INTERVAL: 300000,

  /** 极简模式淡出延迟（毫秒） */
  FOCUS_FADE_DELAY: 5000,

  /** 能量等级 → 难度过滤映射 */
  ENERGY_DIFFICULTY_MAP: {
    1: [1, 2],
    2: [1, 2, 3],
    3: [2, 3, 4],
    4: [3, 4, 5],
    5: [4, 5],
  },

  /** 习惯强度 → 路径跨度映射 */
  HABIT_HORIZON_MAP: {
    stable: 5,
    building: 3,
    recovering: 1,
    new: 0,
  },

  /** 难度甜点区间 [low, high] */
  TARGET_BAND: [0.70, 0.85],

  /** 后端 API 基础路径 */
  API_BASE: '/api',

  /** Worker 文件路径 */
  WORKERS: {
    BKT: '/src/workers/bkt.worker.js',
    ZPD: '/src/workers/zpd.worker.js',
  },
}

export default ADAPTIVE_CONFIG
