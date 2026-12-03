import { Context } from '@deepseek-ai/cordis'
import type { Fiber } from '@deepseek-ai/cordis'
import pino from 'pino'
import type { Logger } from 'pino'

export interface KernelPlugin {
  name: string
  apply(ctx: Context): void | Promise<void>
}

export interface InkKernelOptions {
  logLevel?: string
}

/**
 * Cordis 根 Context 的最小宿主。
 *
 * 真正的 YAML loader / 权限仲裁 / 沙箱进程在 M0 接入；
 * 这里先固定「所有注册都是 effect、卸载逆序回滚」的生命周期契约。
 */
export class InkKernel {
  readonly ctx: Context
  readonly logger: Logger
  private readonly fibers: Fiber[] = []

  constructor(options: InkKernelOptions = {}) {
    this.ctx = new Context()
    this.logger = pino({
      level: options.logLevel ?? 'info',
      base: { app: 'inkcube' },
    })
  }

  async load(plugin: KernelPlugin): Promise<void> {
    this.logger.info({ plugin: plugin.name }, 'loading plugin')
    const fiber = await this.ctx.plugin({
      name: plugin.name,
      apply: plugin.apply,
    })
    this.fibers.push(fiber)
  }

  async dispose(): Promise<void> {
    for (const fiber of [...this.fibers].reverse()) {
      await fiber.dispose()
    }
    this.fibers.length = 0
  }
}

export function createKernel(options: InkKernelOptions = {}): InkKernel {
  return new InkKernel(options)
}

export function createLogger(level = 'info'): Logger {
  return pino({ level, base: { app: 'inkcube' } })
}
