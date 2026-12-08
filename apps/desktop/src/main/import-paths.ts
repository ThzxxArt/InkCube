import { realpathSync } from 'node:fs'
import { delimiter, resolve } from 'node:path'
import { InkError } from '@inkcube/contract'
import { isPathInside } from '@inkcube/kernel'

/**
 * 导入预览的路径来源白名单。
 *
 * 渲染进程可以伪造任意字符串调用 `import.preview`；只有文件选择器
 * 真正返回过的路径才允许读取。`INKCUBE_IMPORT_ROOTS` 仅用于 Electron
 * 自动化测试，生产环境不设置。
 */
export class ImportPathAllowlist {
  private readonly picked = new Set<string>()
  private readonly limit = 200

  allow(path: string): string {
    const resolved = resolve(path)
    this.picked.add(resolved)
    try {
      this.picked.add(realpathSync(resolved))
    } catch {
      // 文件可能在选择后被删除；预览阶段会给出“文件不存在”。
    }
    while (this.picked.size > this.limit) {
      const oldest = this.picked.values().next().value
      if (oldest === undefined) break
      this.picked.delete(oldest)
    }
    return resolved
  }

  assertAllowed(path: string): string {
    const resolved = resolve(path)
    let real = resolved
    try {
      real = realpathSync(resolved)
    } catch {
      // 不存在的路径稍后由预览逻辑报错。
    }
    if (this.picked.has(resolved) || this.picked.has(real)) return resolved
    for (const root of testRoots()) {
      if (real === root || isPathInside(root, real)) return resolved
    }
    throw new InkError('INK_PATH_OUT_OF_SCOPE', '导入文件必须通过文件选择器选择')
  }
}

function testRoots(): string[] {
  const raw = process.env['INKCUBE_IMPORT_ROOTS']?.trim()
  if (!raw) return []
  return raw
    .split(delimiter)
    .map((item) => {
      const root = resolve(item.trim())
      try {
        // macOS 的 /var 是 /private/var 的符号链接；不 realpath 会把合法文件判成根外。
        return realpathSync(root)
      } catch {
        return root
      }
    })
    .filter(Boolean)
}
