import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { EncryptedFileKeychain, MemoryKeychain, SecretService } from '@inkcube/kernel'
import { tempProject } from './helpers.js'

describe('secret service (SET-02)', () => {
  it('存储、句柄、脱敏与删除', () => {
    const service = new SecretService(new MemoryKeychain())
    service.set('keychain://inkcube/deepseek', 'sk-1234567890abcd')
    expect(service.getHandle('keychain://inkcube/deepseek')).toEqual({
      ref: 'keychain://inkcube/deepseek',
      redacted: true,
    })
    expect(service.getValue('keychain://inkcube/deepseek')).toBe('sk-1234567890abcd')
    expect(service.has('keychain://inkcube/deepseek')).toBe(true)
    expect(service.has('keychain://missing')).toBe(false)
    expect(service.redacted('keychain://inkcube/deepseek')).toBe('****abcd')
    service.delete('keychain://inkcube/deepseek')
    expect(() => service.getHandle('keychain://inkcube/deepseek')).toThrow(InkError)
  })

  it('拒绝非法 ref / 空值', () => {
    const service = new SecretService(new MemoryKeychain())
    expect(() => service.set('plain', 'x')).toThrow(InkError)
    expect(() => service.set('keychain://x', '   ')).toThrow(InkError)
  })

  it('MemoryKeychain list/delete', () => {
    const keychain = new MemoryKeychain()
    keychain.set('a', '1')
    keychain.set('b', '2')
    expect(keychain.get('a')).toBe('1')
    expect(keychain.list()).toEqual(['a', 'b'])
    keychain.delete('a')
    expect(keychain.get('a')).toBeUndefined()
  })

  it('EncryptedFileKeychain 加密落盘、重载与删除', () => {
    const path = `${tempProject()}/secrets.json`
    const cipher = {
      encrypt: (value: string) => Buffer.from(value).toString('base64'),
      decrypt: (value: string) => Buffer.from(value, 'base64').toString('utf8'),
    }
    const keychain = new EncryptedFileKeychain(path, cipher)
    keychain.set('keychain://a', 'secret-a')
    expect(keychain.get('keychain://a')).toBe('secret-a')
    const reloaded = new EncryptedFileKeychain(path, cipher)
    expect(reloaded.get('keychain://a')).toBe('secret-a')
    reloaded.delete('keychain://a')
    expect(reloaded.get('keychain://a')).toBeUndefined()
  })
})
