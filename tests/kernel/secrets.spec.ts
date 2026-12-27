import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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

  it('getValue 缺失与文件 keychain 列表/空目录', () => {
    const service = new SecretService(new MemoryKeychain())
    expect(() => service.getValue('keychain://missing')).toThrow(InkError)

    const cipher = {
      encrypt: (value: string) => Buffer.from(value).toString('base64'),
      decrypt: (value: string) => Buffer.from(value, 'base64').toString('utf8'),
    }
    const empty = new EncryptedFileKeychain(`${tempProject()}/fresh/secrets.json`, cipher)
    expect(empty.list()).toEqual([])
    empty.set('keychain://a', 'secret-a')
    empty.set('keychain://b', 'secret-b')
    expect(empty.list()).toEqual(['keychain://a', 'keychain://b'])
  })

  it('主文件损坏时回退 .bak，且保留健康备份不被坏文件覆盖', () => {
    const path = join(tempProject(), 'secrets.json')
    const cipher = {
      encrypt: (value: string) => Buffer.from(value).toString('base64'),
      decrypt: (value: string) => Buffer.from(value, 'base64').toString('utf8'),
    }
    const keychain = new EncryptedFileKeychain(path, cipher)
    keychain.set('keychain://a', 'secret-a')
    keychain.set('keychain://b', 'secret-b')
    expect(JSON.parse(readFileSync(`${path}.bak`, 'utf8'))).toHaveProperty('keychain://a')

    // 主文件损坏后从健康 .bak 恢复。
    writeFileSync(path, '{corrupt', 'utf8')
    const recovered = new EncryptedFileKeychain(path, cipher)
    expect(recovered.get('keychain://a')).toBe('secret-a')
    expect(recovered.get('keychain://b')).toBeUndefined()

    // 再次持久化前主文件仍损坏，不能拿坏主文件覆盖健康 .bak。
    recovered.set('keychain://c', 'secret-c')
    const backup = JSON.parse(readFileSync(`${path}.bak`, 'utf8')) as Record<string, string>
    expect(backup['keychain://a']).toBeDefined()
    expect(backup['keychain://c']).toBeUndefined()
    expect(recovered.get('keychain://c')).toBe('secret-c')

    // 只有 .bak 存在时也能加载。
    const onlyBackupPath = join(tempProject(), 'only-bak.json')
    writeFileSync(
      `${onlyBackupPath}.bak`,
      JSON.stringify({ 'keychain://x': cipher.encrypt('secret-x') }),
      'utf8',
    )
    expect(new EncryptedFileKeychain(onlyBackupPath, cipher).get('keychain://x')).toBe('secret-x')
  })

  it('非法密钥文件结构与非 Error 解密失败都明确报错', () => {
    const path = join(tempProject(), 'secrets.json')
    const cipher = {
      encrypt: (value: string) => value,
      decrypt: (value: string) => value,
    }
    writeFileSync(path, '[]', 'utf8')
    expect(() => new EncryptedFileKeychain(path, cipher)).toThrow('密钥文件结构非法')
    writeFileSync(path, JSON.stringify({ 'keychain://a': 1 }), 'utf8')
    expect(() => new EncryptedFileKeychain(path, cipher)).toThrow('密钥文件条目非法')

    const throwingCipher = {
      encrypt: (value: string) => value,
      decrypt: (): string => {
        throw 'raw cipher failure'
      },
    }
    writeFileSync(path, JSON.stringify({ 'keychain://a': 'x' }), 'utf8')
    expect(() => new EncryptedFileKeychain(path, throwingCipher)).toThrow('密钥文件无法读取')
  })

  it('持久化失败时 set/delete 回滚内存，不留下与磁盘不一致状态', () => {
    const base = tempProject()
    const blockingFile = join(base, 'blocker')
    writeFileSync(blockingFile, 'x', 'utf8')
    const keychain = new EncryptedFileKeychain(join(blockingFile, 'secrets.json'), {
      encrypt: (value: string) => `enc:${value}`,
      decrypt: (value: string) => value.slice(4),
    })
    expect(() => keychain.set('keychain://a', 'secret')).toThrow()
    expect(keychain.get('keychain://a')).toBeUndefined()
    expect(keychain.list()).toEqual([])

    // 已存在旧值时写入失败要恢复旧值；删除失败也要恢复原值。
    const path = join(tempProject(), 'secrets.json')
    const cipher = {
      encrypt: (value: string) => `enc:${value}`,
      decrypt: (value: string) => value.slice(4),
    }
    const existing = new EncryptedFileKeychain(path, cipher)
    existing.set('keychain://a', 'old')
    // 用目录占住目标文件路径，使后续 persist 写入失败。
    rmSync(path, { force: true })
    mkdirSync(path)
    expect(() => existing.set('keychain://a', 'new')).toThrow()
    expect(existing.get('keychain://a')).toBe('old')
    expect(() => existing.delete('keychain://a')).toThrow()
    expect(existing.get('keychain://a')).toBe('old')

    // 合法 JSON 但结构/条目非法的旧主文件在 persist 备份校验时被跳过。
    const weirdPath = join(tempProject(), 'weird.json')
    const weird = new EncryptedFileKeychain(weirdPath, cipher)
    weird.set('keychain://a', 'a')
    writeFileSync(weirdPath, '[]', 'utf8')
    weird.set('keychain://b', 'b')
    writeFileSync(weirdPath, JSON.stringify({ 'keychain://a': 1 }), 'utf8')
    weird.set('keychain://c', 'c')
    expect(weird.get('keychain://c')).toBe('c')
  })

  it('合法 JSON 但无法解密的主文件不会覆盖健康 .bak', () => {
    const path = join(tempProject(), 'secrets.json')
    const cipher = {
      encrypt: (value: string) => `enc:${value}`,
      decrypt: (value: string) => {
        if (!value.startsWith('enc:')) throw new Error('密文无法解密')
        return value.slice(4)
      },
    }
    const keychain = new EncryptedFileKeychain(path, cipher)
    keychain.set('keychain://a', 'secret-a')
    keychain.set('keychain://b', 'secret-b')
    // 主文件是合法 JSON，但密文无法被当前钥匙解密；构造时应回退到健康 .bak。
    writeFileSync(path, JSON.stringify({ 'keychain://a': 'broken-ciphertext' }), 'utf8')
    const recovered = new EncryptedFileKeychain(path, cipher)
    expect(recovered.get('keychain://a')).toBe('secret-a')
    expect(recovered.get('keychain://b')).toBeUndefined()

    recovered.set('keychain://c', 'secret-c')
    const backup = JSON.parse(readFileSync(`${path}.bak`, 'utf8')) as Record<string, string>
    expect(backup['keychain://a']).toBe(cipher.encrypt('secret-a'))
    expect(backup['keychain://c']).toBeUndefined()
    expect(JSON.stringify(backup)).not.toContain('broken-ciphertext')
  })
})
