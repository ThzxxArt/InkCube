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
