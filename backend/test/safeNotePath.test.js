/**
 * safeNotePath — 路径安全单元测试
 *
 * 使用 Node 内置 node:test, 无额外依赖。
 */
const { describe, it, after } = require('node:test')
const assert = require('node:assert')
const path = require('path')
const fs = require('fs')
const os = require('os')

const {
  validateNoteId,
  resolveSafeNotePath,
  checkFileSafety,
} = require('../src/utils/safeNotePath.js')

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'studytrace-test-'))
const VAULT_DIR = path.join(TMP_DIR, 'vault')

// Setup: create vault dir
fs.mkdirSync(path.join(VAULT_DIR, 'StudyTrace'), { recursive: true })

// ─── validateNoteId ────────────────────────────────────────────

describe('validateNoteId', () => {
  it('合法 ID 通过', () => {
    for (const id of ['abc', 'ABC123', 'note-1', 'note_1', 'a', 'A', '0', 'a'.repeat(128)]) {
      assert.ok(validateNoteId(id).valid, `should accept: ${id}`)
    }
  })

  it('空/undefined/null 拒绝', () => {
    assert.equal(validateNoteId('').valid, false)
    assert.equal(validateNoteId(undefined).valid, false)
    assert.equal(validateNoteId(null).valid, false)
  })

  it('含 .. 拒绝', () => {
    assert.equal(validateNoteId('..').valid, false)
    assert.equal(validateNoteId('../etc').valid, false)
    assert.equal(validateNoteId('a/../b').valid, false)
  })

  it('路径分隔符拒绝', () => {
    assert.equal(validateNoteId('a/b').valid, false)
    assert.equal(validateNoteId('a\\b').valid, false)
    assert.equal(validateNoteId('../../etc').valid, false)
  })

  it('超长 ID 拒绝', () => {
    assert.equal(validateNoteId('a'.repeat(129)).valid, false)
  })

  it('仅分隔符拒绝', () => {
    assert.equal(validateNoteId('___').valid, false)
    assert.equal(validateNoteId('---').valid, false)
    assert.equal(validateNoteId('_-_').valid, false)
  })
})

// ─── resolveSafeNotePath ───────────────────────────────────────

describe('resolveSafeNotePath', () => {
  it('合法 ID 返回正确路径', () => {
    const r = resolveSafeNotePath(VAULT_DIR, 'my-note')
    assert.ok(r.ok)
    assert.ok(r.filepath.endsWith('my-note.md'))
    assert.ok(r.filepath.includes('StudyTrace'))
  })

  it('拒绝 undefined vaultPath', () => {
    const r = resolveSafeNotePath(undefined, 'note')
    assert.equal(r.ok, false)
    assert.equal(r.status, 400)
  })

  it('拒绝空字符串 vaultPath', () => {
    const r = resolveSafeNotePath('', 'note')
    assert.equal(r.ok, false)
  })

  it('拒绝包含 .. 的 ID（路径穿越）', () => {
    const r = resolveSafeNotePath(VAULT_DIR, '../secret')
    assert.equal(r.ok, false)
  })

  it('拒绝绝对路径 ID', () => {
    const r = resolveSafeNotePath(VAULT_DIR, '/etc/passwd')
    assert.equal(r.ok, false)
  })

  it('拒绝反斜杠 ID', () => {
    const r = resolveSafeNotePath(VAULT_DIR, '..\\..\\etc')
    assert.equal(r.ok, false)
  })

  it('拒绝超长 ID', () => {
    const r = resolveSafeNotePath(VAULT_DIR, 'a'.repeat(200))
    assert.equal(r.ok, false)
  })
})

// ─── checkFileSafety ───────────────────────────────────────────

describe('checkFileSafety', () => {
  const notesDir = path.join(VAULT_DIR, 'StudyTrace')

  it('已存在的普通文件返回 exists=true, isSymlink=false', () => {
    const safeFile = path.join(notesDir, 'safe.md')
    fs.writeFileSync(safeFile, 'hello', 'utf-8')
    const r = checkFileSafety(safeFile)
    assert.equal(r.exists, true)
    assert.equal(r.isSymlink, false)
  })

  it('不存在的文件返回 exists=false', () => {
    const r = checkFileSafety(path.join(notesDir, 'nope.md'))
    assert.equal(r.exists, false)
  })
})

// Cleanup after all tests
after(() => {
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }) } catch {}
})
