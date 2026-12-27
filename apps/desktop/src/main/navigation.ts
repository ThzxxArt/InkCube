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
    if (app.protocol === 'file:') {
      // 所有 file: URL 的 origin 都是 "null"；必须比较协议、host 与规范化路径，
      // 否则 file://evil/<相同 pathname> 会被当成应用自身页面放行。
      return (
        target.protocol === 'file:' &&
        target.host === '' &&
        app.host === '' &&
        target.pathname === app.pathname
      )
    }
    if (target.origin === app.origin && target.pathname === app.pathname) return true
    if (!devServerUrl) return false
    return target.origin === new URL(devServerUrl).origin
  } catch {
    return false
  }
}

/**
 * 渲染失败兜底页只能精确匹配本地写入的那一份 file:// 地址。
 * 不能用 `includes('renderer-failure.html')`，否则远端 URL 带上同名路径就能绕过顶级导航拦截。
 */
export function isRendererFallbackUrl(value: string, fallbackFileUrl: string): boolean {
  try {
    const target = new URL(value)
    const fallback = new URL(fallbackFileUrl)
    return (
      target.protocol === 'file:' &&
      fallback.protocol === 'file:' &&
      target.host === '' &&
      fallback.host === '' &&
      target.pathname === fallback.pathname
    )
  } catch {
    return false
  }
}
