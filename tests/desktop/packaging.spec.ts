import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

interface BuilderConfig {
  extraResources?: Array<{ from?: string; to?: string }>
  asarUnpack?: string[]
}

describe('packaged app resources', () => {
  it('插件 sandbox runner 及其共享 chunk 必须解包到 asar 外', () => {
    const config = parse(
      readFileSync(resolve(process.cwd(), 'apps/desktop/electron-builder.yml'), 'utf8'),
    ) as BuilderConfig
    // runner 在独立 Node 子进程里运行，读不到 app.asar；只解包 runner.js 会让
    // 它的共享 chunk 留在 asar 内，打包后所有插件 ERR_MODULE_NOT_FOUND。
    expect(config.asarUnpack).toContain('out/main/runner.js')
    expect(config.asarUnpack).toContain('out/main/chunks/**')
  })

  it('内置插件与 SDK 随安装包发布', () => {
    const config = parse(
      readFileSync(resolve(process.cwd(), 'apps/desktop/electron-builder.yml'), 'utf8'),
    ) as BuilderConfig
    const targets = (config.extraResources ?? []).map((entry) => entry.to)
    expect(targets).toContain('plugins')
    expect(targets).toContain('node_modules/@inkcube/sdk')
  })
})
