import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const require = createRequire(import.meta.url)

export default async function globalSetup(): Promise<void> {
  const base = join(process.cwd(), 'test-results/electron-pages')
  rmSync(base, { recursive: true, force: true })
  mkdirSync(base, { recursive: true })
  const userData = join(base, 'user-data')
  const metaPath = join(base, 'meta.json')
  const seed = join(process.cwd(), 'tests/electron/seed.ts')

  let command = process.execPath
  let env = process.env
  try {
    const electron = require('electron') as string
    if (typeof electron === 'string' && existsSync(electron)) {
      command = electron
      env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    }
  } catch {
    // 本地未下载 Electron 时退回 Node
  }

  try {
    execFileSync(command, ['--import', 'tsx', seed, userData, metaPath], {
      cwd: process.cwd(),
      env,
      stdio: 'inherit',
    })
  } catch (error) {
    if (command === process.execPath) throw error
    rmSync(userData, { recursive: true, force: true })
    rmSync(metaPath, { force: true })
    mkdirSync(userData, { recursive: true })
    execFileSync(process.execPath, ['--import', 'tsx', seed, userData, metaPath], {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit',
    })
  }
}
