import { describe, expect, it } from 'vitest'
import {
  isInternalAppUrl,
  isRendererFallbackUrl,
  isSafeExternalUrl,
} from '../../apps/desktop/src/main/navigation.js'

describe('navigation guards', () => {
  it('外部链接只允许 http(s)/mailto', () => {
    expect(isSafeExternalUrl('https://example.test')).toBe(true)
    expect(isSafeExternalUrl('http://localhost:5173')).toBe(true)
    expect(isSafeExternalUrl('mailto:dev@example.test')).toBe(true)
    expect(isSafeExternalUrl('file:///etc/passwd')).toBe(false)
    expect(isSafeExternalUrl('smb://attacker/share')).toBe(false)
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeExternalUrl('not a url')).toBe(false)
  })

  it('只允许应用自身页面与开发服务器同源导航', () => {
    const appUrl = 'file:///opt/inkcube/renderer/index.html'
    expect(isInternalAppUrl(`${appUrl}#/plugins`, appUrl)).toBe(true)
    expect(isInternalAppUrl('file:///etc/passwd', appUrl)).toBe(false)
    expect(isInternalAppUrl('https://attacker.test', appUrl)).toBe(false)
    // 所有 file: URL 的 origin 都是 null；不同 host 的同名路径不能被当成应用自身。
    expect(isInternalAppUrl('file://evil/opt/inkcube/renderer/index.html', appUrl)).toBe(false)

    const dev = 'http://localhost:5173'
    expect(isInternalAppUrl(`${dev}/#/plugins`, `${dev}/`, dev)).toBe(true)
    expect(isInternalAppUrl('https://attacker.test', `${dev}/`, dev)).toBe(false)
  })

  it('渲染失败兜底页只精确匹配本地文件地址，不能被同名路径绕过', () => {
    const fallback = 'file:///home/user/.config/inkcube/renderer-failure.html'
    expect(isRendererFallbackUrl(fallback, fallback)).toBe(true)
    expect(isRendererFallbackUrl(`${fallback}?reason=load`, fallback)).toBe(true)
    expect(isRendererFallbackUrl('https://attacker.test/renderer-failure.html', fallback)).toBe(
      false,
    )
    expect(
      isRendererFallbackUrl(
        'https://attacker.test/?next=file:///home/user/.config/inkcube/renderer-failure.html',
        fallback,
      ),
    ).toBe(false)
    expect(isRendererFallbackUrl('file:///tmp/other/renderer-failure.html', fallback)).toBe(false)
    expect(
      isRendererFallbackUrl(
        'file://evil/home/user/.config/inkcube/renderer-failure.html',
        fallback,
      ),
    ).toBe(false)
    expect(isRendererFallbackUrl('not a url', fallback)).toBe(false)
  })
})
