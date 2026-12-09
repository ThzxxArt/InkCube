import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAppLogger } from '../../apps/desktop/src/main/app-logger.js'

const directories: string[] = []

function tempDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'inkcube-logger-'))
  directories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('app logger', () => {
  it('按级别过滤并写入 JSON Lines', () => {
    const directory = tempDirectory()
    const logger = createAppLogger({ directory, level: 'info' })
    logger.debug('hidden')
    logger.info('started', { version: '0.1.30' })
    logger.warn('slow', { ms: 1200 })
    logger.error('failed', { error: new Error('boom') })
    const lines = readFileSync(logger.filePath, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(3)
    expect(JSON.parse(lines[0]!)).toMatchObject({
      level: 'info',
      msg: 'started',
      version: '0.1.30',
    })
    expect(JSON.parse(lines[2]!)).toMatchObject({
      level: 'error',
      error: { name: 'Error', message: 'boom' },
    })
  })

  it('日志级别可热更新', () => {
    const directory = tempDirectory()
    const logger = createAppLogger({ directory, level: 'error' })
    logger.info('hidden')
    logger.level = 'debug'
    logger.debug('visible')
    expect(logger.tail(10).at(-1)).toContain('"msg":"visible"')
  })

  it('超过大小上限后轮转并保留历史', () => {
    const directory = tempDirectory()
    const logger = createAppLogger({ directory, maxBytes: 64 * 1024, keep: 3 })
    for (let index = 0; index < 2000; index += 1) {
      logger.info('entry', { index, payload: 'x'.repeat(80) })
    }
    expect(existsSync(join(directory, 'inkcube.1.log'))).toBe(true)
    expect(existsSync(join(directory, 'inkcube.2.log'))).toBe(true)
    expect(existsSync(join(directory, 'inkcube.3.log'))).toBe(false)
    const tail = logger.tail(5)
    expect(tail).toHaveLength(5)
    expect(tail.at(-1)).toContain('"index":1999')
  })

  it('tail 按时间顺序返回并支持限制行数', () => {
    const directory = tempDirectory()
    const logger = createAppLogger({ directory, level: 'debug' })
    logger.info('one')
    logger.info('two')
    logger.info('three')
    expect(logger.tail(2).map((line) => JSON.parse(line).msg)).toEqual(['two', 'three'])
    expect(logger.tail(99)).toHaveLength(3)
  })
})
