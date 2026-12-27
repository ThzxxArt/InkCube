import { symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { ImportPathAllowlist } from '../../apps/desktop/src/main/import-paths.js'
import { tempProject } from '../kernel/helpers.js'

describe('import path allowlist', () => {
  afterEach(() => {
    delete process.env['INKCUBE_IMPORT_ROOTS']
  })

  it('只允许文件选择器真正返回过的路径', () => {
    const root = tempProject()
    const picked = join(root, 'picked.txt')
    const other = join(root, 'other.txt')
    writeFileSync(picked, 'picked', 'utf8')
    writeFileSync(other, 'other', 'utf8')
    const allowlist = new ImportPathAllowlist()
    expect(allowlist.allow(picked)).toBe(picked)
    expect(allowlist.assertAllowed(picked)).toBe(picked)
    expect(() => allowlist.assertAllowed(other)).toThrow(InkError)
  })

  it.skipIf(process.platform === 'win32')('测试根目录是符号链接时按真实路径判断', () => {
    const realRoot = tempProject()
    const linkRoot = join(tempProject(), 'linked-root')
    symlinkSync(realRoot, linkRoot)
    const inside = join(realRoot, 'inside.txt')
    writeFileSync(inside, 'inside', 'utf8')
    process.env['INKCUBE_IMPORT_ROOTS'] = linkRoot
    const allowlist = new ImportPathAllowlist()
    expect(allowlist.assertAllowed(inside)).toBe(inside)
  })

  it('目录选择器选中的整个目录树都允许访问，树外仍拒绝', () => {
    const root = tempProject()
    const outside = join(tempProject(), 'outside.txt')
    writeFileSync(join(root, 'a.txt'), 'a', 'utf8')
    writeFileSync(outside, 'outside', 'utf8')
    const allowlist = new ImportPathAllowlist()
    expect(allowlist.allowTree(root)).toBe(root)
    expect(allowlist.assertAllowed(join(root, 'a.txt'))).toBe(join(root, 'a.txt'))
    expect(allowlist.assertAllowed(join(root, 'new.txt'))).toBe(join(root, 'new.txt'))
    expect(() => allowlist.assertAllowed(outside)).toThrow(InkError)
  })

  it.skipIf(process.platform === 'win32')(
    '已选目录树中的符号链接不能把“链接+新子路径”带到树外',
    () => {
      const tree = tempProject()
      const outside = tempProject()
      symlinkSync(outside, join(tree, 'link'))
      const allowlist = new ImportPathAllowlist()
      allowlist.allowTree(tree)
      expect(() => allowlist.assertAllowed(join(tree, 'link', 'newfile'))).toThrow(InkError)
    },
  )

  it('测试根目录内的路径允许预览，根外仍然拒绝', () => {
    const root = tempProject()
    const inside = join(root, 'inside.txt')
    const outside = join(tempProject(), 'outside.txt')
    writeFileSync(inside, 'inside', 'utf8')
    writeFileSync(outside, 'outside', 'utf8')
    process.env['INKCUBE_IMPORT_ROOTS'] = root
    const allowlist = new ImportPathAllowlist()
    expect(allowlist.assertAllowed(inside)).toBe(inside)
    expect(() => allowlist.assertAllowed(outside)).toThrow(InkError)
  })
})
