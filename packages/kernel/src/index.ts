import { Context } from '@deepseek-ai/cordis'
import pino from 'pino'
import type { Logger } from 'pino'
import type { PluginRuntimeInfo } from '@inkcube/contract'
import { PluginLoader } from './loader.js'
import { ContributionRegistry } from './registry.js'
import type { AuditSink, SecretStore } from './permissions.js'

export * from './manifest.js'
export * from './immutable.js'
export * from './permissions.js'
export * from './config.js'
export * from './models.js'
export * from './secrets.js'
export * from './registry.js'
export * from './runtime.js'
export * from './loader.js'
export * from './sandbox/host.js'
export * from './sandbox/context.js'
export * from './sandbox/protocol.js'

export { Context } from '@deepseek-ai/cordis'
export type { PluginContext } from '@inkcube/sdk'

export interface InkKernelOptions {
  projectRoot: string
  pluginRoot?: string
  hostVersion?: string
  logLevel?: string
  audit?: AuditSink
  secrets?: SecretStore
  /** 沙箱运行中崩溃/致命错误时回调；宿主用它实时更新插件台。 */
  onPluginStatus?: (info: PluginRuntimeInfo) => void
}

export class InkKernel {
  readonly ctx: Context
  readonly logger: Logger
  readonly registry: ContributionRegistry
  readonly loader: PluginLoader

  constructor(options: InkKernelOptions) {
    this.ctx = new Context()
    this.logger = pino({ level: options.logLevel ?? 'info', base: { app: 'inkcube' } })
    this.registry = new ContributionRegistry()
    this.loader = new PluginLoader({
      cordis: this.ctx,
      projectRoot: options.projectRoot,
      pluginRoot: options.pluginRoot,
      hostVersion: options.hostVersion ?? '0.1.0',
      logger: this.logger,
      audit: options.audit,
      secrets: options.secrets,
      registry: this.registry,
      onPluginStatus: options.onPluginStatus,
    })
  }

  async dispose(): Promise<void> {
    await this.loader.disposeAll()
    this.registry.disposeAll()
  }
}

export function createKernel(options: InkKernelOptions): InkKernel {
  return new InkKernel(options)
}

export function createLogger(level = 'info'): Logger {
  return pino({ level, base: { app: 'inkcube' } })
}
