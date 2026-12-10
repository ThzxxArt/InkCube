import type { UpdateCheckResult } from '@inkcube/contract'

/** 官方手动下载页；主进程只允许打开这个固定地址。 */
export const RELEASE_PAGE_URL = 'https://github.com/ThzxxArt/InkCube/releases/latest'

/** 启动自动检查只读取设置；手动检查始终可用。 */
export function shouldAutoCheckUpdate(settings: { autoCheckUpdates?: boolean } | null): boolean {
  return settings?.autoCheckUpdates !== false
}

export interface UpdateSupportInput {
  packaged: boolean
  platform: NodeJS.Platform
  appImage?: string | undefined
  disabled?: boolean
}

export interface UpdateSupport {
  supported: boolean
  message?: string
}

/**
 * 自动更新依赖 electron-builder 生成的 latest*.yml 与平台安装格式：
 * - Windows：NSIS；
 * - macOS：签名后的 ZIP（DMG 只负责首次安装）；
 * - Linux：AppImage（deb 没有可用的原地更新协议）。
 *
 * 开发态、冒烟/自动化环境与显式关闭时都跳过，避免测试请求更新源或弹框。
 */
export function updateSupport(input: UpdateSupportInput): UpdateSupport {
  if (input.disabled) {
    return { supported: false, message: '自动更新已关闭' }
  }
  if (!input.packaged) {
    return { supported: false, message: '开发模式不检查更新；请使用打包后的安装包' }
  }
  if (input.platform === 'linux' && !input.appImage) {
    return {
      supported: false,
      message: 'Linux 仅 AppImage 支持自动更新；deb 或源码包请手动下载新版本',
    }
  }
  if (input.platform === 'darwin') {
    return {
      supported: false,
      message: 'macOS 自动更新需要签名与双架构更新元数据；当前请手动下载 DMG / ZIP',
    }
  }
  return { supported: true }
}

export function updateResult(
  status: UpdateCheckResult['status'],
  currentVersion: string,
  options: { version?: string; message?: string } = {},
): UpdateCheckResult {
  return {
    status,
    currentVersion,
    ...(options.version ? { version: options.version } : {}),
    ...(options.message ? { message: options.message } : {}),
  }
}
