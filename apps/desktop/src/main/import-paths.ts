import { existsSync, realpathSync } from 'node:fs'
import { basename, delimiter, dirname, resolve } from 'node:path'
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
  private readonly pickedTrees = new Set<string>()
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

  /** 用户通过目录选择器明确选中的目录，其子路径也视为已授权。 */
  allowTree(path: string): string {
    const resolved = resolve(path)
    this.pickedTrees.add(resolved)
    try {
      this.pickedTrees.add(realpathSync(resolved))
    } catch {
      // 目录可能尚不存在；后续创建时按 resolved 路径归属判断。
    }
    while (this.pickedTrees.size > this.limit) {
      const oldest = this.pickedTrees.values().next().value
      if (oldest === undefined) break
      this.pickedTrees.delete(oldest)
    }
    return resolved
  }

  assertAllowed(path: string): string {
    const resolved = resolve(path)
    // 对不存在的目标也要逐段解析现存祖先的真实路径，否则“已选目录/符号链接/新文件”
    // 会只做词法 containment 判断，被 symlink 带到目录树之外。
    let ancestor = resolved
    const tail: string[] = []
    while (!existsSync(ancestor)) {
      const parent = dirname(ancestor)
      if (parent === ancestor) break
      tail.unshift(basename(ancestor))
      ancestor = parent
    }
    let real = resolved
    try {
      real = tail.length > 0 ? resolve(realpathSync(ancestor), ...tail) : realpathSync(resolved)
    } catch {
      // 不存在的路径稍后由预览/创建逻辑报错。
    }
    if (this.picked.has(resolved) || this.picked.has(real)) return resolved
    const insideTree = (root: string): boolean => {
      if (real === root) return true
      try {
        return isPathInside(root, real)
      } catch {
        return false
      }
    }
    for (const root of this.pickedTrees) {
      if (insideTree(root)) return resolved
    }
    for (const root of testRoots()) {
      if (real === root || isPathInside(root, real)) return resolved
    }
    throw new InkError('INK_PATH_OUT_OF_SCOPE', '路径必须通过文件/目录选择器选择')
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
