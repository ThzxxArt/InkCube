import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  ProjectOperationLocks,
  allowsDraftSaveWhileActive,
} from '../../apps/desktop/src/main/operation-locks.js'

describe('项目级写锁', () => {
  it('同一项目互斥，不同项目并行', () => {
    const locks = new ProjectOperationLocks()
    locks.begin('a', 'chapter', { key: 'chapter:a:1', chapterNo: 1 })
    expect(() => locks.begin('a', 'stage', { key: 'chapter:a:1', chapterNo: 1 })).toThrow(InkError)
    expect(() => locks.begin('a', 'stage', { key: 'chapter:a:1', chapterNo: 1 })).toThrow(
      /章节生成/,
    )
    expect(locks.isBusy('a')).toBe(true)
    expect(locks.isBusy('b')).toBe(false)
    expect(locks.get('a')).toMatchObject({ key: 'chapter:a:1', chapterNo: 1, kind: 'chapter' })

    locks.begin('b', 'stage', { key: 'chapter:b:2', chapterNo: 2 })
    expect(locks.anyBusy()).toBe(true)
    expect(locks.entries()).toHaveLength(2)

    expect(locks.end('a', 'chapter')).toBe(true)
    expect(locks.end('a', 'chapter')).toBe(false)
    expect(locks.isBusy('a')).toBe(false)
    locks.begin('a', 'blueprint', { key: 'blueprint:a', chapterNo: 1 })
    expect(locks.get('a')?.kind).toBe('blueprint')
    expect(locks.end('a', 'stage')).toBe(false)
    expect(locks.get('a')?.kind).toBe('blueprint')
    expect(locks.end('a', 'blueprint')).toBe(true)
    expect(locks.anyBusy()).toBe(true)
    locks.clear()
    expect(locks.anyBusy()).toBe(false)
  })

  it('单章任务期间允许保存其他章节草稿，夜航/蓝图期间不允许', () => {
    const chapter = {
      kind: 'chapter' as const,
      label: '章节生成',
      key: 'chapter:a:1',
      chapterNo: 1,
      startedAt: Date.now(),
    }
    expect(allowsDraftSaveWhileActive(undefined, 1)).toBe(true)
    expect(allowsDraftSaveWhileActive(chapter, 1)).toBe(false)
    expect(allowsDraftSaveWhileActive(chapter, 2)).toBe(true)
    expect(allowsDraftSaveWhileActive({ ...chapter, kind: 'nightrun' }, 2)).toBe(false)
    expect(allowsDraftSaveWhileActive({ ...chapter, kind: 'blueprint' }, 2)).toBe(false)
    expect(allowsDraftSaveWhileActive({ ...chapter, chapterNo: undefined }, 2)).toBe(false)
    expect(allowsDraftSaveWhileActive(chapter, undefined)).toBe(false)
  })
})
