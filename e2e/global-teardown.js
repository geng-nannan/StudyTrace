import { rmSync } from 'node:fs'
import { basename } from 'node:path'
import { tmpdir } from 'node:os'
import path from 'node:path'

export default async function globalTeardown() {
  const tempRoot = process.env.STUDYTRACE_E2E_TEMP_ROOT
  if (!tempRoot || !path.resolve(tempRoot).startsWith(path.resolve(tmpdir()))) return
  if (!basename(tempRoot).startsWith('studytrace-playwright-')) return
  rmSync(tempRoot, { recursive: true, force: true })
}
