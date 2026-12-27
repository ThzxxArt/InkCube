import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  computeManifestDigest,
  computePackageChecksum,
  isPathInside,
  loadPluginManifest,
  manifestSignaturePayload,
  parsePluginManifest,
  verifyEntryChecksum,
  verifyManifestSignature,
  verifyPackageChecksum,
} from '@inkcube/kernel'
import { manifest, tempProject, writeProjectFile } from './helpers.js'

describe('plugin manifest', () => {
  it('解析合法清单并归一化权限', () => {
    const parsed = parsePluginManifest(
      {
        ...manifest('ink-plugin-demo-01', {
          fs: { read: ['$project/**'], write: ['$plugin/**'] },
          net: ['api.deepseek.com'],
          db: { read: ['chapters'], write: ['plugin_state'] },
          llm: { budget: { maxCallsPerChapter: 1 } },
          ui: { slots: ['drawer.cards'] },
          secrets: ['keychain://inkcube/demo'],
        }),
      },
      { hostVersion: '0.1.0', nodeVersion: '24.9.0', baseDir: '/tmp' },
    )
    expect(parsed.manifest.id).toBe('ink-plugin-demo-01')
    expect(parsed.manifest.permissions.fs?.read).toEqual(['$project/**'])
    expect(parsed.manifest.permissions.net).toEqual(['api.deepseek.com'])
  })

  it('解析生态运营元数据', () => {
    const parsed = parsePluginManifest({
      ...manifest('ink-plugin-meta-01'),
      description: '展示在插件台的说明',
      category: '写作辅助',
      tags: ['对话', '节奏'],
      homepage: 'https://example.test/plugin',
      repository: 'https://github.com/example/plugin',
    })
    expect(parsed.manifest).toMatchObject({
      description: '展示在插件台的说明',
      category: '写作辅助',
      tags: ['对话', '节奏'],
      homepage: 'https://example.test/plugin',
    })
  })

  it('拒绝非法 id / 版本 / kind', () => {
    expect(() => parsePluginManifest({ ...manifest(), id: 'bad' })).toThrow(InkError)
    expect(() => parsePluginManifest({ ...manifest(), version: 'not-semver' })).toThrow(InkError)
    expect(() => parsePluginManifest({ ...manifest(), kind: [] })).toThrow(InkError)
  })

  it('拒绝非法 semver 范围，不抛原生 TypeError', () => {
    expect(() =>
      parsePluginManifest({
        ...manifest(),
        engines: { inkcube: 'not-a-range', node: '>=24.9.0' },
      }),
    ).toThrow(InkError)
    expect(() =>
      parsePluginManifest(manifest(), { hostVersion: 'dev', nodeVersion: '24.9.0' }),
    ).toThrow(InkError)
  })

  it('拒绝非法 Node 版本字符串', () => {
    expect(() =>
      parsePluginManifest(manifest(), { hostVersion: '0.1.0', nodeVersion: 'dev' }),
    ).toThrow(InkError)
  })

  it('containment 开启时合法相对入口仍可解析', () => {
    // Windows 会把 /tmp/plugin 解析到当前盘符，断言必须跟随平台路径。
    const baseDir = resolve('/tmp/plugin')
    const parsed = parsePluginManifest(
      {
        ...manifest('ink-plugin-inside-01'),
        entry: { host: './src/index.ts', ui: './src/ui.ts' },
      },
      { baseDir, enforceEntryContainment: true },
    )
    expect(parsed.entryPath).toBe(join(baseDir, 'src/index.ts'))
    expect(parsed.uiEntryPath).toBe(join(baseDir, 'src/ui.ts'))
  })

  it('containment 拒绝指向插件目录外的符号链接入口', () => {
    const base = tempProject()
    const plugin = join(base, 'plugin')
    mkdirSync(plugin, { recursive: true })
    const outside = join(base, 'outside.mjs')
    writeFileSync(outside, 'export default {}', 'utf8')
    symlinkSync(outside, join(plugin, 'link.mjs'))
    expect(() =>
      parsePluginManifest(
        {
          ...manifest('ink-plugin-symlink-01'),
          entry: { host: './link.mjs' },
        },
        { baseDir: plugin, enforceEntryContainment: true },
      ),
    ).toThrow(/必须位于插件目录内/)
  })

  it.skipIf(process.platform === 'win32')('loadPluginManifest 拒绝符号链接清单', () => {
    const base = tempProject()
    const plugin = join(base, 'plugin')
    mkdirSync(plugin, { recursive: true })
    const realManifest = join(base, 'real.yaml')
    writeFileSync(
      realManifest,
      `apiVersion: inkcube/v1
id: ink-plugin-link-01
name: 链接插件
version: 0.1.0
kind: [tool]
engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' }
entry: { host: ./index.mjs }
permissions: {}
`,
      'utf8',
    )
    symlinkSync(realManifest, join(plugin, 'plugin.yaml'))
    expect(() => loadPluginManifest(join(plugin, 'plugin.yaml'))).toThrow(/符号链接/)
  })

  it('拒绝不兼容的宿主 / Node 版本', () => {
    expect(() =>
      parsePluginManifest(manifest(), { hostVersion: '9.0.0', nodeVersion: '24.9.0' }),
    ).toThrow(InkError)
    expect(() =>
      parsePluginManifest(manifest(), { hostVersion: '0.1.0', nodeVersion: '18.0.0' }),
    ).toThrow(InkError)
  })

  it('从 YAML 文件加载', () => {
    const root = tempProject()
    const file = writeProjectFile(
      root,
      'plugin.yaml',
      `apiVersion: inkcube/v1
id: ink-plugin-yaml-01
name: YAML 插件
version: 0.1.0
kind: [tool]
engines: { inkcube: '>=0.1.0 <2.0.0', node: '>=24.9.0' }
entry: { host: ./index.mjs }
permissions: {}
`,
    )
    const parsed = loadPluginManifest(file, { hostVersion: '0.1.0', nodeVersion: '24.9.0' })
    expect(parsed.manifest.id).toBe('ink-plugin-yaml-01')
    expect(parsed.entryPath.endsWith('index.mjs')).toBe(true)
  })

  it('缺失清单文件返回可行动错误', () => {
    expect(() => loadPluginManifest('/nonexistent/plugin.yaml')).toThrow(InkError)
  })

  it('非法 YAML 清单包装为 InkError 而非原生解析异常', () => {
    const root = tempProject()
    const file = writeProjectFile(root, 'plugin.yaml', 'apiVersion: [broken\n')
    expect(() => loadPluginManifest(file)).toThrow(InkError)
    expect(() => loadPluginManifest(file)).toThrow(/YAML 解析失败/)
  })

  it('清单字节摘要与 ed25519 签名可验证，篡改后失效', () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const publicKeyText = `ed25519:${publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64')}`
    const base = parsePluginManifest({
      ...manifest('ink-plugin-signed-01'),
      trust: { publicKey: publicKeyText },
    }).manifest
    const signature = sign(null, Buffer.from(manifestSignaturePayload(base), 'utf8'), privateKey)
    const signed = {
      ...base,
      trust: {
        ...base.trust,
        signature: `ed25519:${signature.toString('base64')}`,
      },
    }
    expect(verifyManifestSignature(signed)).toMatchObject({
      status: 'verified',
      keyId: expect.stringMatching(/^ed25519:sha256:/),
    })
    expect(verifyManifestSignature({ ...signed, name: '被篡改' })).toMatchObject({
      status: 'invalid',
    })
    expect(verifyManifestSignature({ ...base, trust: { signature: 'ed25519:bad' } })).toMatchObject(
      { status: 'invalid' },
    )
    // checksum / packageChecksum / publicKey / keyId 都纳入签名载荷，篡改后必须失效。
    const signedWithTrust = (() => {
      const withTrust = parsePluginManifest({
        ...manifest('ink-plugin-signed-02'),
        trust: {
          publicKey: publicKeyText,
          checksum: `sha256:${'a'.repeat(64)}`,
          packageChecksum: `sha256:${'d'.repeat(64)}`,
        },
      }).manifest
      const payload = manifestSignaturePayload(withTrust)
      expect(payload).toContain(`sha256:${'a'.repeat(64)}`)
      expect(payload).toContain(`sha256:${'d'.repeat(64)}`)
      const signature = sign(null, Buffer.from(payload, 'utf8'), privateKey)
      return {
        ...withTrust,
        trust: { ...withTrust.trust, signature: `ed25519:${signature.toString('base64')}` },
      }
    })()
    expect(verifyManifestSignature(signedWithTrust)).toMatchObject({ status: 'verified' })
    expect(
      verifyManifestSignature({
        ...signedWithTrust,
        trust: { ...signedWithTrust.trust, checksum: 'sha256:tampered' },
      }),
    ).toMatchObject({ status: 'invalid' })
    expect(
      verifyManifestSignature({
        ...signedWithTrust,
        trust: { ...signedWithTrust.trust, packageChecksum: 'sha256:tampered' },
      }),
    ).toMatchObject({ status: 'invalid' })
    expect(computeManifestDigest('abc')).toMatch(/^sha256:[0-9a-f]{64}$/)
    const root = tempProject()
    const yaml = JSON.stringify(manifest('ink-plugin-digest-01'))
    writeProjectFile(root, 'plugin.yaml', yaml)
    const loaded = loadPluginManifest(join(root, 'plugin.yaml'), {
      hostVersion: '0.1.0',
      nodeVersion: '24.9.0',
      baseDir: root,
    })
    expect(loaded.manifestDigest).toBe(computeManifestDigest(yaml))
  })

  it('校验入口 checksum（dev placeholder 放行）', () => {
    const root = tempProject()
    const entry = writeProjectFile(root, 'index.mjs', 'export default {}')
    const sum = createHash('sha256').update('export default {}').digest('hex')
    const withChecksum = {
      ...manifest('ink-plugin-check-01'),
      trust: { checksum: `sha256:${sum}` },
    }
    expect(verifyEntryChecksum(withChecksum, entry)).toBe(true)
    expect(verifyEntryChecksum({ ...withChecksum, trust: { checksum: 'sha256:bad' } }, entry)).toBe(
      false,
    )
    expect(
      verifyEntryChecksum(
        { ...withChecksum, trust: { checksum: 'sha256:dev-placeholder' } },
        entry,
      ),
    ).toBe(true)
    expect(verifyEntryChecksum({ ...withChecksum, trust: { checksum: 'md5:abc' } }, entry)).toBe(
      false,
    )
  })

  it('提供 baseDir 时入口不能逃出插件目录', () => {
    expect(() =>
      parsePluginManifest(
        { ...manifest('ink-plugin-escape-01'), entry: { host: '../evil.mjs' } },
        { baseDir: '/tmp/plugin', enforceEntryContainment: true },
      ),
    ).toThrow(InkError)
    expect(() =>
      parsePluginManifest(
        { ...manifest('ink-plugin-escape-02'), entry: { host: '/tmp/evil.mjs' } },
        { baseDir: '/tmp/plugin', enforceEntryContainment: true },
      ),
    ).toThrow(InkError)
  })

  it('包 checksum 覆盖旁路文件，但排除 node_modules 与 plugin.yaml', () => {
    const root = tempProject()
    writeProjectFile(root, 'index.mjs', 'export default {}')
    writeProjectFile(root, 'src/helper.mjs', 'export const value = 1')
    writeProjectFile(root, 'src/node_modules/vendored/index.js', 'export const dep = 1')
    writeProjectFile(root, 'package.json', '{"name":"demo"}')
    writeProjectFile(root, 'plugin.yaml', 'id: ignored')
    mkdirSync(join(root, 'node_modules/demo'), { recursive: true })
    writeFileSync(join(root, 'node_modules/demo/index.js'), 'ignored', 'utf8')

    const checksum = computePackageChecksum(root)
    const pluginManifest = {
      ...manifest('ink-plugin-package-01'),
      trust: { packageChecksum: checksum },
    }
    expect(verifyPackageChecksum(pluginManifest, root)).toBe(true)

    writeFileSync(join(root, 'src/helper.mjs'), 'export const value = 2', 'utf8')
    expect(verifyPackageChecksum(pluginManifest, root)).toBe(false)

    writeFileSync(join(root, 'src/helper.mjs'), 'export const value = 1', 'utf8')
    writeFileSync(join(root, 'plugin.yaml'), 'id: changed', 'utf8')
    writeFileSync(join(root, 'node_modules/demo/index.js'), 'changed', 'utf8')
    expect(verifyPackageChecksum(pluginManifest, root)).toBe(true)

    // 嵌套 node_modules 属于作者发布内容，根目录 node_modules 才是安装器注入的 SDK。
    writeFileSync(join(root, 'src/node_modules/vendored/index.js'), 'export const dep = 2', 'utf8')
    expect(verifyPackageChecksum(pluginManifest, root)).toBe(false)

    symlinkSync('/tmp', join(root, 'link'))
    expect(verifyPackageChecksum(pluginManifest, root)).toBe(false)
    expect(verifyPackageChecksum({ ...pluginManifest, trust: {} }, root)).toBe(true)
  })

  it('isPathInside 拒绝目录自身与包外路径', () => {
    expect(isPathInside('/tmp/plugin', '/tmp/plugin/src/index.ts')).toBe(true)
    expect(isPathInside('/tmp/plugin', '/tmp/plugin')).toBe(false)
    expect(isPathInside('/tmp/plugin', '/tmp/other/index.ts')).toBe(false)
    const base = tempProject()
    expect(isPathInside(base, join(base, 'not-created/child.ts'))).toBe(true)
    // 无 trust / 仅 signature 的签名载荷分支。
    expect(
      JSON.parse(manifestSignaturePayload(manifest('ink-plugin-unsigned-01'))),
    ).not.toHaveProperty('trust')
    expect(
      JSON.parse(
        manifestSignaturePayload({
          ...manifest('ink-plugin-signature-only-01'),
          trust: { signature: 'ed25519:abc' },
        }),
      ),
    ).not.toHaveProperty('trust')
    expect(
      verifyManifestSignature({
        ...manifest('ink-plugin-bad-key-01'),
        trust: { signature: 'ed25519:abc', publicKey: 'ed25519:not-der' },
      }),
    ).toMatchObject({ status: 'invalid' })
  })

  it('entry.ui 相对/绝对路径与默认版本', () => {
    const relative = parsePluginManifest({
      ...manifest('ink-plugin-ui-01'),
      entry: { host: './index.mjs', ui: './ui.mjs' },
    })
    expect(relative.uiEntryPath).toBeDefined()
    const absolute = parsePluginManifest({
      ...manifest('ink-plugin-ui-02'),
      entry: { host: '/tmp/index.mjs', ui: '/tmp/ui.mjs' },
    })
    expect(absolute.uiEntryPath).toBe('/tmp/ui.mjs')
    expect(absolute.entryPath).toBe('/tmp/index.mjs')
  })
})
