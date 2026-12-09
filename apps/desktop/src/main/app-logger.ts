import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { join } from 'node:path'

export type AppLogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface AppLoggerOptions {
  directory: string
  level?: AppLogLevel
  /** 单个日志文件上限；超过后轮转。默认 2MB。 */
  maxBytes?: number
  /** 保留文件总数（当前文件 + 轮转文件）。默认 3。 */
  keep?: number
}

export interface AppLogFields {
  [key: string]: unknown
}

export interface AppLogger {
  level: AppLogLevel
  readonly filePath: string
  debug(message: string, fields?: AppLogFields): void
  info(message: string, fields?: AppLogFields): void
  warn(message: string, fields?: AppLogFields): void
  error(message: string, fields?: AppLogFields): void
  /** 读取最近 N 行，按时间从旧到新排列。 */
  tail(lines?: number): string[]
}

const LEVEL_VALUE: Record<AppLogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

function isLevel(value: unknown): value is AppLogLevel {
  return value === 'debug' || value === 'info' || value === 'warn' || value === 'error'
}

function normalizeFields(fields?: AppLogFields): Record<string, unknown> {
  if (!fields) return {}
  const output: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(fields)) {
    output[key] = value instanceof Error ? { name: value.name, message: value.message } : value
  }
  return output
}

/**
 * 桌面端常驻日志：JSON Lines、按大小轮转、同步追加。
 *
 * 日志只记录运行元数据（阶段、插件、更新、错误码），不记录正文与密钥。
 * 诊断包会附带最近日志，并在打包前抹去绝对路径与凭据。
 */
export function createAppLogger(options: AppLoggerOptions): AppLogger {
  const maxBytes = Math.max(64 * 1024, options.maxBytes ?? 2_000_000)
  const keep = Math.max(2, Math.floor(options.keep ?? 3))
  const directory = options.directory
  const filePath = join(directory, 'inkcube.log')
  let level: AppLogLevel = options.level ?? 'info'

  try {
    mkdirSync(directory, { recursive: true })
  } catch {
    // 日志目录不可写时退化为空实现，不影响应用启动。
  }

  const rotatedPath = (index: number): string => join(directory, `inkcube.${index}.log`)

  function rotateIfNeeded(): void {
    try {
      if (!existsSync(filePath)) return
      if (statSync(filePath).size < maxBytes) return
      rmSync(rotatedPath(keep - 1), { force: true })
      for (let index = keep - 2; index >= 1; index -= 1) {
        if (!existsSync(rotatedPath(index))) continue
        rmSync(rotatedPath(index + 1), { force: true })
        renameSync(rotatedPath(index), rotatedPath(index + 1))
      }
      rmSync(rotatedPath(1), { force: true })
      renameSync(filePath, rotatedPath(1))
    } catch {
      // 轮转失败时继续尝试追加，避免因单次磁盘错误中断应用。
    }
  }

  function write(entryLevel: AppLogLevel, message: string, fields?: AppLogFields): void {
    if (LEVEL_VALUE[entryLevel] < LEVEL_VALUE[level]) return
    const line = `${JSON.stringify({
      ts: new Date().toISOString(),
      level: entryLevel,
      msg: message,
      ...normalizeFields(fields),
    })}\n`
    try {
      rotateIfNeeded()
      appendFileSync(filePath, line, 'utf8')
    } catch {
      // 写日志失败不影响业务主流程。
    }
  }

  function tail(lines = 200): string[] {
    const limit = Math.max(1, Math.floor(lines))
    const chunks: string[] = []
    try {
      const candidates = [
        ...Array.from({ length: keep - 1 }, (_, index) => rotatedPath(keep - 1 - index)),
        filePath,
      ]
      for (const path of candidates) {
        if (!existsSync(path)) continue
        chunks.push(readFileSync(path, 'utf8'))
      }
    } catch {
      return []
    }
    return chunks.join('').split('\n').filter(Boolean).slice(-limit)
  }

  return {
    get level() {
      return level
    },
    set level(next: AppLogLevel) {
      if (isLevel(next)) level = next
    },
    filePath,
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
    tail,
  }
}
