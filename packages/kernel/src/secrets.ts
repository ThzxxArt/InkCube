import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { InkError } from '@inkcube/contract'
import type { SecretHandle, SecretStore } from './permissions.js'

export interface KeychainAdapter {
  get(ref: string): string | undefined
  set(ref: string, value: string): void
  delete(ref: string): void
  list(): string[]
}

export class MemoryKeychain implements KeychainAdapter {
  private readonly values = new Map<string, string>()

  get(ref: string): string | undefined {
    return this.values.get(ref)
  }

  set(ref: string, value: string): void {
    this.values.set(ref, value)
  }

  delete(ref: string): void {
    this.values.delete(ref)
  }

  list(): string[] {
    return [...this.values.keys()]
  }
}

export interface KeychainCipher {
  encrypt(value: string): string
  decrypt(value: string): string
}

/**
 * 加密文件 keychain。加密函数由宿主注入：
 * Electron 主进程使用 safeStorage（OS keychain），测试使用可逆测试 cipher。
 */
export class EncryptedFileKeychain implements KeychainAdapter {
  private readonly values = new Map<string, string>()

  constructor(
    private readonly path: string,
    private readonly cipher: KeychainCipher,
  ) {
    const backupPath = `${path}.bak`
    if (!existsSync(path) && !existsSync(backupPath)) return
    let lastError: unknown
    for (const candidate of [path, backupPath]) {
      if (!existsSync(candidate)) continue
      try {
        const raw = JSON.parse(readFileSync(candidate, 'utf8')) as Record<string, string>
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new Error('密钥文件结构非法')
        }
        const decrypted = new Map<string, string>()
        for (const [ref, encrypted] of Object.entries(raw)) {
          if (typeof encrypted !== 'string') throw new Error('密钥文件条目非法')
          decrypted.set(ref, cipher.decrypt(encrypted))
        }
        this.values.clear()
        for (const [ref, value] of decrypted) this.values.set(ref, value)
        return
      } catch (error) {
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('密钥文件无法读取')
  }

  get(ref: string): string | undefined {
    return this.values.get(ref)
  }

  set(ref: string, value: string): void {
    const hadValue = this.values.has(ref)
    const previous = this.values.get(ref)
    this.values.set(ref, value)
    try {
      this.persist()
    } catch (error) {
      if (hadValue && previous !== undefined) this.values.set(ref, previous)
      else this.values.delete(ref)
      throw error
    }
  }

  delete(ref: string): void {
    const hadValue = this.values.has(ref)
    const previous = this.values.get(ref)
    this.values.delete(ref)
    try {
      this.persist()
    } catch (error) {
      if (hadValue && previous !== undefined) this.values.set(ref, previous)
      throw error
    }
  }

  list(): string[] {
    return [...this.values.keys()]
  }

  private persist(): void {
    mkdirSync(dirname(this.path), { recursive: true })
    const payload = Object.fromEntries(
      [...this.values.entries()].map(([ref, value]) => [ref, this.cipher.encrypt(value)]),
    )
    const temporary = `${this.path}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(temporary, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 })
    try {
      if (existsSync(this.path)) {
        try {
          // 只有当前主文件可解析且能正常解密时才滚动到 .bak，避免用损坏文件覆盖健康备份。
          const previous = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
          if (!previous || typeof previous !== 'object' || Array.isArray(previous)) {
            throw new Error('密钥文件结构非法')
          }
          for (const encrypted of Object.values(previous as Record<string, unknown>)) {
            if (typeof encrypted !== 'string') throw new Error('密钥文件条目非法')
            this.cipher.decrypt(encrypted)
          }
          copyFileSync(this.path, `${this.path}.bak`)
        } catch {
          // 保留上一份健康备份。
        }
      }
      try {
        renameSync(temporary, this.path)
      } catch {
        copyFileSync(temporary, this.path)
        rmSync(temporary, { force: true })
      }
    } catch (error) {
      rmSync(temporary, { force: true })
      throw error
    }
  }
}

/**
 * 密钥引用服务。插件只能拿到 handle（ref + redacted），
 * 明文只允许主进程的 provider 适配器通过 resolve() 读取。
 */
export class SecretService implements SecretStore {
  constructor(private readonly adapter: KeychainAdapter) {}

  getHandle(ref: string): SecretHandle {
    if (!this.adapter.get(ref)) {
      throw new InkError('INK_PERMISSION_DENIED', `密钥不存在：${ref}`)
    }
    return { ref, redacted: true }
  }

  getValue(ref: string): string {
    const value = this.adapter.get(ref)
    if (!value) throw new InkError('INK_PERMISSION_DENIED', `密钥不存在：${ref}`)
    return value
  }

  has(ref: string): boolean {
    return Boolean(this.adapter.get(ref))
  }

  set(ref: string, value: string): void {
    if (!ref.startsWith('keychain://')) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', `密钥引用必须以 keychain:// 开头：${ref}`)
    }
    if (value.trim().length === 0) {
      throw new InkError('INK_PROJECT_INVALID_FIELD', '密钥值不能为空')
    }
    this.adapter.set(ref, value)
  }

  delete(ref: string): void {
    this.adapter.delete(ref)
  }

  redacted(ref: string): string {
    const value = this.getValue(ref)
    return `****${value.slice(-4)}`
  }
}
