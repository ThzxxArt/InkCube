import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SCORE_DIMENSIONS } from '@inkcube/domain'
import { TraceService, WorkspaceService } from '@inkcube/engine'
import type { InkDatabase } from '@inkcube/store'

const [userData, metaPath] = process.argv.slice(2)
if (!userData || !metaPath) {
  throw new Error('用法：seed.ts <userData> <metaPath>')
}

rmSync(userData, { recursive: true, force: true })
mkdirSync(userData, { recursive: true })
const root = join(userData, 'book')
const service = new WorkspaceService(join(userData, 'shelf.json'), {
  resourcesDir: join(process.cwd(), 'resources'),
})

const QUOTE = '雾把码头吃掉了，连灯都只剩一团黄。'
const hook = '账本最后一页写着他自己的名字。'

function chapterText(chapterNo: number): string {
  return `# 第${chapterNo}章 雾

${QUOTE}

沈砚把鱼筐往上提了提，筐底压着那本账册。他数着自己的脚步，一、二、三，数到第十七步时，管事老刁的影子从雾里浮出来。

沈砚想要找到账本，却听见身后有人喊他。阿棠从雾里走出来，把一张旧船票塞进他手里。

……

管事老刁拦住了路。沈砚必须做出选择，他向前一步，雾更浓了。

${hook}`
}

try {
  const project = service.create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 12,
    wordsMin: 100,
    wordsMax: 3000,
    budgetCents: 3000,
    rootPath: root,
    meta: {
      author: '夜航员',
      tags: ['雾港', '账本', '双时间线'],
      premise: '一个替人跑码头的巡夜人，在账本最后一页看见自己的名字。',
      sellingPoint: '连续反转的港口悬疑 + 账本规则。',
      targetAudience: '男频悬疑读者',
      pov: '第三人称限制视角',
      mainline: '沈砚追查妹妹失踪，逐步发现账本与整座港口的交易。',
      rhythm: '稳健推进，每章至少一次状态变化',
      referenceWorks: ['雾中列车'],
      forbidden: ['不写系统流'],
      updateCadence: '日更 4000 字',
      notes: '所有反转必须有前文物证。',
    },
  })
  service.confirmStyle(root)
  service.saveBlueprintDocument(root, {
    generatedAt: '2026-12-03T09:00:00.000Z',
    logline: '一个巡夜人在账本最后一页看见自己的名字。',
    themes: ['记忆', '身份'],
    worldRules: [
      { title: '雾港潮汐', detail: '雾中视觉半径不超过 5 米。' },
      { title: '账本规则', detail: '名字写进账本后不可擦除。' },
    ],
    factions: [{ name: '码头公会', goal: '封锁账本交易。' }],
    characters: [
      { name: '沈砚', role: '主角', motivation: '查清妹妹失踪', locked: '左眼有疤' },
      { name: '阿棠', role: '引路人', motivation: '拿回旧船票' },
    ],
    volumes: [{ title: '第一卷 雾港', chapters: 6, arc: '从查账到被账本追猎。' }],
    foreshadows: [{ code: 'FS-001', title: '账本名字', payoffChapter: 9 }],
  })
  service.confirmBlueprint(root)

  for (let chapterNo = 1; chapterNo <= 6; chapterNo += 1) {
    service.saveChapterPlan(root, chapterNo, {
      title: '雾',
      pov: '沈砚',
      goal: '找到账本',
      obstacle: '管事阻拦',
      hook: '账本最后一页',
      beats: [
        { goal: '目标一', obstacle: '盘查', turn: '掩护' },
        { goal: '目标二', obstacle: '管事', turn: '引开' },
        { goal: '目标三', obstacle: '对峙', turn: '断电' },
        { goal: '目标四', obstacle: '账本', turn: '拿到' },
        { goal: '目标五', obstacle: '雾', turn: '离开' },
        { goal: '目标六', obstacle: '追兵', turn: '翻墙' },
      ],
    })
    service.saveDraft(root, chapterNo, chapterText(chapterNo))
  }

  const scores = Object.fromEntries(
    SCORE_DIMENSIONS.map((dimension) => [dimension.id, { score: dimension.max }]),
  )
  for (let chapterNo = 1; chapterNo <= 4; chapterNo += 1) {
    service.saveReview(root, chapterNo, {
      schema: 'inkcube/review@1',
      chapter: chapterNo,
      scores,
      issues:
        chapterNo === 4
          ? [
              {
                code: 'R-P-01',
                severity: 'advisory',
                message: '章末钩子可以再具体一点',
                anchor: { quote: hook },
              },
            ]
          : [],
      proofs: [
        { kind: 'opening', quote: QUOTE },
        { kind: 'turn', quote: '沈砚想要找到账本，却听见身后有人喊他。' },
        { kind: 'ending', quote: hook },
      ],
    })
  }

  for (let chapterNo = 1; chapterNo <= 3; chapterNo += 1) {
    service.saveSummary(
      root,
      chapterNo,
      {
        主线推进: `第 ${chapterNo} 章：沈砚继续追查账本`,
        场景: '第七码头',
        cast: ['沈砚', '阿棠'],
        道具变动: '账本易手',
        时间跨度: '一夜',
        伏笔动作: '账本名字推进',
        情绪曲线: '紧张到震动',
        钩子: hook,
        风险: '老刁可能追来',
        下章接口: '沈砚离开码头',
      },
      { nextChapter: chapterNo + 1, openThreads: ['账本名字'], notes: '继续追踪账本' },
    )
    await service.archive(root, chapterNo, '雾', chapterText(chapterNo), 126 + chapterNo)
  }

  service.markStage(root, 4, 'P4')
  service.markStage(root, 5, 'P2')
  service.markStage(root, 6, 'idle')

  service.applyLedgerDelta(root, 4, [
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '沈砚',
      aliases: ['阿砚'],
      summary: '主角，前巡夜人，现替人跑码头。',
      locked: '左眼有疤',
      status: 'active',
    },
    {
      op: 'entity.upsert',
      kind: '人物',
      name: '阿棠',
      aliases: [],
      summary: '码头引路人，说话总留半句。',
      locked: '旧船票编号 0713',
      status: 'active',
    },
    {
      op: 'entity.upsert',
      kind: '地点',
      name: '第七码头',
      aliases: ['老码头'],
      summary: '常年浓雾，东区入夜断电。',
      locked: '分东西两区',
      status: 'active',
    },
    {
      op: 'item.upsert',
      name: '账本',
      owner: '沈砚',
      state: 'transferred',
      evidence: '最后一页',
    },
    {
      op: 'foreshadow.upsert',
      code: 'FS-001',
      title: '账本名字',
      state: 'advanced',
      plannedPayoff: 9,
    },
    {
      op: 'timeline.add',
      storyTime: '雾港夜',
      summary: '沈砚拿到账本',
      location: '第七码头',
      cast: ['沈砚', '阿棠'],
    },
    {
      op: 'faction.upsert',
      a: '沈砚',
      b: '老刁',
      relation: '敌对',
      since: 1,
      evidence: '码头对峙',
    },
    {
      op: 'power.upsert',
      owner: '沈砚',
      name: '心眼',
      level: '一阶',
      cost: '记忆',
      limits: '每日一次',
      evidence: '看穿谎话',
    },
    {
      op: 'address.upsert',
      from: '阿棠',
      to: '沈砚',
      term: '砚哥',
      context: '私下',
      evidence: '雾里相认',
    },
  ])

  const handle = (
    service as unknown as {
      handles: Map<string, { database: InkDatabase }>
    }
  ).handles.get(root)
  if (!handle) throw new Error('项目句柄未创建')
  const trace = new TraceService(handle.database)
  const run = trace.startRun({
    projectId: project.id,
    chapterNo: 4,
    agentId: 'drafter',
    stage: 'P3',
    model: 'deepseek-flash',
  })
  trace.appendRequest(run.id, {
    messages: [
      { role: 'system', content: '你是 InkCube 的执笔。' },
      { role: 'user', content: '写第 4 章初稿。' },
    ],
    model: 'deepseek-flash',
    temperature: 1.1,
    maxOutputTokens: 12000,
    purpose: 'draft',
    context_meta: {
      version: 2,
      budget: { total: 64_000, used: 1680, reservedOut: 12_000 },
      included: [
        { block: 'brief', kind: 'brief', tokens: 42 },
        { block: 'chapter_plan', kind: 'chapter_plan', tokens: 286 },
        { block: 'prev_summary', kind: 'prev_summary', tokens: 118 },
      ],
      dropped: [
        {
          block: 'chapter_text',
          kind: 'chapter_text',
          tokens: 1234,
          reason: 'over_budget',
          where: 'chapters/chapter-004.md',
        },
      ],
      truncated: [],
    },
  })
  trace.append(run.id, 'assistant', {
    content: '第 4 章初稿已生成。',
    reasoning: '先接住上一章钩子，再让主角进入码头。',
    finishReason: 'stop',
    usage: { promptTokens: 420, completionTokens: 260, totalTokens: 680 },
  })
  trace.finishRun(run.id, 'ok', { tokensIn: 420, tokensOut: 260, costCents: 1 })

  const fixedAt = '2026-12-03T09:00:00.000Z'
  const fixedMs = Date.parse(fixedAt)
  handle.database.db.prepare('UPDATE revision SET created_at = ?').run(fixedAt)
  handle.database.db
    .prepare("UPDATE chapter SET archived_at = ? WHERE status = 'done'")
    .run(fixedAt)
  handle.database.db.prepare('UPDATE run SET started_at = ?, ended_at = ?').run(fixedAt, fixedAt)
  handle.database.db.prepare('UPDATE pipeline_state SET updated_at = ?').run(fixedMs)

  writeFileSync(
    metaPath,
    JSON.stringify(
      {
        projectId: project.id,
        rootPath: root,
        userData,
        title: '雾港档案',
      },
      null,
      2,
    ),
  )
  process.stdout.write(`seeded ${project.id}\n`)
} finally {
  service.closeAll()
}
