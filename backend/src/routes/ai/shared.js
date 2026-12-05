/**
 * AI 路由共用入参校验。
 *
 * 只放被 ≥2 个子模块使用、且零依赖的纯函数。单条路由专用的 helper 请随路由留在
 * 各自模块里——否则这里会变成第二个杂物间。
 */

// ==================== 入参类型校验（ST-AUD-006）====================
/**
 * 背景：路由在业务 try 之外就对字段做 .trim() 或属性读取（subject.trim()、
 * scorePoints.map(p => p.point)），畸形入参（subject: {}、scorePoints: [null]）
 * 会抛 TypeError；Express 4 不会把 async handler 的 rejection 交给错误中间件，
 * 请求既不 400 也不 500，而是逃逸成 unhandledRejection 挂到 180s 才超时。
 * 因此所有对外字段先在这里做类型/范围校验，畸形请求立即 400、不触达上游。
 *
 * 约定：字符串/数组原样返回（调用方原有的 .trim() 在类型保证后变得安全），
 * 数字与数组元素返回归一化后的值。
 *
 * @param {object} body 请求体
 * @param {Object<string, object>} spec 字段规则：
 *   { type: 'string'|'array'|'number', label, required, default,
 *     maxLength, minLength, maxLength(array), min, max, integer, items,
 *     missingMessage, minMessage, maxMessage, rangeMessage }
 * @returns {{ok: true, values: object} | {ok: false, status: number, code: string, message: string}}
 */
function readFields(body, spec) {
  const values = {}
  const source = body && typeof body === 'object' ? body : {}
  for (const [key, rule] of Object.entries(spec)) {
    const label = rule.label || key
    const raw = source[key]
    if (raw === undefined || raw === null || raw === '') {
      if (rule.required) return fieldFail(rule.missingMessage || `缺少${label}`)
      values[key] = rule.default !== undefined ? rule.default : ''
      continue
    }
    // 按类型分派到各自的 reader（2026-12-05 从单函数 if 链拆出，原复杂度 42）。
    // hasOwnProperty 判定而非直接下标：rule.type 若传 'toString' / 'constructor'
    // 这类原型属性名，直接 FIELD_READERS[rule.type] 会取到 Object.prototype 上的函数，
    // 把「校验规则无效」变成「调用原型函数」——静默放行畸形入参。
    if (!Object.prototype.hasOwnProperty.call(FIELD_READERS, rule.type)) {
      return fieldFail(`${label}的校验规则无效`, 'INVALID_RULE')
    }
    const result = FIELD_READERS[rule.type](raw, rule, label)
    if (!result.ok) return result
    values[key] = result.value
  }
  return { ok: true, values }
}

/** 字符串字段：类型、必填非空白、长度上限。约定原样返回（调用方自己 .trim()）。 */
function readStringField(raw, rule, label) {
  if (typeof raw !== 'string') return fieldFail(`${label}格式不正确`)
  if (rule.required && !raw.trim()) return fieldFail(rule.missingMessage || `缺少${label}`)
  if (rule.maxLength && raw.length > rule.maxLength) return fieldFail(`${label}过长`, 'FIELD_TOO_LONG')
  return { ok: true, value: raw }
}

/** 数组字段：类型、长度上下限；带 items 规则时逐项递归校验。 */
function readArrayField(raw, rule, label) {
  if (!Array.isArray(raw)) return fieldFail(`${label}格式不正确`)
  if (rule.minLength && raw.length < rule.minLength) return fieldFail(rule.minMessage || `缺少${label}`)
  if (rule.maxLength && raw.length > rule.maxLength) return fieldFail(rule.maxMessage || `${label}过多`)
  if (!rule.items) return { ok: true, value: raw }
  return readArrayItems(raw, rule.items, label)
}

/** 数组元素校验：元素必须是普通对象，逐项过 readFields（支持嵌套）。 */
function readArrayItems(raw, itemSpec, label) {
  const items = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return fieldFail(`${label}格式不正确`)
    const itemCheck = readFields(item, itemSpec)
    if (!itemCheck.ok) return itemCheck
    items.push(itemCheck.values)
  }
  return { ok: true, value: items }
}

/** 数字字段：有限性、整数要求、上下界。返回归一化后的 number。 */
function readNumberField(raw, rule, label) {
  const n = Number(raw)
  if (!Number.isFinite(n) || (rule.integer && !Number.isInteger(n))) return fieldFail(`${label}格式不正确`)
  if (rule.min !== undefined && n < rule.min) return fieldFail(rule.rangeMessage || `${label}超出允许范围`)
  if (rule.max !== undefined && n > rule.max) return fieldFail(rule.rangeMessage || `${label}超出允许范围`)
  return { ok: true, value: n }
}

// Object.create(null) 去掉原型链：见 readFields 里 hasOwnProperty 判定的那段说明。
const FIELD_READERS = Object.assign(Object.create(null), {
  string: readStringField,
  array: readArrayField,
  number: readNumberField,
})

function fieldFail(message, code = 'INVALID_FIELD') {
  return { ok: false, status: 400, code, message }
}

/** 写出校验失败响应（畸形请求立即 400，不进入任何业务分支、不触达上游） */
function sendFieldError(res, check) {
  res.status(check.status).json({ error: check.message, code: check.code })
  return true
}

/** 排队预算被拒 → 429（可重试）；返回 true 表示已写出响应 */
function sendBusyIfNeeded(res, err) {
  if (err?.code !== 'AI_BUSY') return false
  res.status(429).json({ error: err.message, code: 'AI_BUSY' })
  return true
}

module.exports = {
  readFields,
  fieldFail,
  sendFieldError,
  sendBusyIfNeeded,
}
