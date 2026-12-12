import { afterEach, describe, expect, it, vi } from 'vitest'
import { InkError } from '@inkcube/contract'
import { MaterialDraftCache } from '../../apps/desktop/src/main/material-cache.js'
import type { MaterialDraft } from '@inkcube/engine'

function draft(name: string, content: string): MaterialDraft {
  return {
    name,
    kind: 'outline',
    format: 'markdown',
    bytes: content.length,
    chars: content.length,
    tokens: content.length,
    digest: `sha256:${name}`,
    preview: content.slice(0, 10),
    content,
  }
}

describe('开书素材内存缓存', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('返回 token 摘要，保存时可覆盖类型并按 token 去重', () => {
    const cache = new MaterialDraftCache()
    const candidate = cache.put(draft('大纲.md', '第1章 借灯'))
    expect(candidate.name).toBe('大纲.md')
    expect(candidate).not.toHaveProperty('content')
    const drafts = cache.getMany([
      { token: candidate.token, kind: 'setting' },
      { token: candidate.token },
    ])
    expect(drafts).toHaveLength(1)
    expect(drafts[0]?.kind).toBe('setting')
  })

  it('失效 token 给出可行动错误', () => {
    const cache = new MaterialDraftCache()
    expect(() => cache.get('missing')).toThrow(InkError)
  })

  it('discard 后不再能保存', () => {
    const cache = new MaterialDraftCache()
    const candidate = cache.put(draft('设定.md', '雾灯'))
    cache.discard([candidate.token])
    expect(() => cache.getMany([{ token: candidate.token }])).toThrow(/重新选择文件/u)
  })

  it('单批素材总量超过上限时拒绝继续解析', () => {
    const cache = new MaterialDraftCache()
    const huge = draft('超长.md', 'x'.repeat(2_000_000))
    cache.put(huge)
    expect(() => cache.put(draft('再来一份.md', 'y'.repeat(1)))).toThrow(/上限/u)
  })

  it('总条目数达到 20 后拒绝继续解析', () => {
    const cache = new MaterialDraftCache()
    for (let index = 0; index < 20; index += 1) {
      cache.put(draft(`${index}.md`, `内容${index}`))
    }
    expect(() => cache.put(draft('第21份.md', '内容'))).toThrow(/最多选择 20 份/u)
    expect(cache.size).toBe(20)
    cache.clear()
    expect(cache.size).toBe(0)
  })

  it('缓存超过 30 分钟后自动失效', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-12T00:00:00.000Z'))
    const cache = new MaterialDraftCache()
    const candidate = cache.put(draft('设定.md', '雾灯'))
    vi.setSystemTime(new Date('2026-12-12T00:31:00.000Z'))
    expect(cache.size).toBe(0)
    expect(() => cache.get(candidate.token)).toThrow(/重新选择文件/u)
  })
})
