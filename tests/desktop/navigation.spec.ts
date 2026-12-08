import { describe, expect, it } from 'vitest'
import { isInternalAppUrl, isSafeExternalUrl } from '../../apps/desktop/src/main/navigation.js'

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

    const dev = 'http://localhost:5173'
    expect(isInternalAppUrl(`${dev}/#/plugins`, `${dev}/`, dev)).toBe(true)
    expect(isInternalAppUrl('https://attacker.test', `${dev}/`, dev)).toBe(false)
  })
})
