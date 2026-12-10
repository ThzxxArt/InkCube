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

  it('非法插件市场源回退到默认 GitHub topic', () => {
    const path = settingsPath()
    const saved = saveAppSettings(path, {
      ...DEFAULT_APP_SETTINGS,
      pluginRegistryUrl: 'file:///tmp/evil.json',
    })
    expect(saved.pluginRegistryUrl).toBe(DEFAULT_APP_SETTINGS.pluginRegistryUrl)
    expect(loadAppSettings(path).pluginRegistryUrl).toBe(DEFAULT_APP_SETTINGS.pluginRegistryUrl)
  })

  it('插件市场源支持 GitHub topic、topic 页面、off 与自定义索引', () => {
    const path = settingsPath()
    expect(
      saveAppSettings(path, {
        ...DEFAULT_APP_SETTINGS,
        pluginRegistryUrl: 'https://github.com/topics/inkcube-plugin',
      }).pluginRegistryUrl,
    ).toBe('github-topic:inkcube-plugin')
    expect(
      saveAppSettings(path, {
        ...DEFAULT_APP_SETTINGS,
        pluginRegistryUrl: 'OFF',
      }).pluginRegistryUrl,
    ).toBe('off')
    expect(
      saveAppSettings(path, {
        ...DEFAULT_APP_SETTINGS,
        pluginRegistryUrl: 'https://example.test/index.json',
      }).pluginRegistryUrl,
    ).toBe('https://example.test/index.json')
    expect(
      saveAppSettings(path, {
        ...DEFAULT_APP_SETTINGS,
        pluginRegistryUrl: 'github-topic:INKCUBE-PLUGIN',
      }).pluginRegistryUrl,
    ).toBe('github-topic:inkcube-plugin')
    for (const invalid of ['', '   ', 'github-topic:bad_topic', 'https://github.com/topics/']) {
      expect(
        saveAppSettings(path, {
          ...DEFAULT_APP_SETTINGS,
          pluginRegistryUrl: invalid,
        }).pluginRegistryUrl,
      ).toBe(DEFAULT_APP_SETTINGS.pluginRegistryUrl)
    }
  })

  it('旧的占位市场域名自动迁移到 GitHub topic', () => {
    const path = settingsPath()
    for (const legacy of [
      'https://plugins.inkcube.app/index/v1.json',
      'https://plugins.inkcube.app/index/v1.json/',
      'http://plugins.inkcube.app/index/v1.json',
    ]) {
      const saved = saveAppSettings(path, {
        ...DEFAULT_APP_SETTINGS,
        pluginRegistryUrl: legacy,
      })
      expect(saved.pluginRegistryUrl).toBe('github-topic:inkcube-plugin')
    }
  })

  it('自动检查更新可关闭且手动检查配置保留', () => {
    const path = settingsPath()
    const saved = saveAppSettings(path, {
      ...DEFAULT_APP_SETTINGS,
      autoCheckUpdates: false,
    })
    expect(saved.autoCheckUpdates).toBe(false)
    expect(loadAppSettings(path).autoCheckUpdates).toBe(false)
    expect(
      saveAppSettings(path, { ...DEFAULT_APP_SETTINGS, autoCheckUpdates: true }).autoCheckUpdates,
    ).toBe(true)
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
