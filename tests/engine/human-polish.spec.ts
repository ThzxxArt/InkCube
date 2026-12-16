import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { auditHumanTexture } from '@inkcube/rules'
import {
  applyHumanPolishEdits,
  ChapterStageService,
  MAX_HUMAN_POLISH_EDITS,
  parseHumanPolishPayload,
  summarizeHumanTextureAudit,
  validateHumanPolishEdits,
  WorkspaceService,
  type StageModel,
} from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const TITLE = '# 第1章 雾\n\n'
const AI_TEXT =
  TITLE +
  '雾把码头吃掉了。对于他来说，这个决定使得他心中涌起一股难以言喻的情绪。与此同时，他缓缓抬头，淡淡看了一眼账本。\n\n' +
  '他不知道的是，多年以后，沈砚会想起这只旧船票。不是他不想说，而是他不能说。只见老刁站在门口，嘴角微扬。\n\n' +
  '账本最后一页写着沈砚自己的名字。'

function setup(text = AI_TEXT) {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  const project = service.create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 10,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
  service.saveDraft(root, 1, text)
  service.saveChapterPlan(root, 1, {
    title: '雾',
    pov: '沈砚',
    goal: '找到账本',
    obstacle: '管事阻拦',
    hook: '账本最后',
    beats: [
      { goal: '目标一', obstacle: '盘查', turn: '掩护' },
      { goal: '目标二', obstacle: '管事', turn: '引开' },
      { goal: '目标三', obstacle: '对峙', turn: '断电' },
      { goal: '目标四', obstacle: '账本', turn: '拿到' },
      { goal: '目标五', obstacle: '雾', turn: '离开' },
    ],
  })
  return { service, root, project }
}

describe('去 AI 味精修纯函数', () => {
  it('解析合法 JSON；结构错误抛可修复的 schema 错误', () => {
    expect(
      parseHumanPolishPayload(
        JSON.stringify({
          edits: [
            {
              category: 'ai-cliche',
              before: '心中涌起',
              after: '手停在半空',
              reason: '把情绪落到动作上',
            },
          ],
        }),
      ),
    ).toEqual([
      {
        before: '心中涌起',
        after: '手停在半空',
        category: 'ai-cliche',
        reason: '把情绪落到动作上',
      },
    ])
    expect(() => parseHumanPolishPayload('[]')).toThrow(InkError)
    expect(() => parseHumanPolishPayload('{"edits":{}}')).toThrow('缺 edits 数组')
    expect(() => parseHumanPolishPayload('{"edits":[1]}')).toThrow('必须是对象')
    expect(() => parseHumanPolishPayload('{"edits":[{"before":1,"after":"x"}]}')).toThrow(
      '必须包含 before/after 字符串',
    )
    expect(() =>
      parseHumanPolishPayload(
        JSON.stringify({ edits: Array.from({ length: 51 }, () => ({ before: 'a', after: 'b' })) }),
      ),
    ).toThrow('50 条上限')
  })

  it('逐字校验：找不到、重复、过短、无变化、标题与重叠都拒绝，合法项按正文顺序编号', () => {
    const body = `${TITLE}沈砚缓缓抬头。沈砚缓缓抬头。老刁站在门口。账本在桌上。\n\n尾巴。`
    const result = validateHumanPolishEdits(body, [
      { before: '', after: 'x' },
      { before: 'a', after: 'b' },
      { before: '老刁站在门口。', after: '老刁站在门口。' },
      { before: '不存在的句子', after: '改写' },
      { before: '沈砚缓缓抬头。', after: '沈砚抬头。' },
      { before: '账本在桌上。', after: '账本压在桌角。', category: 'abstract', reason: '具体化' },
      { before: '在桌上。', after: '在桌角。' },
      { before: '# 第1章 雾', after: '第1章 雾' },
      { before: '尾巴。', after: '# 新标题\n正文' },
      { before: '老刁站在门口。', after: '老刁堵在门口。', category: 'bad-category' },
    ])
    expect(result.edits.map((edit) => edit.after)).toEqual(['老刁堵在门口。', '账本压在桌角。'])
    expect(result.edits[0]?.id).toBe('edit-1')
    expect(result.edits[0]?.category).toBe('other')
    expect(result.edits[1]?.category).toBe('abstract')
    expect(result.edits[0]?.reason).toBe('调整表达，使语义更具体自然。')
    expect(result.rejected.map((item) => item.reason)).toEqual(
      expect.arrayContaining([
        '修改前/后文本不能为空',
        '定位文本过短，无法安全定位',
        '修改前后相同，未产生变化',
        '原文未在正文中逐字出现',
        '原文出现多次，需要包含更长上下文才能唯一定位',
        '定点修改不得改动章节标题',
        '定点修改不得新增或改写章节标题',
      ]),
    )
    expect(result.rejected.some((item) => item.reason.includes('重叠'))).toBe(true)
  })

  it('超过 maxEdits 的条目与单条超长都被拒绝', () => {
    const body = `${TITLE}第一句。第二句。第三句。第四句。`
    const result = validateHumanPolishEdits(
      body,
      [
        { before: '第一句。', after: '第一句话。' },
        { before: '第二句。', after: '第二句话。' },
        { before: '第三句。', after: 'x'.repeat(4001) },
        { before: '第四句。', after: '第四句话。' },
      ],
      { maxEdits: 2 },
    )
    expect(result.edits).toHaveLength(2)
    expect(result.rejected.map((item) => item.reason)).toEqual(
      expect.arrayContaining(['单条修改超过 4000 字上限', '超过单次最多 2 处修改上限']),
    )
  })

  it('应用多条修改时按正文位置拼接，保留未修改段落与标题', () => {
    const body = `${TITLE}第一步。第二步。第三步。`
    const applied = applyHumanPolishEdits(body, [
      { before: '第三步。', after: '第三改。' },
      { before: '第一步。', after: '第一改。' },
    ])
    expect(applied.applied).toBe(2)
    expect(applied.rejected).toEqual([])
    expect(applied.text).toBe(`${TITLE}第一改。第二步。第三改。`)
    const noop = applyHumanPolishEdits(body, [{ before: '不存在', after: 'x' }])
    expect(noop.applied).toBe(0)
    expect(noop.text).toBe(body)
    expect(noop.rejected).toHaveLength(1)
  })

  it('摘要保留体检核心数字并四舍五入', () => {
    const summary = summarizeHumanTextureAudit(auditHumanTexture(AI_TEXT))
    expect(summary.chars).toBeGreaterThan(50)
    expect(summary.translationese).toBeGreaterThan(0)
    expect(summary.weakModifierDensity).toBeGreaterThan(0)
    expect(summary.shortSentenceRatio).toBeGreaterThanOrEqual(0)
    expect(summary.signals.length).toBeGreaterThan(0)
  })
})

describe('ChapterStageService 定点去 AI 味精修', () => {
  it('生成逐字修改对：humanizer 提示词包含体检/正文/账本与 preservation-first 规程', async () => {
    const { service, root, project } = setup()
    const captured: Array<{ purpose: string; system: string; prompt: string }> = []
    const model: StageModel = {
      async complete(input) {
        captured.push(input)
        return {
          text: JSON.stringify({
            edits: [
              {
                category: 'ai-cliche',
                before: '心中涌起一股难以言喻的情绪',
                after: '把手里的账本攥紧',
                reason: '把空泛情绪落到动作上',
              },
              {
                category: 'omniscient',
                before: '他不知道的是，多年以后，沈砚会想起这只旧船票。',
                after: '沈砚把旧船票翻过来，背面沾着白灰。',
                reason: '删掉上帝视角预告，保留已有物件',
              },
              {
                category: 'ai-cliche',
                before: '正文里根本没有这句',
                after: '改写',
                reason: '故意无效',
              },
            ],
          }),
          costCents: 7,
        }
      },
    }
    const report = await new ChapterStageService(service).suggestHumanPolish(
      root,
      project,
      1,
      model,
    )
    const request = captured[0]
    expect(request?.purpose).toBe('polish')
    expect(request?.system).toContain('人味编辑')
    expect(request?.system).toContain('定点去 AI 味精修规程（preservation-first）')
    expect(request?.system).toContain('删除测试')
    expect(request?.system).toContain('短句是工具，不是默认')
    expect(request?.system).toContain('不得为了“更像人”编造原文没有的道具')
    expect(request?.system).toContain('N-37')
    expect(request?.prompt).toContain('### human_texture_audit')
    expect(request?.prompt).toContain('### current_text')
    expect(request?.prompt).toContain('### ledger')
    expect(request?.prompt).toContain('### chapter_plan')
    expect(report.costCents).toBe(7)
    expect(report.edits).toHaveLength(2)
    expect(report.rejected).toHaveLength(1)
    expect(report.rejected[0]?.reason).toContain('未在正文中逐字出现')
    expect(report.text).not.toContain('心中涌起')
    expect(report.text).not.toContain('他不知道的是')
    expect(report.before.aiCliche).toBeGreaterThan(report.after.aiCliche)
    expect(report.before.translationese).toBeGreaterThanOrEqual(report.after.translationese)
  })

  it('结构损坏时触发一次 JSON 修复并把成本累加', async () => {
    const { service, root, project } = setup()
    let calls = 0
    const model: StageModel = {
      async complete(input) {
        calls += 1
        if (calls === 1) return { text: '这不是 JSON', costCents: 2 }
        expect(input.prompt).toContain('结构化输出修复')
        return {
          text: JSON.stringify({
            edits: [
              {
                category: 'translationese',
                before: '对于他来说，这个决定使得他心中涌起一股难以言喻的情绪。',
                after: '他合上账本，没再解释。',
                reason: '去掉翻译腔结构',
              },
            ],
          }),
          costCents: 3,
        }
      },
    }
    const report = await new ChapterStageService(service).suggestHumanPolish(
      root,
      project,
      1,
      model,
    )
    expect(calls).toBe(2)
    expect(report.costCents).toBe(5)
    expect(report.edits).toHaveLength(1)
  })

  it('应用勾选修改后写入 revision 并推进 P5；失效修改返回 rejected 不改正文', async () => {
    const { service, root } = setup()
    const stages = new ChapterStageService(service)
    const beforeRevisions = service.revisions(root, 1).length
    const result = await stages.applyHumanPolish(root, 1, [
      {
        id: 'edit-1',
        category: 'ai-cliche',
        before: '心中涌起一股难以言喻的情绪',
        after: '把手里的账本攥紧',
        reason: '把情绪落到动作',
      },
    ])
    expect(result.applied).toBe(1)
    expect(result.rejected).toEqual([])
    expect(result.text).not.toContain('心中涌起')
    expect(result.snapshot.text).toBe(result.text)
    expect(service.pipelineStatus(root, 1).stage).toBe('P5')
    expect(service.revisions(root, 1).length).toBe(beforeRevisions + 1)
    expect(service.revisionRoundStats(root, 1).manual).toBe(1)

    const stale = await stages.applyHumanPolish(root, 1, [
      {
        id: 'edit-old',
        category: 'ai-cliche',
        before: '心中涌起一股难以言喻的情绪',
        after: '已经不存在',
        reason: '旧修改',
      },
    ])
    expect(stale.applied).toBe(0)
    expect(stale.rejected).toHaveLength(1)
    expect(stale.text).toBe(result.text)
  })

  it('空章节与已归档章拒绝生成/应用；已归档章必须重开', async () => {
    const { service, root, project } = setup()
    const stages = new ChapterStageService(service)
    const model: StageModel = {
      async complete() {
        return { text: '{"edits":[]}', costCents: 1 }
      },
    }
    await expect(stages.suggestHumanPolish(root, project, 2, model)).rejects.toThrow(
      '空章节无法做去 AI 味精修',
    )
    await expect(stages.applyHumanPolish(root, 2, [])).rejects.toThrow('空章节无法应用去 AI 味精修')
    service.markStage(root, 1, 'done')
    await expect(stages.suggestHumanPolish(root, project, 1, model)).rejects.toThrow('已归档章只读')
    await expect(stages.applyHumanPolish(root, 1, [])).rejects.toThrow('已归档章只读')
    expect(MAX_HUMAN_POLISH_EDITS).toBe(12)
  })
})
