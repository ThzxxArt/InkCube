import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import { EncryptedFileKeychain } from '@inkcube/kernel'

/**
 * Electron 主进程的密钥存储：safeStorage 走 OS keychain（macOS Keychain /
 * Windows DPAPI / Linux libsecret），磁盘上只落密文。
 */
export function createSafeStorageKeychain(): EncryptedFileKeychain | null {
  if (!safeStorage.isEncryptionAvailable()) return null
  return new EncryptedFileKeychain(join(app.getPath('userData'), 'secrets.json'), {
    encrypt: (value) => safeStorage.encryptString(value).toString('base64'),
    decrypt: (value) => safeStorage.decryptString(Buffer.from(value, 'base64')),
  })
}
