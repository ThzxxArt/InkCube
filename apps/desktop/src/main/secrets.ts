import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import { EncryptedFileKeychain } from '@inkcube/kernel'

const SECURE_LINUX_BACKENDS = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'])

/**
 * Linux 的 `basic_text` 后端用 Chromium 内置密钥做可逆混淆，
 * 任何本机进程都能解密；它不满足“OS keychain 加密落盘”的承诺。
 */
export function isSecureStorageBackend(
  platform: NodeJS.Platform,
  backend: string | null | undefined,
): boolean {
  if (platform !== 'linux') return true
  return SECURE_LINUX_BACKENDS.has(backend ?? '')
}

/**
 * Electron 主进程的密钥存储：safeStorage 走 OS keychain（macOS Keychain /
 * Windows DPAPI / Linux libsecret），磁盘上只落密文。
 */
export function createSafeStorageKeychain(): EncryptedFileKeychain | null {
  if (!safeStorage.isEncryptionAvailable()) return null
  if (process.platform === 'linux') {
    try {
      if (!isSecureStorageBackend('linux', safeStorage.getSelectedStorageBackend())) return null
    } catch {
      return null
    }
  }
  try {
    return new EncryptedFileKeychain(join(app.getPath('userData'), 'secrets.json'), {
      encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
      decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64')),
    })
  } catch {
    // 密钥文件损坏或系统钥匙串不可用时不要让应用无法启动。
    return null
  }
}
