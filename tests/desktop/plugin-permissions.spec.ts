import { describe, expect, it } from 'vitest'
import {
  formatPermissionList,
  isTrustedToolOwner,
  newPluginPermissionKeys,
  pluginPermissionKeys,
  pluginPermissionRisk,
} from '../../apps/desktop/src/main/plugin-permissions.js'

describe('plugin permission approval', () => {
  it('归一化权限 key 并按风险分类', () => {
    const keys = pluginPermissionKeys({
      fs: { read: ['$project/**'], write: ['$plugin/**'] },
      db: { read: ['chapters'], write: ['plugin_state'] },
      net: ['api.example.test'],
      secrets: ['keychain://demo'],
      llm: { budget: { maxCallsPerChapter: 10 } },
      ui: { slots: ['drawer.cards'] },
    })
    expect(keys).toEqual([
      'db.read:chapters',
      'db.write:plugin_state',
      'fs.read:$project/**',
      'fs.write:$plugin/**',
      'llm:maxCalls:10',
      'net:api.example.test',
      'secrets:keychain://demo',
      'ui:drawer.cards',
    ])
    expect(pluginPermissionRisk('fs.read:$project/**')).toBe('读取')
    expect(pluginPermissionRisk('fs.write:$plugin/**')).toBe('写入')
    expect(pluginPermissionRisk('net:api.example.test')).toBe('网络')
    expect(pluginPermissionRisk('llm')).toBe('模型')
    expect(pluginPermissionRisk('ui:drawer.cards')).toBe('界面')
    expect(pluginPermissionRisk('secrets:keychain://demo')).toBe('密钥')
  })

  it('只对新增权限弹一次确认，已有权限不重复询问', () => {
    expect(
      newPluginPermissionKeys(
        ['net:api.example.test', 'fs.read:$project/**'],
        ['fs.read:$project/**', 'net:api.example.test', 'fs.write:$plugin/**'],
      ),
    ).toEqual(['fs.write:$plugin/**'])
    expect(newPluginPermissionKeys(undefined, ['llm'])).toEqual(['llm'])
    expect(newPluginPermissionKeys(['llm'], ['llm'])).toEqual([])
    expect(newPluginPermissionKeys(['llm:maxCalls:10'], ['llm:maxCalls:100'])).toEqual([
      'llm:maxCalls:100',
    ])
  })

  it('权限清单带风险标签，便于一次确认', () => {
    expect(formatPermissionList(['fs.write:$plugin/**', 'net:api.example.test'])).toBe(
      '· [写入] fs.write:$plugin/**\n· [网络] net:api.example.test',
    )
  })

  it('工具桥只信任内置插件或安装流程验证过的官方仓库升级版', () => {
    expect(isTrustedToolOwner({ source: 'builtin' })).toBe(true)
    expect(
      isTrustedToolOwner({
        source: 'installed',
        repository: 'https://github.com/ThzxxArt/InkCube',
        verifiedOfficial: true,
      }),
    ).toBe(true)
    expect(
      isTrustedToolOwner({
        source: 'installed',
        repository: 'https://www.github.com/thzxxart/inkcube.git/',
        verifiedOfficial: true,
      }),
    ).toBe(true)
    // 仅清单自报官方 repository 不能获得渲染进程工具桥信任。
    expect(
      isTrustedToolOwner({
        source: 'installed',
        repository: 'https://github.com/ThzxxArt/InkCube',
      }),
    ).toBe(false)
    expect(
      isTrustedToolOwner({
        source: 'installed',
        repository: 'https://github.com/evil/InkCube',
        verifiedOfficial: true,
      }),
    ).toBe(false)
    expect(isTrustedToolOwner({ source: 'installed' })).toBe(false)
    expect(isTrustedToolOwner(undefined)).toBe(false)
  })
})
