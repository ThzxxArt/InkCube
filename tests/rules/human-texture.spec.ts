import { describe, expect, it } from 'vitest'
import {
  auditHumanTexture,
  detectAll,
  formatHumanTextureAudit,
  hasHumanTextureRisk,
} from '@inkcube/rules'

const title = '# 第1章 测试\n\n'

describe('人味体检', () => {
  it('识别翻译腔结构，而不是只匹配单个词', () => {
    const audit = auditHumanTexture(
      '对于他来说，这个决定使得他进行了一个多余的动作。与此同时，当雨停下来的时候，他还在原地。',
    )
    expect(audit.counts.translationese).toBeGreaterThanOrEqual(4)
    expect(audit.hits.some((hit) => hit.kind === 'translationese')).toBe(true)
    expect(audit.hits.some((hit) => hit.label === '对于……来说')).toBe(true)
  })

  it('正常中文“对于这件事”不误判为翻译腔', () => {
    const audit = auditHumanTexture('对于这件事，他没有多说。他把伞靠在门边，抖了抖袖口的水。')
    expect(audit.counts.translationese).toBe(0)
    expect(hasHumanTextureRisk('对于这件事，他没有多说。他把伞靠在门边。')).toBe(false)
  })

  it('识别 AI/文青套话与空泛大词', () => {
    const audit = auditHumanTexture(
      '他心中涌起一股难以言喻的情绪，五味杂陈，仿佛命运的齿轮开始转动。那一刻，他站在灵魂深处，看见了时代的洪流。',
    )
    expect(audit.counts.aiCliche).toBeGreaterThanOrEqual(3)
    expect(audit.counts.abstract).toBeGreaterThanOrEqual(3)
    expect(audit.abstractDensity).toBeGreaterThan(6)
    expect(hasHumanTextureRisk(audit.hits.map((hit) => hit.quote).join(''))).toBe(true)
  })

  it('句长过于均匀会给出提示，而不是直接判错', () => {
    const audit = auditHumanTexture(
      '他走进门。他坐下。他喝水。他看表。他起身。他出门。他点烟。他回头。他皱眉。他叹气。',
    )
    expect(audit.sentenceLengthCv).toBeLessThan(0.22)
    expect(audit.signals.some((signal) => signal.includes('句长过于均匀'))).toBe(true)
  })

  it('对白偏长偏完整时提示生活毛边不足', () => {
    const audit = auditHumanTexture(
      title +
        '“我认为我们应该先确认账本上的名字，然后再决定下一步的行动方向。”沈砚认真地说道。\n\n' +
        '“我同意你的判断，但我们还需要考虑老刁可能设置的障碍和仓库里的线索。”阿棠冷静地回答道。\n\n' +
        '“那么我们就按照这个计划执行，先去找老刁确认昨晚的值班记录。”沈砚点了点头。',
    )
    expect(audit.dialogueRatio).toBeGreaterThan(0.08)
    expect(audit.shortDialogueRatio).toBeLessThan(0.12)
    expect(audit.signals.some((signal) => signal.includes('对白偏长'))).toBe(true)
  })

  it('识别解释性总结、对比句式、破折号与连续“了”结尾', () => {
    const audit = auditHumanTexture(
      '这意味着一切都结束了。换句话说，他不再是原来的他。他走了。她笑了。灯灭了。门开了。' +
        '不是他不想说，而是他不能说。——这件事——还有那件事——都没有答案。——他——也——不再问。',
    )
    expect(audit.counts.summary).toBeGreaterThanOrEqual(2)
    expect(audit.counts.contrast).toBe(1)
    expect(audit.counts.emDash).toBe(6)
    expect(audit.counts.leEndingStreak).toBeGreaterThanOrEqual(4)
    expect(audit.signals.some((signal) => signal.includes('破折号'))).toBe(true)
    expect(audit.signals.some((signal) => signal.includes('“了”结尾'))).toBe(true)
  })

  it('没有对白时不强行提示生活毛边，正常文本不硬找问题', () => {
    const noDialogue = auditHumanTexture(
      '他沿着楼道往上走，声控灯一层层亮起来。他在门口站了一会儿，摸出钥匙，又放回口袋。',
    )
    expect(noDialogue.dialogueRatio).toBe(0)
    expect(noDialogue.signals.some((signal) => signal.includes('几乎无对白'))).toBe(false)
    const formatted = formatHumanTextureAudit(noDialogue)
    expect(formatted).toContain('未发现明显人味风险信号')
  })

  it('长段无对白会提示人物关系可能显空', () => {
    const audit = auditHumanTexture('他沿着楼道往上走，声控灯一层层亮起来。'.repeat(60))
    expect(audit.chars).toBeGreaterThan(800)
    expect(audit.dialogueRatio).toBe(0)
    expect(audit.signals.some((signal) => signal.includes('几乎无对白'))).toBe(true)
  })

  it('体检文本会分组展示空泛大词、解释性总结与对比句式', () => {
    const formatted = formatHumanTextureAudit(
      auditHumanTexture('命运与灵魂在深渊里。这意味着一切结束了。不是他不想说，而是他不能说。'),
    )
    expect(formatted).toContain('空泛大词：')
    expect(formatted).toContain('解释性总结：')
    expect(formatted).toContain('解释句式：')
  })

  it('对话内的破折号与“不是……而是……”不计入叙述层', () => {
    const audit = auditHumanTexture('“不是我不想说——而是不能说。”他说。\n\n他走了。')
    expect(audit.counts.contrast).toBe(0)
    expect(audit.counts.emDash).toBe(0)
  })

  it('比喻密度偏高时提示，但不是硬性判错', () => {
    const audit = auditHumanTexture(
      '雾像一块湿布，灯像一只旧眼睛，铁链声像有人在数数。他站在码头上，风像刀子。',
    )
    expect(audit.metaphorDensity).toBeGreaterThan(8)
    expect(audit.signals.some((signal) => signal.includes('比喻标记'))).toBe(true)
  })

  it('体检文本明确不是门控结论，提醒不要机械删除', () => {
    const text = formatHumanTextureAudit(auditHumanTexture('他心中涌起一股难以言喻的情绪。'))
    expect(text).toContain('只作参考，不是门控结论')
    expect(text).toContain('不要机械删除比喻、短句、口语和方言')
    expect(text).toContain('AI/文青套话')
    expect(text).toContain('空泛大词')
  })

  it('识别弱化副词、上帝视角预告与三连排比，并在体检文本中分组展示', () => {
    const audit = auditHumanTexture(
      '她缓缓抬头，淡淡看了一眼账本。他微微一笑，轻轻合上门。多年以后，沈砚才明白这一天。殊不知，账本早已被人换过。他不知道的是，门外还有人。她是船工，是账房，更是守夜人。',
    )
    expect(audit.counts.weakModifier).toBe(4)
    expect(audit.weakModifierDensity).toBeGreaterThan(3)
    expect(audit.counts.omniscient).toBeGreaterThanOrEqual(3)
    expect(audit.counts.parallel).toBeGreaterThanOrEqual(1)
    expect(audit.signals.some((signal) => signal.includes('弱化副词'))).toBe(true)
    expect(audit.signals.some((signal) => signal.includes('上帝视角'))).toBe(true)
    expect(audit.signals.some((signal) => signal.includes('三连排比'))).toBe(true)
    const formatted = formatHumanTextureAudit(audit)
    expect(formatted).toContain('弱化副词：')
    expect(formatted).toContain('上帝视角/预告：')
    expect(formatted).toContain('三连排比/递进堆叠：')
  })

  it('对话内的弱化副词不计入叙述层体检', () => {
    const audit = auditHumanTexture('“我淡淡说了一句。”他说。\n\n“你缓缓走吧。”她答。')
    expect(audit.counts.weakModifier).toBe(0)
    expect(audit.signals.some((signal) => signal.includes('弱化副词'))).toBe(false)
  })

  it('短句默认化与单句成段过于整齐时提示电报体/段落均匀，但不作为门控分数', () => {
    const telegraph = auditHumanTexture(
      '他进门。他坐下。他喝水。他起身。他出门。他点烟。他回头。他皱眉。他叹气。他走开。',
    )
    expect(telegraph.narrationSentenceCount).toBe(10)
    expect(telegraph.shortSentenceRatio).toBe(1)
    expect(telegraph.shortSentenceRun).toBe(10)
    expect(telegraph.signals.some((signal) => signal.includes('电报体'))).toBe(true)
    const uniform = auditHumanTexture(
      Array.from(
        { length: 8 },
        (_, index) => `沈砚沿着潮湿的石阶慢慢走向第七码头，数到第${index + 1}盏灯时停下。`,
      ).join('\n\n'),
    )
    expect(uniform.paragraphLengthCv).toBeLessThan(0.25)
    expect(uniform.singleSentenceParagraphRatio).toBe(1)
    expect(uniform.signals.some((signal) => signal.includes('段落过于均匀'))).toBe(true)
    expect(uniform.signals.some((signal) => signal.includes('单句成段'))).toBe(true)
    const formatted = formatHumanTextureAudit(telegraph)
    expect(formatted).toContain('句法节奏：叙述层短句')
    expect(formatted).toContain('短句默认化的电报体')
    expect(formatted).toContain('不得为了显得像人而添加原文没有的道具')
  })

  it('机检 R-L-13 使用结构模式，正常短句不命中', () => {
    const bad = new Set(
      detectAll(`${title}对于他来说，这个决定使得他进行了一个多余的动作。`).map(
        (finding) => finding.code,
      ),
    )
    expect(bad.has('R-L-13')).toBe(true)
    const good = new Set(
      detectAll(`${title}对于这件事，他没有多说。他把伞靠在门边。`).map((finding) => finding.code),
    )
    expect(good.has('R-L-13')).toBe(false)
  })
})
