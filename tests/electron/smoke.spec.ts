import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import { RULEPACK_VERSION } from '@inkcube/contract'

const root = process.cwd()

test('渲染文件缺失时显示兜底页，托盘仍然可用', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-electron-fallback-'))
  const logPath = join(root, 'test-results/electron-fallback.log')
  mkdirSync(join(root, 'test-results'), { recursive: true })
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      join(root, 'tests/electron/wrapper'),
    ],
    chromiumSandbox: false,
    env: {
      ...process.env,
      INKCUBE_USER_DATA: userData,
      INKCUBE_DISABLE_SAFE_STORAGE: '1',
      INKCUBE_DISABLE_AUTO_UPDATE: '1',
      INKCUBE_SMOKE_RENDERER_FAIL: '1',
      INKCUBE_SMOKE_LOG: logPath,
    },
  })
  try {
    const window = await app.firstWindow({ timeout: 60_000 })
    await expect(window.locator('body')).toContainText('InkCube 界面加载失败', {
      timeout: 20_000,
    })
    await expect(window.locator('body')).toContainText('请先完全退出 InkCube')
    const log = readFileSync(logPath, 'utf8')
    expect(log).toContain('tray ready')
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
  }
})

test('真实 Electron 启动、preload 桥与窗口截图', async () => {
  const userData = mkdtempSync(join(tmpdir(), 'inkcube-electron-'))
  const logPath = join(root, 'test-results/electron-main.log')
  mkdirSync(join(root, 'test-results'), { recursive: true })
  const app = await electron.launch({
    args: [
      '--disable-gpu',
      '--disable-gpu-compositing',
      '--disable-dev-shm-usage',
      join(root, 'tests/electron/wrapper'),
    ],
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
          ink: {
            app: {
              info(): Promise<{
                name: string
                version: string
                rulepackVersion: string
                migrationVersion: number
              }>
            }
          }
        }
      ).ink
      return bridge.app.info()
    })
    expect(info.name).toBe('InkCube')
    expect(info.version).toMatch(/^\d+\.\d+\.\d+/)
    expect(info.rulepackVersion).toBe(RULEPACK_VERSION)
    expect(info.migrationVersion).toBe(2)
    const runtime = await window.evaluate(async () => {
      const bridge = (
        globalThis as unknown as {
          ink: {
            plugins: {
              runtime(): Promise<{
                plugins: Array<{ id: string; status: string }>
                contributions: { gates: number }
              }>
            }
          }
        }
      ).ink
      return bridge.plugins.runtime()
    })
    expect(runtime.plugins.some((plugin) => plugin.status === 'active')).toBe(true)
    expect(runtime.contributions.gates).toBeGreaterThan(0)
    const png = await app
      .evaluate(async ({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows()[0]
        if (!window) throw new Error('没有可截图的窗口')
        const image = await window.webContents.capturePage()
        return image.toPNG().toString('base64')
      })
      .catch((error) => {
        process.stderr.write(`[electron] screenshot skipped: ${String(error)}\n`)
        return null
      })
    if (png) {
      writeFileSync(join(root, 'test-results/electron-smoke.png'), Buffer.from(png, 'base64'))
    }
  } finally {
    await app.close()
    rmSync(userData, { recursive: true, force: true })
  }
})
