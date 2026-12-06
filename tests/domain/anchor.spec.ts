import { describe, expect, it } from 'vitest'
import {
  applyDiff,
  applyParagraphHunks,
  createAnchor,
  diffParagraphs,
  diffText,
  resolveAnchor,
  splitParagraphTexts,
} from '@inkcube/domain'

const text = '# 第1章 雾\n\n雾把码头吃掉了。\n\n沈砚往前走。'

describe('text anchors', () => {
  it('创建锚点并解析到精确偏移', () => {
    const anchor = createAnchor(text, '雾把码头吃掉了')
    expect(anchor).toMatchObject({ paragraph: 1, offsetFrom: 0, quote: '雾把码头吃掉了' })
    const resolved = resolveAnchor(text, anchor!)
    expect(resolved.valid).toBe(true)
    expect(text.slice(resolved.start, resolved.end)).toBe('雾把码头吃掉了')
  })

  it('正文变更后锚点位移标记为 invalid', () => {
    const anchor = createAnchor(text, '沈砚往前走')!
    const changed = `# 第1章 雾\n\n新增一段。\n\n${text.split('\n\n').slice(1).join('\n\n')}`
    const resolved = resolveAnchor(changed, anchor)
    expect(resolved.valid).toBe(false)
    expect(resolved.start).toBe(changed.indexOf('沈砚往前走'))
  })

  it('引文丢失返回 -1', () => {
    const anchor = createAnchor(text, '沈砚往前走')!
    const resolved = resolveAnchor('# 第1章\n\n完全不同的正文。', anchor)
    expect(resolved.valid).toBe(false)
    expect(resolved.start).toBe(-1)
    expect(createAnchor(text, '不存在')).toBeNull()
    expect(createAnchor(text, '')).toBeNull()
  })

  it('段落提示、错误段落号与全局重定位', () => {
    expect(createAnchor(text, '雾把码头吃掉了', 1)).not.toBeNull()
    expect(createAnchor(text, '雾把码头吃掉了', 0)).toBeNull()
    const anchor = createAnchor(text, '沈砚往前走')!
    const moved = `# 第1章 雾\n\n新增一段。\n\n${text.split('\n\n').slice(1).join('\n\n')}`
    expect(resolveAnchor(moved, { ...anchor, paragraph: 99 })).toMatchObject({
      valid: false,
      start: moved.indexOf('沈砚往前走'),
    })
    expect(resolveAnchor(moved, { ...anchor, quote: '不存在' }).start).toBe(-1)
  })

  it('字符级 diff 与全部接受', () => {
    const ops = diffText('他走进雾里。', '他慢慢走进雾里。')
    expect(ops.some((op) => op.type === 'insert')).toBe(true)
    expect(applyDiff('他走进雾里。', ops)).toBe('他慢慢走进雾里。')
    expect(diffText('', 'abc').map((op) => op.type)).toContain('insert')
    expect(diffText('abc', '').map((op) => op.type)).toContain('delete')
    expect(diffText('abc', 'xbc').map((op) => op.type)).toContain('insert')
    expect(diffText('相同', '相同').every((op) => op.type === 'equal')).toBe(true)
  })

  it('长文本 diff 退化为段落级，不产生平方级内存', () => {
    const paragraphs = Array.from({ length: 80 }, (_, index) => `第${index}段${'雾'.repeat(40)}`)
    const before = paragraphs.join('\n\n')
    const after = paragraphs
      .map((paragraph, index) => (index === 40 ? `${paragraph}改写` : paragraph))
      .join('\n\n')
    const ops = diffText(before, after)
    expect(applyDiff(before, ops)).toBe(after)
  })

  it('段落级建议 diff 支持逐段接受与拒绝', () => {
    const before = '# 标题\n\n第一段\n\n第二段\n\n第三段'
    const after = '# 标题\n\n第一段改\n\n第二段\n\n新增段\n\n第三段'
    expect(splitParagraphTexts(before)).toEqual(['# 标题', '第一段', '第二段', '第三段'])
    const hunks = diffParagraphs(before, after)
    expect(hunks.filter((hunk) => hunk.changed)).toHaveLength(2)
    expect(
      applyParagraphHunks(
        hunks,
        hunks.map(() => true),
      ),
    ).toBe(after)
    expect(
      applyParagraphHunks(
        hunks,
        hunks.map(() => false),
      ),
    ).toBe(before)

    const partial = hunks.map((hunk) => hunk.changed && hunk.after.includes('第一段改'))
    const merged = applyParagraphHunks(hunks, partial)
    expect(merged).toContain('第一段改')
    expect(merged).not.toContain('新增段')
  })
})
