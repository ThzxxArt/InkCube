import { pathToFileURL } from 'node:url'
import { assertPluginDefinitionMatchesManifest, type PluginContext } from '@inkcube/sdk'
import { SandboxContext } from './context.js'
import type { SandboxToChild, SandboxToParent } from './protocol.js'

interface PluginModule {
  apply(ctx: PluginContext, config?: unknown): void | Promise<void>
}

let context: SandboxContext | undefined

function send(message: SandboxToParent): void {
  process.send?.(message)
}

async function init(message: Extract<SandboxToChild, { type: 'init' }>): Promise<void> {
  try {
    const module = (await import(pathToFileURL(message.entryPath).href)) as {
      default?: PluginModule
      apply?: PluginModule['apply']
    }
    const pluginModule =
      typeof module.default?.apply === 'function'
        ? module.default
        : typeof module.apply === 'function'
          ? { apply: module.apply }
          : undefined
    if (!pluginModule) throw new Error('入口未导出 apply')
    assertPluginDefinitionMatchesManifest(pluginModule, message.manifest)

    context = new SandboxContext(
      message.manifest,
      message.scopes,
      message.config,
      send,
      undefined,
      message.availableSecrets ? new Set(message.availableSecrets) : undefined,
    )
    await pluginModule.apply(context, message.config)
    send({ type: 'ready', contributions: context.contributions })
  } catch (error) {
    send({ type: 'fatal', message: error instanceof Error ? error.message : String(error) })
    process.exitCode = 1
    process.disconnect?.()
    // 插件可能留下 interval/socket；给 IPC 留出发送 fatal 的时间后强制退出。
    setTimeout(() => process.exit(1), 50)
  }
}

process.on('message', (raw: unknown) => {
  const message = raw as SandboxToChild
  if (message.type === 'init') {
    void init(message)
    return
  }
  if (!context) return
  if (message.type === 'permission-result') {
    context.resolvePermission(message.id, message.ok, message.value, message.error)
    return
  }
  if (message.type === 'dispose') {
    try {
      context.dispose()
    } finally {
      process.disconnect?.()
      // 不等待残留句柄，避免忽略 SIGTERM 的插件进程常驻。
      setTimeout(() => process.exit(0), 10)
    }
    return
  }
  if (message.type === 'invoke') {
    void context
      .invoke(message.tool, message.args, message.ctx)
      .then((result) => send({ type: 'invoked', id: message.id, result }))
      .catch((error: unknown) =>
        send({
          type: 'invoked',
          id: message.id,
          result: {
            ok: false,
            error: {
              code: 'INK_PLUGIN_CRASHED',
              message: error instanceof Error ? error.message : String(error),
              hint: '查看插件日志',
            },
          },
        }),
      )
  }
})
