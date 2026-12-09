/**
 * 生产渲染进程的 CSP。
 *
 * - 只允许本地脚本/样式/资源，阻断远端脚本与内联脚本；
 * - Naive UI 与 ProseMirror 会注入行内样式，因此 style-src 保留 'unsafe-inline'；
 * - file: 兼容 Electron 安装态的本地资源加载；
 * - connect-src 只允许自身，模型与市场请求全部走主进程。
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self' file:",
  "script-src 'self' file:",
  "style-src 'self' file: 'unsafe-inline'",
  "img-src 'self' file: data: blob:",
  "font-src 'self' file: data:",
  "connect-src 'self'",
  "media-src 'self' file: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

/** 开发态只加低风险头；CSP 由 Vite dev server 的 HMR 需求决定，不在开发态注入。 */
export function securityHeaders(options: { dev: boolean }): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  }
  if (!options.dev) headers['Content-Security-Policy'] = CONTENT_SECURITY_POLICY
  return headers
}
