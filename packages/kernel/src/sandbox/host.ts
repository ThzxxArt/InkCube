import { fork, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, extname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { InkError } from '@inkcube/contract'
import type { PluginManifest, PluginRuntimeInfo } from '@inkcube/contract'
import type { Logger } from 'pino'
import {
  normalizeSandboxToolResult,
  parseSandboxToParent,
  type SandboxContributions,
  type SandboxToChild,
} from './protocol.js'
import type { ContributionRegistry } from '../registry.js'
import type { AuditSink, SecretStore } from '../permissions.js'
import { PermissionBroker } from '../permissions.js'
import { toolArgsPass } from '@inkcube/sdk'
import type { ToolContext, ToolResult, NetRequestOptions } from '@inkcube/sdk'

export interface SandboxRuntimeOptions {
  projectRoot: string
  pluginRoot?: string
  audit?: AuditSink
  secrets?: SecretStore
  logger: Logger
  registry: ContributionRegistry
  timeoutMs?: number
  invokeTimeoutMs?: number
  /** 运行中崩溃/致命错误时回调；用于宿主实时更新插件状态与界面。 */
  onStatusChange?: (info: PluginRuntimeInfo) => void
}

interface PendingInvoke {
  resolve(value: ToolResult): void
  reject(error: Error): void
  timer: NodeJS.Timeout
}

export class SandboxRuntime {
  readonly info: PluginRuntimeInfo
  private readonly child: ChildProcess
  private readonly disposers: Array<() => void> = []
  private readonly pendingInvokes = new Map<string, PendingInvoke>()
  private readonly broker: PermissionBroker
  private invokeSeq = 0
  private disposed = false
  private statusNotified = false
  private activated = false

  private constructor(
    private readonly manifest: PluginManifest,
    private readonly entryPath: string,
    config: unknown,
    private readonly projectRoot: string,
    child: ChildProcess,
    broker: PermissionBroker,
    private readonly registry: ContributionRegistry,
    logger: Logger,
    private readonly onStatusChange?: (info: PluginRuntimeInfo) => void,
    private readonly invokeTimeoutMs = 5000,
  ) {
    this.config = config
    this.child = child
    this.broker = broker
    this.logger = logger
    this.info = {
      id: manifest.id,
      version: manifest.version,
      status: 'active',
      kinds: manifest.kind,
      loadedAt: new Date().toISOString(),
    }
    this.child.on('message', (raw: unknown) => this.handleMessage(raw))
    this.child.on('exit', (code) => this.handleExit(code))
    // spawn 失败、IPC 通道损坏等错误必须落到插件状态，不能冒泡成主进程
    // uncaughtException。
    this.child.on('error', (error) => {
      this.fail(`插件沙箱进程错误：${error.message}`)
    })
  }

  private readonly logger: Logger

  private handleExit(code: number | null): void {
    if (this.disposed) return
    this.fail(`插件沙箱退出：${code ?? 'unknown'}`)
  }

  /**
   * 统一的失败收敛：标记状态、回收贡献点、拒绝所有挂起调用，并终止子进程。
   *
   * `fatal` 消息只代表插件主动报告失败，不代表子进程会自行退出；插件可能在
   * 失败前留下 interval / socket / 原生句柄。宿主必须 kill，否则会留下僵尸
   * 子进程，尤其在 `ready` 之前失败时没有任何 runtime 句柄可供后续清理。
   */
  private killChild(): void {
    if (this.child.exitCode !== null) return
    try {
      // 强杀而不是只发 SIGTERM：插件可能监听并忽略 SIGTERM，或仍持有 interval/socket。
      this.child.kill('SIGKILL')
    } catch {
      // 子进程可能刚退出；失败收敛不因 kill 失败而中断。
    }
  }

  private fail(reason: string): void {
    if (this.disposed) return
    if (this.info.status !== 'failed') this.info.error = reason
    this.info.status = 'failed'
    this.cleanupContributions()
    for (const pending of this.pendingInvokes.values()) {
      clearTimeout(pending.timer)
      pending.reject(new InkError('INK_PLUGIN_CRASHED', `插件已失败：${this.info.id}`))
    }
    this.pendingInvokes.clear()
    this.notifyStatus()
    this.killChild()
  }

  private notifyStatus(): void {
    if (!this.activated || this.statusNotified) return
    this.statusNotified = true
    try {
      this.onStatusChange?.({ ...this.info })
    } catch {
      // 状态回调失败不能影响沙箱清理或宿主主流程。
    }
  }

  private cleanupContributions(): void {
    for (const disposer of [...this.disposers].reverse()) disposer()
    this.disposers.length = 0
  }

  static async load(
    manifest: PluginManifest,
    entryPath: string,
    config: unknown,
    options: SandboxRuntimeOptions,
  ): Promise<SandboxRuntime> {
    const hostFile = fileURLToPath(import.meta.url)
    const extension = extname(hostFile)
    const directory = dirname(hostFile)
    const runnerPath = [
      join(directory, `runner${extension}`),
      join(directory, 'sandbox', `runner${extension}`),
      hostFile.replace(/host\.(ts|js)$/, `runner${extension}`),
    ].find((candidate) => existsSync(candidate))
    if (!runnerPath) {
      throw new InkError('INK_PLUGIN_INCOMPATIBLE', '沙箱子进程入口 runner 不存在')
    }
    const unpacked = runnerPath.replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`)
    const executableRunner = existsSync(unpacked) ? unpacked : runnerPath
    // 先编译/校验权限再 fork：权限非法时不能先创建子进程再抛错，否则会泄漏
    // 一个等待 init 消息的常驻 Node 进程。
    const broker = new PermissionBroker({
      manifest,
      projectRoot: options.projectRoot,
      pluginRoot: options.pluginRoot,
      audit: options.audit,
      secrets: options.secrets,
    })
    const child = fork(executableRunner, [], {
      cwd: process.cwd(),
      execArgv: extension === '.ts' ? ['--import', 'tsx'] : [],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: sandboxEnvironment(),
    })
    let runtime: SandboxRuntime
    try {
      runtime = new SandboxRuntime(
        manifest,
        entryPath,
        config,
        options.projectRoot,
        child,
        broker,
        options.registry,
        options.logger,
        options.onStatusChange,
        options.invokeTimeoutMs ?? 5000,
      )
    } catch (error) {
      try {
        child.kill('SIGKILL')
      } catch {
        // 子进程可能尚未启动完成。
      }
      throw error
    }
    child.stderr?.on('data', (chunk: Buffer) => {
      options.logger.error({ plugin: manifest.id }, chunk.toString().trim())
    })
    // stdout 必须持续消费。只 pipe 不读会在插件大量 console.log 时填满
    // 管道缓冲区，子进程的 write 回调永远不触发，整个沙箱表现为卡死。
    child.stdout?.on('data', (chunk: Buffer) => {
      options.logger.debug({ plugin: manifest.id }, chunk.toString().trim())
    })
    child.stdout?.on('error', () => undefined)
    const ready = await runtime.waitForReady(options.timeoutMs ?? 10_000)
    try {
      runtime.registerContributions(ready, options)
    } catch (error) {
      await runtime.dispose()
      throw error
    }
    runtime.activated = true
    // 子进程可能在 ready 与 activated 之间退出：此时 handleExit 已经标记 failed，
    // 但 notifyStatus 因尚未 activated 被跳过。这里补一次清理与通知，避免
    // 宿主界面永久停留在 active，或注册表残留已退出插件的贡献点。
    if (runtime.info.status !== 'active') {
      runtime.cleanupContributions()
      runtime.notifyStatus()
    }
    return runtime
  }

  private waitForReady(timeoutMs: number): Promise<SandboxContributions> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.killChild()
        reject(new InkError('INK_PLUGIN_CRASHED', `插件沙箱启动超时：${this.info.id}`))
      }, timeoutMs)

      const onMessage = (raw: unknown): void => {
        const message = parseSandboxToParent(raw)
        if (!message) {
          clearTimeout(timer)
          this.child.off('message', onMessage)
          this.child.off('exit', onExit)
          this.killChild()
          reject(new InkError('INK_PLUGIN_CRASHED', `插件沙箱发送了非法消息：${this.info.id}`))
          return
        }
        if (message.type === 'ready') {
          clearTimeout(timer)
          this.child.off('message', onMessage)
          this.child.off('exit', onExit)
          resolve(message.contributions)
        } else if (message.type === 'fatal') {
          clearTimeout(timer)
          this.child.off('message', onMessage)
          this.child.off('exit', onExit)
          this.killChild()
          reject(new InkError('INK_PLUGIN_CRASHED', `插件沙箱失败：${message.message}`))
        }
      }
      const onExit = (code: number | null): void => {
        if (!this.disposed) {
          clearTimeout(timer)
          this.child.off('message', onMessage)
          reject(
            new InkError('INK_PLUGIN_CRASHED', `插件沙箱在 ready 前退出：${code ?? 'unknown'}`),
          )
        }
      }

      this.child.on('message', onMessage)
      this.child.on('exit', onExit)
      const sent = this.send({
        type: 'init',
        manifest: this.manifest,
        entryPath: this.entryPath,
        config: this.config,
        projectRoot: this.projectRoot,
        scopes: [...this.broker.permissions.scopes],
        availableSecrets: this.broker.listExistingSecrets(this.manifest.permissions.secrets ?? []),
      })
      if (!sent) {
        clearTimeout(timer)
        this.child.off('message', onMessage)
        this.child.off('exit', onExit)
        this.killChild()
        reject(new InkError('INK_PLUGIN_CRASHED', `插件沙箱 IPC 不可用：${this.info.id}`))
      }
    })
  }

  private config: unknown

  private send(message: SandboxToChild): boolean {
    if (!this.child.connected) return false
    try {
      this.child.send(message)
      return true
    } catch (error) {
      this.logger.warn(
        { plugin: this.info.id, error: error instanceof Error ? error.message : String(error) },
        '沙箱消息发送失败',
      )
      return false
    }
  }

  private registerContributions(
    contributions: SandboxContributions,
    options: SandboxRuntimeOptions,
  ): void {
    if (this.info.status !== 'active' || !this.child.connected) {
      throw new InkError('INK_PLUGIN_CRASHED', `插件沙箱在注册贡献点前已退出：${this.info.id}`)
    }
    this.assertContributionKinds(contributions)
    for (const tool of contributions.tools) {
      const disposer = options.registry.registerTool(
        {
          name: tool.name,
          title: tool.title,
          description: tool.description,
          scopes: tool.scopes,
          idempotent: tool.idempotent,
          handler: async (args: unknown, ctx: ToolContext) => this.invoke(tool.name, args, ctx),
        },
        this.manifest.id,
      )
      this.disposers.push(disposer)
    }
    for (const agent of contributions.agents) {
      this.disposers.push(options.registry.registerAgent(agent, this.manifest.id))
    }
    for (const gate of contributions.gates) {
      this.disposers.push(options.registry.registerGate(gate, this.manifest.id))
    }
    for (const stage of contributions.stages) {
      this.disposers.push(options.registry.registerStage(stage, this.manifest.id))
    }
    const allowedSlots = new Set(this.manifest.permissions.ui?.slots ?? [])
    for (const ui of contributions.ui) {
      if (!allowedSlots.has(ui.slot)) {
        throw new InkError('INK_PERMISSION_DENIED', `插件未获授权注入 UI 插槽：${ui.slot}`)
      }
      this.disposers.push(
        options.registry.registerUi(
          ui.slot,
          {
            id: ui.id,
            title: ui.title,
            component: undefined,
            ...(ui.description ? { description: ui.description } : {}),
            ...(ui.kind ? { kind: ui.kind } : {}),
            ...(ui.tokens ? { tokens: ui.tokens } : {}),
            ...(ui.data ? { data: ui.data } : {}),
          },
          this.manifest.id,
        ),
      )
    }
  }

  /**
   * 宿主侧再次校验 kind，防止插件绕过 SandboxContext 直接构造 ready 消息。
   * 这层不是重复劳动：子进程代码可以完全绕过 SDK 自己 `process.send`。
   */
  private assertContributionKinds(contributions: SandboxContributions): void {
    const kinds = new Set(this.manifest.kind)
    const checks: Array<[number, string, string]> = [
      [contributions.tools.length, 'tool', '工具'],
      [contributions.agents.length, 'agent', 'Agent'],
      [contributions.gates.length, 'gate', '门控'],
      [contributions.stages.length, 'stage', '阶段'],
    ]
    for (const [count, kind, label] of checks) {
      if (count > 0 && !kinds.has(kind as (typeof this.manifest.kind)[number])) {
        throw new InkError(
          'INK_PLUGIN_INCOMPATIBLE',
          `插件清单 kind 未声明 ${kind}，拒绝注册${label}贡献点`,
        )
      }
    }
    if (
      contributions.ui.length > 0 &&
      !kinds.has('ui' as (typeof this.manifest.kind)[number]) &&
      !kinds.has('theme' as (typeof this.manifest.kind)[number])
    ) {
      throw new InkError(
        'INK_PLUGIN_INCOMPATIBLE',
        '插件清单 kind 未声明 ui/theme，拒绝注册 UI 插槽',
      )
    }
  }

  private handleMessage(raw: unknown): void {
    const message = parseSandboxToParent(raw)
    if (!message) {
      this.logger.warn({ plugin: this.info.id }, '插件沙箱发送了非法 IPC 消息')
      this.fail(`插件沙箱发送了非法 IPC 消息：${this.info.id}`)
      return
    }
    switch (message.type) {
      case 'ready':
        break
      case 'invoked': {
        const pending = this.pendingInvokes.get(message.id)
        if (pending) {
          clearTimeout(pending.timer)
          this.pendingInvokes.delete(message.id)
          pending.resolve(normalizeSandboxToolResult(message.result))
        }
        break
      }
      case 'permission': {
        void this.handlePermission(message.id, message.method, message.args)
        break
      }
      case 'log': {
        const fields =
          message.fields && typeof message.fields === 'object' && !Array.isArray(message.fields)
            ? (message.fields as Record<string, unknown>)
            : {}
        // plugin 字段最后写入，避免插件伪造归属；按插件声明级别分发日志。
        const payload = { ...fields, plugin: this.info.id }
        if (message.level === 'error') this.logger.error(payload, message.message)
        else if (message.level === 'warn') this.logger.warn(payload, message.message)
        else this.logger.info(payload, message.message)
        break
      }
      case 'fatal':
        this.fail(message.message)
        break
    }
  }

  private async handlePermission(id: string, method: string, args: unknown[]): Promise<void> {
    try {
      const requiredString = (index: number): string => {
        const value = args[index]
        if (typeof value !== 'string') {
          throw new InkError('INK_PERMISSION_DENIED', `权限请求参数非法：${method}`)
        }
        return value
      }
      let value: unknown
      if (method === 'readFile') value = this.broker.readFile(requiredString(0))
      else if (method === 'writeFile') {
        this.broker.writeFile(requiredString(0), requiredString(1))
        value = true
      } else if (method === 'exists') value = this.broker.exists(requiredString(0))
      else if (method === 'fetchText')
        value = await this.broker.fetchText(
          requiredString(0),
          args[1] as NetRequestOptions | undefined,
        )
      else if (method === 'getSecret') value = this.broker.getSecret(requiredString(0))
      else if (method === 'hasSecret') value = this.broker.hasSecret(requiredString(0))
      else if (method === 'invokeTool') {
        const name = requiredString(0)
        const tool = this.registry.getTool(name)
        if (!tool) {
          value = {
            ok: false,
            error: {
              code: 'INK_TOOL_NOT_FOUND',
              message: `工具不存在：${name}`,
              hint: '检查注册',
            },
          }
        } else {
          const toolContext = args[2]
          if (!toolContext || typeof toolContext !== 'object' || Array.isArray(toolContext)) {
            value = {
              ok: false,
              error: {
                code: 'INK_SCHEMA_FIELD_MISSING',
                message: '工具上下文必须是对象',
                hint: '传入 projectId / traceId',
              },
            }
          } else {
            const record = toolContext as Record<string, unknown>
            if (
              typeof record['projectId'] !== 'string' ||
              typeof record['traceId'] !== 'string' ||
              (record['chapterNo'] !== undefined &&
                (typeof record['chapterNo'] !== 'number' || !Number.isInteger(record['chapterNo'])))
            ) {
              value = {
                ok: false,
                error: {
                  code: 'INK_SCHEMA_FIELD_MISSING',
                  message: '工具上下文缺少 projectId / traceId',
                  hint: '传入合法 ToolContext',
                },
              }
            } else {
              let valid = true
              let invalidMessage = `工具参数不符合 schema：${name}`
              if (tool.validate) {
                try {
                  valid = toolArgsPass(tool, args[1])
                } catch (error) {
                  valid = false
                  invalidMessage =
                    error instanceof Error ? error.message : `工具参数不符合 schema：${name}`
                }
              }
              value = valid
                ? normalizeSandboxToolResult(
                    await tool.handler(args[1], toolContext as ToolContext),
                  )
                : {
                    ok: false,
                    error: {
                      code: 'INK_SCHEMA_FIELD_MISSING',
                      message: invalidMessage,
                      hint: '修正参数后重试',
                    },
                  }
            }
          }
        }
      } else throw new InkError('INK_PERMISSION_DENIED', `未知权限请求：${method}`)
      this.send({ type: 'permission-result', id, ok: true, value })
    } catch (error) {
      this.send({
        type: 'permission-result',
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  invoke(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
    if (this.info.status !== 'active' || !this.child.connected) {
      return Promise.reject(new InkError('INK_PLUGIN_CRASHED', `插件不可用：${this.info.id}`))
    }
    const id = String(++this.invokeSeq)
    return new Promise<ToolResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingInvokes.delete(id)
        reject(new InkError('INK_PLUGIN_CRASHED', `插件工具调用超时：${name}`))
      }, this.invokeTimeoutMs)
      this.pendingInvokes.set(id, { resolve, reject, timer })
      if (!this.send({ type: 'invoke', id, tool: name, args, ctx })) {
        clearTimeout(timer)
        this.pendingInvokes.delete(id)
        reject(new InkError('INK_PLUGIN_CRASHED', `插件 IPC 已断开：${this.info.id}`))
      }
    })
  }

  async dispose(timeoutMs = 5000): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    if (this.child.connected) {
      try {
        this.send({ type: 'dispose' })
      } catch {
        // 子进程已经断开；直接清理贡献点与待处理调用。
      }
    }
    if (this.child.exitCode === null && this.child.connected) {
      await new Promise<void>((resolve) => {
        let settled = false
        let fallback: ReturnType<typeof setTimeout> | undefined
        const done = (): void => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          if (fallback) clearTimeout(fallback)
          this.child.off('exit', done)
          resolve()
        }
        const timer = setTimeout(() => {
          this.killChild()
          // SIGKILL 后等 exit 确认；极端情况下兜底超时避免卸载永久挂起。
          fallback = setTimeout(done, 500)
        }, timeoutMs)
        this.child.once('exit', done)
      })
    } else {
      this.killChild()
    }
    this.cleanupContributions()
    for (const pending of this.pendingInvokes.values()) {
      clearTimeout(pending.timer)
      pending.reject(new InkError('INK_PLUGIN_CRASHED', '插件已卸载'))
    }
    this.pendingInvokes.clear()
  }
}

/**
 * 插件沙箱只继承运行必需的环境变量。
 *
 * 直接展开 process.env 会把宿主可能存在的 API Key、代理凭据等交给第三方
 * 插件代码，违反“密钥不出主进程”的边界。权限调用必须走 ctx.net/ctx.secrets。
 */
function sandboxEnvironment(): NodeJS.ProcessEnv {
  const keys = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'HOMEDRIVE',
    'HOMEPATH',
    'APPDATA',
    'LOCALAPPDATA',
    'TMPDIR',
    'TMP',
    'TEMP',
    'SystemRoot',
    'ComSpec',
    'PATHEXT',
    'LANG',
    'LC_ALL',
    'SHELL',
  ]
  const env: NodeJS.ProcessEnv = { INKCUBE_SANDBOX: '1' }
  for (const key of keys) {
    const value = process.env[key]
    if (value !== undefined) env[key] = value
  }
  if (process.versions.electron) env['ELECTRON_RUN_AS_NODE'] = '1'
  return env
}
