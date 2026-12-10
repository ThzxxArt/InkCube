/**
 * Electron IPC 抛出的 Error 会被包成：
 *   Error invoking remote method 'ink:blueprint:generate': InkError: ...
 * 用户界面只应看到真正的业务消息，不应看到 IPC 方法名与 Error 前缀。
 */
export function friendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw
    .replace(/^Error invoking remote method '[^']+':\s*/u, '')
    .replace(/^InkError:\s*/u, '')
    .trim()
}
