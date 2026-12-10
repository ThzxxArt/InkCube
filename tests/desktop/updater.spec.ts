import { describe, expect, it } from 'vitest'
import {
  RELEASE_PAGE_URL,
  shouldAutoCheckUpdate,
  updateResult,
  updateSupport,
} from '../../apps/desktop/src/main/updater.js'

describe('update support matrix', () => {
  it('发布页是固定官方 GitHub Release 地址', () => {
    const url = new URL(RELEASE_PAGE_URL)
    expect(url.protocol).toBe('https:')
    expect(url.hostname).toBe('github.com')
    expect(url.pathname).toBe('/ThzxxArt/InkCube/releases/latest')
  })

  it('自动检查默认开启，只有显式 false 才关闭', () => {
    expect(shouldAutoCheckUpdate(null)).toBe(true)
    expect(shouldAutoCheckUpdate({})).toBe(true)
    expect(shouldAutoCheckUpdate({ autoCheckUpdates: true })).toBe(true)
    expect(shouldAutoCheckUpdate({ autoCheckUpdates: false })).toBe(false)
  })
  it('开发态与显式关闭不检查更新', () => {
    expect(updateSupport({ packaged: false, platform: 'win32' }).supported).toBe(false)
    expect(updateSupport({ packaged: true, platform: 'win32', disabled: true }).message).toContain(
      '关闭',
    )
  })

  it('Windows / Linux AppImage 支持自动更新', () => {
    expect(updateSupport({ packaged: true, platform: 'win32' }).supported).toBe(true)
    expect(
      updateSupport({ packaged: true, platform: 'linux', appImage: '/tmp/InkCube.AppImage' })
        .supported,
    ).toBe(true)
  })

  it('Linux deb、macOS 与未打包环境给出可读原因', () => {
    expect(updateSupport({ packaged: true, platform: 'linux' }).message).toContain('AppImage')
    expect(updateSupport({ packaged: true, platform: 'darwin' }).message).toContain('macOS')
    expect(updateSupport({ packaged: false, platform: 'linux' }).message).toContain('开发模式')
  })

  it('更新结果只携带存在的可选字段', () => {
    expect(updateResult('not-available', '0.1.29')).toEqual({
      status: 'not-available',
      currentVersion: '0.1.29',
    })
    expect(updateResult('available', '0.1.29', { version: '0.1.30' })).toEqual({
      status: 'available',
      currentVersion: '0.1.29',
      version: '0.1.30',
    })
  })
})
