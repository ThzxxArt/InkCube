import { describe, expect, it } from 'vitest'
import {
  RELEASE_API_URL,
  RELEASE_PAGE_URL,
  isAllowedUpdateFeedUrl,
  parseReleasePayload,
  releaseFromUpdateInfo,
  resolveUpdateFeedUrl,
  shouldAutoCheckUpdate,
  updateAssetKind,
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
    const release = {
      version: '0.1.30',
      tag: 'v0.1.30',
      name: 'InkCube v0.1.30',
      url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.30',
      notes: '# 说明',
      assets: [],
    }
    expect(
      updateResult('available', '0.1.29', {
        version: '0.1.30',
        release,
        canAutoUpdate: true,
        supportMessage: '支持自动更新',
        checkedAt: '2026-12-16T00:00:00.000Z',
        source: 'manual',
      }),
    ).toMatchObject({
      release,
      canAutoUpdate: true,
      supportMessage: '支持自动更新',
      checkedAt: '2026-12-16T00:00:00.000Z',
      source: 'manual',
    })
  })
})

describe('update release metadata', () => {
  it('解析 GitHub Release Markdown、日期、官方链接与资产类型', () => {
    const parsed = parseReleasePayload({
      tag_name: 'v0.1.66',
      name: 'InkCube v0.1.66',
      body: '# InkCube v0.1.66\n\n> 更新中心\n\n| 项 | 值 |\n| --- | --- |\n| 版本 | v0.1.66 |',
      html_url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.66',
      published_at: '2026-12-16T12:00:00Z',
      prerelease: false,
      draft: false,
      assets: [
        { name: 'inkcube-0.1.66-x64.exe', size: 123456 },
        { name: 'inkcube-0.1.66-arm64.dmg', size: 222222 },
        { name: 'inkcube-0.1.66-x86_64.AppImage', size: 333333 },
        { name: 'latest.yml', size: 1000 },
        { name: 'checksums.txt', size: 500 },
        { name: '', size: 10 },
        null,
      ],
    })
    expect(parsed).toEqual({
      version: '0.1.66',
      tag: 'v0.1.66',
      name: 'InkCube v0.1.66',
      publishedAt: '2026-12-16T12:00:00.000Z',
      url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.66',
      notes: expect.stringContaining('更新中心'),
      prerelease: false,
      assets: [
        { name: 'inkcube-0.1.66-x64.exe', sizeBytes: 123456, kind: 'windows' },
        { name: 'inkcube-0.1.66-arm64.dmg', sizeBytes: 222222, kind: 'macos' },
        { name: 'inkcube-0.1.66-x86_64.AppImage', sizeBytes: 333333, kind: 'linux' },
        { name: 'latest.yml', sizeBytes: 1000, kind: 'metadata' },
        { name: 'checksums.txt', sizeBytes: 500, kind: 'other' },
      ],
    })
  })

  it('拒绝 draft/缺版本/非法 tag，并强制官方发布页链接', () => {
    expect(parseReleasePayload(null)).toBeNull()
    expect(parseReleasePayload({ draft: true, tag_name: 'v0.1.0' })).toBeNull()
    expect(parseReleasePayload({ tag_name: '' })).toBeNull()
    expect(parseReleasePayload({ tag_name: 'bad tag' })).toBeNull()
    const hijacked = parseReleasePayload({
      tag_name: 'v0.2.0',
      body: '',
      html_url: 'https://evil.example/releases/v0.2.0',
    })
    expect(hijacked?.url).toBe('https://github.com/ThzxxArt/InkCube/releases/tag/v0.2.0')
    expect(hijacked?.name).toBe('InkCube v0.2.0')
    expect(hijacked?.publishedAt).toBeUndefined()
    expect(hijacked?.notes).toBe('')
    expect(hijacked?.assets).toEqual([])
  })

  it('从 electron-updater UpdateInfo 兜底生成 Release 展示信息', () => {
    const info = releaseFromUpdateInfo({
      version: '0.1.67',
      releaseName: 'InkCube v0.1.67',
      releaseDate: '2026-12-17T08:00:00.000Z',
      releaseNotes: [
        { version: '0.1.67', note: '### 修复\n\n- 下载进度' },
        { version: '0.1.66', note: '- 更新中心' },
      ],
      files: [
        {
          url: 'https://github.com/ThzxxArt/InkCube/releases/download/v0.1.67/inkcube-0.1.67-x64.exe',
          size: 100,
        },
        { url: '', name: 'latest.yml', size: 10 },
        { url: '', size: 5 },
      ],
    })
    expect(info).toMatchObject({
      version: '0.1.67',
      tag: 'v0.1.67',
      name: 'InkCube v0.1.67',
      publishedAt: '2026-12-17T08:00:00.000Z',
      url: 'https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.67',
    })
    expect(info?.notes).toContain('### 0.1.67')
    expect(info?.notes).toContain('- 更新中心')
    expect(info?.assets).toEqual([
      { name: 'inkcube-0.1.67-x64.exe', sizeBytes: 100, kind: 'windows' },
      { name: 'latest.yml', sizeBytes: 10, kind: 'metadata' },
    ])
    expect(releaseFromUpdateInfo({ version: '0.2.0', releaseNotes: '纯文本说明' })?.notes).toBe(
      '纯文本说明',
    )
    expect(releaseFromUpdateInfo({ releaseNotes: 'missing version' })).toBeNull()
    expect(releaseFromUpdateInfo(null)).toBeNull()
  })

  it('保留 electron-updater HTML releaseNotes，并兼容 body_html 兜底', () => {
    const atomHtml = '<h1>InkCube v0.1.68</h1><p>修复 <code>Release Notes</code> 渲染</p>'
    expect(releaseFromUpdateInfo({ version: '0.1.68', releaseNotes: atomHtml })?.notes).toBe(
      atomHtml,
    )
    const fromArray = releaseFromUpdateInfo({
      version: '0.1.68',
      releaseNotes: [
        { version: '0.1.68', note: '<h2>修复</h2><p>支持 HTML</p>' },
        { version: '0.1.67', note: '### 流程守卫\n\n- <code>timeline.add</code>' },
      ],
    })
    expect(fromArray?.notes).toContain('<h3>0.1.68</h3>\n<h2>修复</h2>')
    expect(fromArray?.notes).toContain('### 0.1.67')
    const fromHtmlField = parseReleasePayload({
      tag_name: 'v0.1.68',
      name: 'InkCube v0.1.68',
      body_html: '<h1>InkCube v0.1.68</h1><p>HTML 正文</p>',
    })
    expect(fromHtmlField?.notes).toContain('<h1>InkCube v0.1.68</h1>')
    const prefersMarkdown = parseReleasePayload({
      tag_name: 'v0.1.68',
      body: '# Markdown 正文',
      body_html: '<h1>HTML 正文</h1>',
    })
    expect(prefersMarkdown?.notes).toBe('# Markdown 正文')
  })

  it('release feed 只允许 HTTPS 或本机 HTTP，且不带凭据', () => {
    expect(isAllowedUpdateFeedUrl(RELEASE_API_URL)).toBe(true)
    expect(isAllowedUpdateFeedUrl('https://mirror.example/release.json')).toBe(true)
    expect(isAllowedUpdateFeedUrl('http://127.0.0.1:4567/release')).toBe(true)
    expect(isAllowedUpdateFeedUrl('http://localhost:3000/release')).toBe(true)
    expect(isAllowedUpdateFeedUrl('http://example.com/release')).toBe(false)
    expect(isAllowedUpdateFeedUrl('https://user:pass@example.com/release')).toBe(false)
    expect(isAllowedUpdateFeedUrl('ftp://example.com/release')).toBe(false)
    expect(isAllowedUpdateFeedUrl('not a url')).toBe(false)
    expect(resolveUpdateFeedUrl({})).toBe(RELEASE_API_URL)
    expect(resolveUpdateFeedUrl({ INKCUBE_UPDATE_FEED_URL: 'http://evil.example/x' })).toBe(
      RELEASE_API_URL,
    )
    expect(resolveUpdateFeedUrl({ INKCUBE_UPDATE_FEED_URL: 'http://127.0.0.1:9999/release' })).toBe(
      'http://127.0.0.1:9999/release',
    )
  })

  it('发布资产类型按扩展名归类', () => {
    expect(updateAssetKind('inkcube.exe')).toBe('windows')
    expect(updateAssetKind('InkCube.DMG')).toBe('macos')
    expect(updateAssetKind('inkcube.deb')).toBe('linux')
    expect(updateAssetKind('latest-linux.yml')).toBe('metadata')
    expect(updateAssetKind('blockmap')).toBe('other')
  })
})
