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

  it('resolveAnchor 空引文、非法偏移与同段重复引文就近匹配', () => {
    const duplicateText = '# 第1章\n\n雾里有一盏灯。雾里有一盏灯。'
    const base = createAnchor(duplicateText, '雾里有一盏灯')!
    // 偏移指向第二次出现，重解析时必须仍然高亮第二次。
    const secondStart = duplicateText.lastIndexOf('雾里有一盏灯')
    const paragraphStart = duplicateText.indexOf('雾里有一盏灯')
    const second = resolveAnchor(duplicateText, {
      ...base,
      offsetFrom: secondStart - paragraphStart,
      offsetTo: secondStart - paragraphStart + '雾里有一盏灯'.length,
    })
    expect(second.valid).toBe(true)
    expect(second.start).toBe(secondStart)
    // 偏移不再是整数时退回首处匹配。
    const badOffset = resolveAnchor(duplicateText, {
      ...base,
      offsetFrom: 0.5,
      offsetTo: 1.5,
    })
    expect(badOffset).toMatchObject({ valid: true, start: duplicateText.indexOf('雾里有一盏灯') })
    // 同段找不到但全文其他段存在时标记位移并重定位。
    const relocatedText = '# 第1章\n\n另一段文字\n\n雾里有一盏灯。'
    const relocated = resolveAnchor(relocatedText, {
      paragraph: 1,
      offsetFrom: 2,
      offsetTo: 9,
      quote: '雾里有一盏灯',
    })
    expect(relocated).toMatchObject({
      valid: false,
      start: relocatedText.indexOf('雾里有一盏灯'),
      paragraph: 2,
    })
    // 空引文与完全不存在的段落都返回无效。
    expect(resolveAnchor(duplicateText, { ...base, quote: '' })).toEqual({
      start: -1,
      end: -1,
      valid: false,
      paragraph: base.paragraph,
    })
    expect(resolveAnchor(duplicateText, { ...base, paragraph: 99, quote: '不存在' })).toEqual({
      start: -1,
      end: -1,
      valid: false,
      paragraph: 99,
    })
  })

  it('段落切分容忍 CRLF 与含空白空行', () => {
    expect(splitParagraphTexts('第一段\r\n \t\r\n第二段\n\n \n第三段')).toEqual([
      '第一段',
      '第二段',
      '第三段',
    ])
  })

  it('段落 diff 处理尾部增删与空段落', () => {
    const hunks = diffParagraphs('甲\n\n乙\n\n丙', '甲\n\n乙')
    expect(
      applyParagraphHunks(
        hunks,
        hunks.map(() => false),
      ),
    ).toBe('甲\n\n乙\n\n丙')
    expect(
      applyParagraphHunks(
        hunks,
        hunks.map(() => true),
      ),
    ).toBe('甲\n\n乙')
    const inserted = diffParagraphs('甲', '甲\n\n乙')
    expect(
      applyParagraphHunks(
        inserted,
        inserted.map(() => true),
      ),
    ).toBe('甲\n\n乙')
    expect(diffParagraphs('', '').every((hunk) => !hunk.changed)).toBe(true)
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

  it('空 hunks、无 token 的旧结构与非法段落号都能安全降级', () => {
    expect(applyParagraphHunks([], [])).toBe('')
    const legacy = { before: ['甲'], after: ['乙'], changed: true }
    expect(applyParagraphHunks([legacy], [false])).toBe('甲')
    expect(applyParagraphHunks([legacy], [true])).toBe('乙')
    const dup = '重复句。\n\n中间。\n\n重复句。'
    const base = { paragraph: 1, offsetFrom: 0, offsetTo: 3, quote: '重复句' }
    // 同段偏移不匹配时按最近出现位置选；跨段同分时优先原顺序第一处。
    expect(resolveAnchor(dup, base)).toMatchObject({ valid: false, paragraph: 0 })
    const multiple = '重复句。\n\n重复句。\n\n重复句。'
    expect(
      resolveAnchor(multiple, { paragraph: 1, offsetFrom: 0, offsetTo: 3, quote: '重复句' }),
    ).toMatchObject({ valid: true, paragraph: 1 })
    const later = '开头。\n\n重复句。\n\n重复句。'
    expect(
      resolveAnchor(later, { paragraph: 0, offsetFrom: 0, offsetTo: 3, quote: '重复句' }),
    ).toMatchObject({ valid: false, paragraph: 1 })
    expect(
      resolveAnchor(multiple, {
        paragraph: Number.NaN,
        offsetFrom: Number.NaN,
        offsetTo: Number.NaN,
        quote: '重复句',
      }),
    ).toMatchObject({ valid: false, paragraph: 0 })
  })

  it('CRLF 大文本与尾随空格在段落 diff/部分接受中不丢失', () => {
    const paragraphs = Array.from({ length: 20 }, (_, index) => `第${index}段${'雾'.repeat(400)}`)
    const before = paragraphs.join('\r\n\r\n')
    const after = paragraphs
      .map((paragraph, index) => (index === 10 ? `${paragraph}改写` : paragraph))
      .join('\r\n\r\n')
    const ops = diffText(before, after)
    expect(applyDiff(before, ops)).toBe(after)

    const spacedBefore = '甲  \r\n\r\n乙'
    const spacedAfter = '甲  \r\n\r\n乙改'
    const spacedHunks = diffParagraphs(spacedBefore, spacedAfter)
    expect(
      applyParagraphHunks(
        spacedHunks,
        spacedHunks.map((hunk) => hunk.changed),
      ),
    ).toBe(spacedAfter)
  })
})
