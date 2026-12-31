import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  DbGuard,
  InMemorySecretStore,
  MemoryAuditSink,
  NetGuard,
  PathGuard,
  PermissionBroker,
  PermissionSet,
  readResponseText,
} from '@inkcube/kernel'
import type { PluginManifest, PluginPermissions } from '@inkcube/contract'
import { manifest, tempProject } from './helpers.js'

function permissionSet(permissions: PluginPermissions): PermissionSet {
  return new PermissionSet(permissions)
}

describe('permissions', () => {
  it('编译点号权限为冒号 scope', () => {
    const set = permissionSet({
      fs: { read: ['$project/outline/**'], write: ['$plugin/**'] },
      net: ['api.deepseek.com'],
      db: { read: ['chapters'], write: ['plugin_state'] },
      llm: { budget: { maxCallsPerChapter: 2 } },
      ui: { slots: ['drawer.cards'] },
      secrets: ['keychain://inkcube/deepseek'],
    })
    expect(set.scopes).toContain('fs:read:$project/outline/**')
    expect(set.scopes).toContain('net:api.deepseek.com')
    expect(set.scopes).toContain('db:write:plugin_state')
    expect(set.scopes).toContain('llm:budget:2')
    expect(set.scopes).toContain('ui:inject:drawer.cards')
    expect(set.scopes).toContain('secrets:read:keychain://inkcube/deepseek')
  })

  it('拒绝危险权限', () => {
    expect(() => permissionSet({ fs: { write: ['$project/chapters/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['$project/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['**/*'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['foo/chapters/**'] } })).toThrow(InkError)
    // 否定 glob 与字符类/花括号/大小写变体不能绕过固定样例探测。
    expect(() => permissionSet({ fs: { write: ['!$project/outline/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['$project/[c]hapters/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['$project/{chapters,outline}/**'] } })).toThrow(
      InkError,
    )
    expect(() => permissionSet({ fs: { write: ['$project/LEDGER/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['$project/outline/**'] } })).not.toThrow()
    expect(() => permissionSet({ fs: { write: ['$plugin/**'] } })).not.toThrow()
    // 花括号里带斜杠拆段、否定/扩展 glob、首段通配都不能绕过写保护。
    expect(() =>
      permissionSet({ fs: { write: ['$project/chapters{/chapter-002.md,x}'] } }),
    ).toThrow(InkError)
    expect(() =>
      permissionSet({
        fs: { write: ['$project/!{chapters{/chapter-001.md,},ledger{/entities.yaml,}}'] },
      }),
    ).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['$project/o*/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ fs: { write: ['$project/!(outline)/**'] } })).toThrow(InkError)
    expect(() => permissionSet({ db: { write: ['chapters'] } })).toThrow(InkError)
    expect(() => permissionSet({ net: ['bad host!'] })).toThrow(InkError)
    expect(() => permissionSet({ fs: { read: ['../escape'] } })).toThrow(InkError)
  })

  it('未配置 pluginRoot 时 PathGuard 拒绝 $plugin 路径', () => {
    const projectRoot = tempProject()
    const guard = new PathGuard(permissionSet({ fs: { read: ['$plugin/**'] } }), { projectRoot })
    expect(() => guard.resolve('$plugin/assets/a.txt', 'read')).toThrow(InkError)
    expect(() => guard.resolve('$plugin/assets/a.txt', 'read')).toThrow(/插件私有根目录/)
  })

  it('$plugin 模式只匹配插件私有根，不能跨根读写项目文件', () => {
    const projectRoot = tempProject()
    const pluginRoot = tempProject()
    const pluginGuard = new PathGuard(permissionSet({ fs: { write: ['$plugin/**'] } }), {
      projectRoot,
      pluginRoot,
    })
    expect(pluginGuard.resolve('$plugin/chapters/local.md', 'write')).toContain('local.md')
    expect(pluginGuard.resolve('$plugin/chapters/local.md', 'write')).not.toContain(projectRoot)
    expect(() => pluginGuard.resolve('$project/settings.json', 'write')).toThrow(InkError)
    expect(() => pluginGuard.resolve('settings.json', 'write')).toThrow(InkError)

    const projectGuard = new PathGuard(permissionSet({ fs: { write: ['$project/outline/**'] } }), {
      projectRoot,
      pluginRoot,
    })
    expect(projectGuard.resolve('$project/outline/ch1.yaml', 'write')).toContain('ch1.yaml')
    expect(projectGuard.resolve('$project/outline/ch1.yaml', 'write')).not.toContain(pluginRoot)
    expect(() => projectGuard.resolve('$plugin/outline/ch1.yaml', 'write')).toThrow(InkError)
  })

  it('权限 scope 冻结，插件不能通过 push 自我提权', () => {
    const set = permissionSet({ fs: { read: ['$project/outline/**'] } })
    expect(Object.isFrozen(set.scopes)).toBe(true)
    expect(() => (set.scopes as string[]).push('secrets:read:keychain://inkcube/llm')).toThrow()
  })

  it('PathGuard 读取 / 写入 / 越界 / 未授权', () => {
    const root = tempProject()
    mkdirSync(join(root, 'outline'), { recursive: true })
    writeFileSync(join(root, 'outline/ch1.yaml'), 'ok')
    const set = permissionSet({
      fs: { read: ['$project/outline/**'], write: ['$project/outline/**'] },
    })
    const guard = new PathGuard(set, { projectRoot: root })
    expect(guard.resolve('$project/outline/ch1.yaml', 'read')).toContain('ch1.yaml')
    expect(guard.resolve('outline/ch1.yaml', 'write')).toContain('ch1.yaml')
    expect(() => guard.resolve('../escape', 'read')).toThrow(InkError)
    expect(() => guard.resolve('/etc/passwd', 'read')).toThrow(InkError)
    expect(() => guard.resolve('$project/other.txt', 'read')).toThrow(InkError)
  })

  it.skipIf(process.platform === 'win32')(
    'PathGuard 也拒绝指向授权 glob 之外的项目内符号链接（读/写）',
    () => {
      const root = tempProject()
      mkdirSync(join(root, 'outline'), { recursive: true })
      mkdirSync(join(root, 'state'), { recursive: true })
      writeFileSync(join(root, 'state', 'style-gate.yaml'), 'strict: true\n')
      symlinkSync(join(root, 'state', 'style-gate.yaml'), join(root, 'outline/leak.yaml'))
      symlinkSync(join(root, 'state'), join(root, 'outline/state-link'))
      const guard = new PathGuard(
        permissionSet({ fs: { read: ['$project/outline/**'], write: ['$project/outline/**'] } }),
        { projectRoot: root },
      )
      expect(() => guard.resolve('$project/outline/leak.yaml', 'read')).toThrow(InkError)
      expect(() => guard.resolve('$project/outline/state-link/new.yaml', 'write')).toThrow(InkError)
    },
  )

  it.skipIf(process.platform === 'win32')(
    'PathGuard 写模式拒绝内部指向 chapters/ledger 的符号链接',
    () => {
      const root = tempProject()
      mkdirSync(join(root, 'outline'), { recursive: true })
      mkdirSync(join(root, 'chapters'), { recursive: true })
      symlinkSync(join(root, 'chapters'), join(root, 'outline/link'))
      const guard = new PathGuard(permissionSet({ fs: { write: ['$project/outline/**'] } }), {
        projectRoot: root,
      })
      expect(() => guard.resolve('$project/outline/link/chapter-001.md', 'write')).toThrow(InkError)
    },
  )

  it.skipIf(process.platform === 'win32')('PathGuard 阻止符号链接逃逸', () => {
    const root = tempProject()
    const outside = tempProject()
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    mkdirSync(join(root, 'outline'), { recursive: true })
    symlinkSync(join(outside, 'secret.txt'), join(root, 'outline/link.txt'))
    const guard = new PathGuard(permissionSet({ fs: { read: ['$project/**'] } }), {
      projectRoot: root,
    })
    expect(() => guard.resolve('$project/outline/link.txt', 'read')).toThrow(InkError)
  })

  it('NetGuard 支持精确与通配域名', () => {
    const guard = new NetGuard(permissionSet({ net: ['api.deepseek.com', '*.example.com'] }))
    expect(guard.assertUrl('https://api.deepseek.com/chat').hostname).toBe('api.deepseek.com')
    expect(guard.assertUrl('https://sub.example.com/x').hostname).toBe('sub.example.com')
    expect(() => guard.assertUrl('https://evil.com')).toThrow(InkError)
    expect(() => guard.assertUrl('file:///etc/passwd')).toThrow(InkError)
    expect(() => guard.assertUrl('not a url')).toThrow(InkError)
  })

  it('DbGuard 只允许 plugin_state / plugin_* 写', () => {
    const guard = new DbGuard(
      permissionSet({
        db: { read: ['chapters'], write: ['plugin_state', 'plugin_demo'] },
      }),
    )
    expect(() => guard.assertRead('chapters')).not.toThrow()
    expect(() => guard.assertRead('ledger_entity')).toThrow(InkError)
    expect(() => guard.assertWrite('plugin_state')).not.toThrow()
    expect(() => guard.assertWrite('plugin_demo')).not.toThrow()
    expect(() => guard.assertWrite('chapters')).toThrow(InkError)
    expect(() => guard.assertWrite('other')).toThrow(InkError)
  })

  it('PermissionBroker 读写、审计、密钥与网络', async () => {
    const root = tempProject()
    mkdirSync(join(root, 'outline'), { recursive: true })
    const audit = new MemoryAuditSink()
    const secrets = new InMemorySecretStore()
    secrets.set('keychain://inkcube/demo', 'secret-value')
    const pluginManifest: PluginManifest = manifest('ink-plugin-broker-01', {
      fs: { read: ['$project/outline/**'], write: ['$project/outline/**'] },
      net: ['api.deepseek.com'],
      secrets: ['keychain://inkcube/demo'],
    })
    const broker = new PermissionBroker({
      manifest: pluginManifest,
      projectRoot: root,
      audit,
      secrets,
      fetchImpl: (async () => new Response('ok')) as typeof fetch,
    })

    broker.writeFile('$project/outline/audit.txt', 'hello')
    expect(broker.readFile('$project/outline/audit.txt')).toBe('hello')
    expect(broker.exists('$project/outline/audit.txt')).toBe(true)
    expect(broker.exists('$project/outline/missing.txt')).toBe(false)
    expect((await broker.fetchText('https://api.deepseek.com')).length).toBe(2)
    expect(broker.getSecret('keychain://inkcube/demo')).toEqual({
      ref: 'keychain://inkcube/demo',
      redacted: true,
    })
    expect(audit.entries.every((entry) => entry.result === 'allowed')).toBe(true)
    expect(audit.entries.length).toBe(6)

    expect(
      broker.listExistingSecrets([
        'keychain://inkcube/demo',
        'keychain://inkcube/missing',
        'keychain://inkcube/unauthorized',
      ]),
    ).toEqual(['keychain://inkcube/demo'])
    // 初始化可用密钥清单不应写审计记录。
    expect(audit.entries.length).toBe(6)
  })

  it('PermissionBroker 拒绝并审计 denied', () => {
    const root = tempProject()
    const audit = new MemoryAuditSink()
    const broker = new PermissionBroker({
      manifest: manifest('ink-plugin-broker-02', { fs: { read: ['$project/outline/**'] } }),
      projectRoot: root,
      audit,
    })
    expect(() => broker.readFile('$project/secret.txt')).toThrow(InkError)
    expect(() => broker.exists('$project/secret.txt')).toThrow(InkError)
    expect(audit.entries[0]?.result).toBe('denied')
    expect(audit.entries[1]?.result).toBe('denied')
  })

  it('PermissionBroker 支持请求方法/请求头/请求体与密钥代填', async () => {
    const root = tempProject()
    const audit = new MemoryAuditSink()
    const secrets = new InMemorySecretStore()
    secrets.set('keychain://inkcube/demo', 'secret-value')
    let captured: RequestInit | undefined
    const broker = new PermissionBroker({
      manifest: manifest('ink-plugin-broker-03', {
        net: ['api.deepseek.com'],
        secrets: ['keychain://inkcube/demo', 'keychain://missing'],
      }),
      projectRoot: root,
      audit,
      secrets,
      fetchImpl: (async (_url: string | URL, init?: RequestInit) => {
        captured = init
        return new Response('ok')
      }) as typeof fetch,
    })
    expect(
      await broker.fetchText('https://api.deepseek.com/secure', {
        method: 'POST',
        headers: { 'X-Demo': '1' },
        body: 'payload',
        secretRef: 'keychain://inkcube/demo',
        secretPrefix: 'Bearer ',
      }),
    ).toBe('ok')
    expect(captured).toMatchObject({
      method: 'POST',
      body: 'payload',
      headers: { 'X-Demo': '1', Authorization: 'Bearer secret-value' },
      redirect: 'manual',
    })
    expect(audit.entries.every((entry) => entry.result === 'allowed')).toBe(true)
    await expect(
      broker.fetchText('https://api.deepseek.com/secure', {
        secretRef: 'keychain://missing',
      }),
    ).rejects.toThrow(InkError)
    await expect(
      broker.fetchText('https://api.deepseek.com/secure', {
        method: 'GET',
        body: 'not allowed',
      }),
    ).rejects.toThrow(InkError)
    await expect(
      broker.fetchText('https://api.deepseek.com/secure', {
        headers: { 'X-Bad': 'a\r\nb' },
      }),
    ).rejects.toThrow(InkError)
  })

  it('PathGuard 支持 $plugin 根', () => {
    const project = tempProject()
    const plugin = tempProject()
    mkdirSync(join(plugin, 'assets'), { recursive: true })
    writeFileSync(join(plugin, 'assets/a.txt'), 'a')
    const guard = new PathGuard(permissionSet({ fs: { read: ['$plugin/**'] } }), {
      projectRoot: project,
      pluginRoot: plugin,
    })
    expect(guard.resolve('$plugin/assets/a.txt', 'read')).toContain('a.txt')
  })

  it('PermissionBroker 网络拒绝与错误审计', async () => {
    const audit = new MemoryAuditSink()
    const broker = new PermissionBroker({
      manifest: manifest('ink-plugin-net-01', { net: ['api.deepseek.com'] }),
      projectRoot: tempProject(),
      audit,
      fetchImpl: (async () => new Response('boom', { status: 500 })) as typeof fetch,
    })
    await expect(broker.fetchText('https://api.deepseek.com')).rejects.toThrow(InkError)
    await expect(broker.fetchText('https://evil.com')).rejects.toThrow(InkError)
    expect(audit.entries.map((entry) => entry.result)).toEqual(['error', 'denied'])
  })

  it('网络不自动跟随重定向，避免白名单域名 302 到内网', async () => {
    let observedRedirect: string | undefined
    const broker = new PermissionBroker({
      manifest: manifest('ink-plugin-net-redirect', { net: ['allowed.example'] }),
      projectRoot: tempProject(),
      fetchImpl: ((_url: string, init?: RequestInit) => {
        observedRedirect = init?.redirect
        return Promise.resolve(
          new Response(null, {
            status: 302,
            headers: { location: 'http://169.254.169.254/latest/meta-data' },
          }),
        )
      }) as typeof fetch,
    })
    await expect(broker.fetchText('https://allowed.example/redirect')).rejects.toThrow(InkError)
    expect(observedRedirect).toBe('manual')
  })

  it('网络响应体按流式字节上限拒绝，空响应体可正常读取', async () => {
    await expect(readResponseText(new Response('x'.repeat(100)), 10)).rejects.toThrow('上限')
    await expect(
      readResponseText(new Response('ok', { headers: { 'content-length': '100' } }), 10),
    ).rejects.toThrow('上限')
    expect(await readResponseText(new Response(null, { status: 204 }), 10)).toBe('')
    expect(await readResponseText(new Response('ok'), 0)).toBe('ok')

    let cancelled = false
    const oversized = new Response(
      new ReadableStream({
        cancel() {
          cancelled = true
        },
      }),
      { status: 200, headers: { 'content-length': '100' } },
    )
    await expect(readResponseText(oversized, 10)).rejects.toThrow('上限')
    expect(cancelled).toBe(true)
  })

  it('PermissionBroker 网络超时与响应体上限', async () => {
    const timeoutBroker = new PermissionBroker({
      manifest: manifest('ink-plugin-net-timeout', { net: ['api.deepseek.com'] }),
      projectRoot: tempProject(),
      fetchTimeoutMs: 10,
      fetchImpl: ((_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })) as typeof fetch,
    })
    await expect(timeoutBroker.fetchText('https://api.deepseek.com')).rejects.toThrow('超时')

    const oversizedBroker = new PermissionBroker({
      manifest: manifest('ink-plugin-net-size', { net: ['api.deepseek.com'] }),
      projectRoot: tempProject(),
      maxFetchBytes: 10,
      fetchImpl: (async () => new Response('x'.repeat(100))) as typeof fetch,
    })
    await expect(oversizedBroker.fetchText('https://api.deepseek.com')).rejects.toThrow('上限')
  })

  it('未授权密钥被拒绝', () => {
    const broker = new PermissionBroker({
      manifest: manifest('ink-plugin-secret-01'),
      projectRoot: tempProject(),
    })
    expect(() => broker.getSecret('missing')).toThrow(InkError)
  })

  it('内存密钥不存在时报错', () => {
    const store = new InMemorySecretStore()
    expect(() => store.getHandle('missing')).toThrow(InkError)
    expect(() => store.getValue('missing')).toThrow(InkError)
  })
})
