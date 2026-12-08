import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { ProjectOperationLocks } from '../../apps/desktop/src/main/operation-locks.js'

describe('项目级写锁', () => {
  it('同一项目互斥，不同项目并行', () => {
    const locks = new ProjectOperationLocks()
    locks.begin('a', 'chapter')
    expect(() => locks.begin('a', 'stage')).toThrow(InkError)
    expect(() => locks.begin('a', 'stage')).toThrow(/章节生成/)
    expect(locks.isBusy('a')).toBe(true)
    expect(locks.isBusy('b')).toBe(false)

    locks.begin('b', 'stage')
    expect(locks.anyBusy()).toBe(true)
    expect(locks.entries()).toHaveLength(2)

    locks.end('a', 'chapter')
    expect(locks.isBusy('a')).toBe(false)
    locks.begin('a', 'blueprint')
    expect(locks.get('a')?.kind).toBe('blueprint')
    locks.end('a', 'stage')
    expect(locks.get('a')?.kind).toBe('blueprint')
    locks.end('a', 'blueprint')
    expect(locks.anyBusy()).toBe(true)
    locks.clear()
    expect(locks.anyBusy()).toBe(false)
  })
})
