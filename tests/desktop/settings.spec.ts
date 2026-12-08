import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
} from '../../apps/desktop/src/main/settings.js'

function settingsPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'inkcube-settings-')), 'settings.json')
}

describe('应用设置持久化', () => {
  it('保存时原子替换并保留上一份备份', () => {
    const path = settingsPath()
    const first = saveAppSettings(path, {
      ...DEFAULT_APP_SETTINGS,
      logLevel: 'info',
      dayBudgetCents: 1234,
    })
    expect(first.dayBudgetCents).toBe(1234)
    saveAppSettings(path, { ...first, logLevel: 'debug' })
    expect(existsSync(`${path}.bak`)).toBe(true)
    expect(JSON.parse(readFileSync(path, 'utf8')).logLevel).toBe('debug')
    expect(JSON.parse(readFileSync(`${path}.bak`, 'utf8')).logLevel).toBe('info')
  })

  it('主文件损坏时回退到备份而不是静默重置默认值', () => {
    const path = settingsPath()
    const first = saveAppSettings(path, {
      ...DEFAULT_APP_SETTINGS,
      dayBudgetCents: 4321,
      logLevel: 'info',
    })
    saveAppSettings(path, { ...first, logLevel: 'debug' })
    writeFileSync(path, '{broken', 'utf8')
    const loaded = loadAppSettings(path)
    expect(loaded.dayBudgetCents).toBe(4321)
    expect(loaded.logLevel).toBe('info')
  })

  it('非法插件市场地址回退到默认 https 地址', () => {
    const path = settingsPath()
    const saved = saveAppSettings(path, {
      ...DEFAULT_APP_SETTINGS,
      pluginRegistryUrl: 'file:///tmp/evil.json',
    })
    expect(saved.pluginRegistryUrl).toBe(DEFAULT_APP_SETTINGS.pluginRegistryUrl)
    expect(loadAppSettings(path).pluginRegistryUrl).toBe(DEFAULT_APP_SETTINGS.pluginRegistryUrl)
  })

  it('主文件损坏后保存不会覆盖健康备份', () => {
    const path = settingsPath()
    const first = saveAppSettings(path, {
      ...DEFAULT_APP_SETTINGS,
      dayBudgetCents: 1111,
      logLevel: 'info',
    })
    saveAppSettings(path, { ...first, dayBudgetCents: 2222 })
    writeFileSync(path, '{broken', 'utf8')
    saveAppSettings(path, { ...first, dayBudgetCents: 3333 })
    expect(JSON.parse(readFileSync(path, 'utf8')).dayBudgetCents).toBe(3333)
    expect(JSON.parse(readFileSync(`${path}.bak`, 'utf8')).dayBudgetCents).toBe(1111)

    writeFileSync(path, '{broken again', 'utf8')
    const loaded = loadAppSettings(path)
    expect(loaded.dayBudgetCents).toBe(1111)
    expect(loaded.logLevel).toBe('info')
  })

  it('主文件与备份都损坏时使用默认值', () => {
    const path = settingsPath()
    writeFileSync(path, '{broken', 'utf8')
    writeFileSync(`${path}.bak`, 'also broken', 'utf8')
    expect(loadAppSettings(path)).toEqual(DEFAULT_APP_SETTINGS)
  })
})
