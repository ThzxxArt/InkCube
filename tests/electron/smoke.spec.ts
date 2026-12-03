import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'

const root = process.cwd()
const require = createRequire(join(root, 'apps/desktop/package.json'))
const electronPath = require('electron') as unknown as string

test('真实 Electron 启动、preload 桥与窗口截图', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-electron-'))
  const logPath = join(root, 'test-results/electron-main.log')
  mkdirSync(join(root, 'test-results'), { recursive: true })
  const app = await electron.launch({
    executablePath: electronPath,
    args: [join(root, 'apps/desktop/out/main/index.js')],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      INKCUBE_SMOKE_LOG: logPath,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })
  app.process().stderr?.on('data', (chunk) => process.stderr.write(`[electron] ${chunk}`))
  app.process().stdout?.on('data', (chunk) => process.stdout.write(`[electron] ${chunk}`))
  app.process().on('exit', (code) => process.stdout.write(`[electron] exited ${code}\n`))
  try {
    const window = await app.firstWindow({ timeout: 60_000 })
    await expect(window).toHaveTitle(/InkCube/)
    await window.waitForSelector('.app-shell')
    const info = await window.evaluate(async () => {
      const bridge = (
        globalThis as unknown as {
          ink: { app: { info(): Promise<{ name: string; version: string }> } }
        }
      ).ink
      return bridge.app.info()
    })
    expect(info.name).toBe('InkCube')
    expect(info.version).toMatch(/^\d+\.\d+\.\d+/)
    mkdirSync('test-results', { recursive: true })
    await window.screenshot({ path: 'test-results/electron-smoke.png', fullPage: false })
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
  }
})
