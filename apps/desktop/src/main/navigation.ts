/** 外部链接只允许浏览器/邮件处理器，避免 file:/smb:/自定义协议交给系统执行。 */
export function isSafeExternalUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:'
  } catch {
    return false
  }
}

/**
 * 顶级导航只允许应用自身页面（生产 file:// index.html）或开发服务器同源。
 * 其余地址一律拦截，防止远程页面带着 preload 的 window.ink 接管窗口。
 */
export function isInternalAppUrl(value: string, appUrl: string, devServerUrl?: string): boolean {
  try {
    const target = new URL(value)
    const app = new URL(appUrl)
    if (target.origin === app.origin && target.pathname === app.pathname) return true
    if (!devServerUrl) return false
    return target.origin === new URL(devServerUrl).origin
  } catch {
    return false
  }
}
