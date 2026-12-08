import { describe, expect, it } from 'vitest'
import { isSecureStorageBackend } from '../../apps/desktop/src/main/secrets.js'

describe('safeStorage backend guard', () => {
  it('Linux 只接受真正的 keychain 后端', () => {
    expect(isSecureStorageBackend('linux', 'gnome_libsecret')).toBe(true)
    expect(isSecureStorageBackend('linux', 'kwallet')).toBe(true)
    expect(isSecureStorageBackend('linux', 'kwallet5')).toBe(true)
    expect(isSecureStorageBackend('linux', 'kwallet6')).toBe(true)
    expect(isSecureStorageBackend('linux', 'basic_text')).toBe(false)
    expect(isSecureStorageBackend('linux', 'unknown')).toBe(false)
    expect(isSecureStorageBackend('linux', undefined)).toBe(false)
  })

  it('macOS / Windows 由系统 DPAPI / Keychain 保证', () => {
    expect(isSecureStorageBackend('darwin', 'basic_text')).toBe(true)
    expect(isSecureStorageBackend('win32', 'basic_text')).toBe(true)
  })
})
