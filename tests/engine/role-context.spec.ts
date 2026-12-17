import { describe, expect, it } from 'vitest'
import type { BlueprintDocument, ChapterPlanInput, ProjectSummary } from '@inkcube/contract'
import {
  DIMENSION_GUIDANCE,
  NARRATIVE_RULES,
  RULE_CODES,
  RULE_GUIDANCE,
  type LedgerSnapshot,
} from '@inkcube/rules'
import {
  buildRoleRequest,
  contextBlocksFor,
  modelConsumedNarrativeRules,
  modelConsumedRuleCodes,
  narrativeRulesForRole,
  ruleCodesForRole,
  type RoleContextInput,
} from '@inkcube/engine'

const project = {
  id: 'demo',
  title: '雾港档案',
  genre: '悬疑',
  platform: 'fanqie',
  stylePack: 'cold-suspense',
  archivedChapters: 2,
  totalChapters: 20,
  averageScore: 120,
  updatedAt: '2026-12-08T00:00:00.000Z',
  rootPath: '/tmp/demo/book',
} as unknown as ProjectSummary

const plan: ChapterPlanInput = {
  title: '雾里的第七码头',
  pov: '沈砚',
  goal: '找到账本',
  obstacle: '管事阻拦',
  beats: [
    { goal: '混入码头', obstacle: '盘查', turn: '鱼筐掩护' },
    { goal: '找到账本', obstacle: '管事', turn: '阿棠引开' },
    { goal: '与管事对峙', obstacle: '打手', turn: '断电' },
    { goal: '拿到账本', obstacle: '暗锁', turn: '钥匙' },
    { goal: '离开雾港', obstacle: '追兵', turn: '跳船' },
  ],
  hook: '账本最后一页写着他自己的名字',
  wordTarget: { min: 2600, max: 3400 },
}

const ledger: LedgerSnapshot = {
  entities: [
    {
      name: '沈砚',
      aliases: ['阿砚'],
      locked: { 左眼: '有疤' },
      status: 'active',
    },
  ],
  foreshadows: [
    { code: 'FS-001', title: '账本名字', state: 'planted', plantedChapter: 2, plannedPayoff: 8 },
  ],
  timeline: [{ chapterNo: 2, storyTime: '雾港夜', location: '第七码头', cast: ['沈砚', '阿棠'] }],
  items: [{ name: '账本', owner: '沈砚', state: 'holding', chapterNo: 2 }],
  powers: [{ owner: '沈砚', name: '心眼', level: '一阶' }],
  factions: [{ a: '沈砚', b: '老刁', relation: '敌对', since: 1 }],
  addresses: [{ from: '阿棠', to: '沈砚', term: '砚哥' }],
  taboos: [{ rule: '不得使用现代通讯设备' }],
}

const blueprint: BlueprintDocument = {
  logline: '巡夜人在账本最后一页看见自己的名字。',
  themes: ['身份'],
  worldRules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过五米' }],
  factions: [{ name: '码头帮', goal: '控制雾港' }],
  characters: [{ name: '沈砚', role: '巡夜人', motivation: '查清父亲失踪', locked: '左眼有疤' }],
  volumes: [{ title: '第一卷', chapters: 10, arc: '追查账本' }],
  foreshadows: [{ code: 'FS-001', title: '账本名字', payoffChapter: 8 }],
}

function roleInput(overrides: Partial<RoleContextInput> = {}): RoleContextInput {
  return {
    project,
    chapterNo: 3,
    settings: { wordsMin: 2600, wordsMax: 3400, minScore: 120, budgetCents: 3000 },
    plan,
    worldPlan: {
      rules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过五米' }],
      locations: [{ name: '第七码头', detail: '东区入夜断电' }],
      constraints: ['章内不得出现现代通讯设备'],
      forbidden: ['御剑飞行'],
    },
    blueprint,
    ledger,
    recent: [
      {
        chapterNo: 1,
        title: '雾',
        summary: { 主线推进: '进入码头', 钩子: '账本', 下章接口: '找到账本' },
        handoff: { nextChapter: 2, openThreads: ['账本'], notes: '去码头' },
      },
      {
        chapterNo: 2,
        title: '账本',
        summary: { 主线推进: '拿到账本', 钩子: '名字', 下章接口: '离开码头' },
        handoff: { nextChapter: 3, openThreads: ['名字'], notes: '追兵将至' },
      },
    ],
    previous: {
      chapterNo: 2,
      title: '账本',
      text: '# 第2章 账本\n\n沈砚在柜台下拿到账本，阿棠在门外望风。',
    },
    prior: {
      chapterNo: 1,
      title: '雾',
      text: '# 第1章 雾\n\n雾把码头吃掉了，沈砚第一次见到阿棠。',
    },
    currentText: '# 第3章 名字\n\n沈砚翻开账本，最后一页写着他自己的名字。',
    machine: {
      total: 2,
      hits: [{ code: 'R-S-02', severity: 'advisory', count: 1 }],
      dimensions: { 'R-W-14': 5 },
    },
    review: {
      issues: [{ code: 'R-P-01', severity: 'blocking', message: '章末钩子不足' }],
    },
    semanticIssues: [{ id: 'SEM-03', pass: false, note: '沈砚同时出现在码头与船坞' }],
    priorGateIssues: [{ code: 'R-S-02', gate: 'PG-14', message: '对话占比偏低' }],
    styleProfile: {
      id: 'cold-suspense',
      name: '冷硬悬疑',
      guidance: {
        description: '冷峻、克制、以环境与动作承载情绪。',
        narrativeVoice: ['叙述贴近主角感官，不写全知解释。'],
        sentenceRhythm: ['关键动作处用短句切断节奏。'],
        dialogueStyle: ['对白短、带试探和隐瞒。'],
        imageryStyle: ['比喻来自雾、铁、盐与旧账。'],
        pacing: ['每场至少一次状态变化。'],
        sensory: ['vision', 'hearing'],
        avoid: ['不用“心中一紧”等套话。'],
      },
      metrics: {
        avgSentenceLen: { min: 18, max: 26 },
        dialogueRatio: { min: 0.18, max: 0.28 },
      },
      tolerance: 2,
    },
    styleStrict: false,
    styleTargets: {
      'R-S-01': [18, 26],
      'R-S-02': [0.18, 0.28],
    },
    ...overrides,
  }
}

describe('角色上下文装配', () => {
  it('执笔：详细规则在 system，前两章正文/摘要/账本在 user', () => {
    const request = buildRoleRequest('drafter', roleInput(), {
      attempt: 2,
      reservedOut: 12000,
    })
    expect(request.system).toContain('R-F-01')
    expect(request.system).toContain(RULE_GUIDANCE['R-F-01']!.requirement)
    expect(request.system).toContain('R-W-01')
    // 执笔使用压缩规则：保留要求，不重复评审用的检查实现细节。
    expect(request.system).not.toContain('满分证据')
    expect(request.system).toContain('R-S-02')
    expect(request.system).toContain('18%–28%')
    expect(request.system).toContain('叙述声音')
    expect(request.system).toContain('叙述贴近主角感官')
    expect(request.system).toContain('对白短、带试探和隐瞒')
    expect(request.system).toContain('不用“心中一紧”等套话')
    expect(request.system).toContain('风格目标（按风格包定性说明写作）')
    expect(request.system).toContain('段落呼吸按风格包参考区间执行')
    expect(request.system).toContain('常态段落 2–4 句')
    expect(request.system).toContain('禁止全章一句一段')
    expect(request.system).toContain('落笔前先核对日期、时间、人数、编号与金额')
    expect(request.system).toContain('开篇前 300 字必须让读者知道主角本章想要什么')
    expect(request.system).toContain('N-01')
    expect(request.system).toContain('开篇禁止纯环境锚定')
    expect(request.system).toContain('N-10')
    expect(request.system).toContain('无功能描写禁止')
    expect(request.system).toContain('人味写作指南')
    expect(request.system).toContain('AI 味不是词表')
    expect(request.system).toContain('文青病不是“写得美”')
    expect(request.system).toContain('楼下麻辣烫')
    expect(request.system).toContain('N-25')
    expect(request.system).toContain('N-37')
    expect(request.system).toContain('N-38')
    expect(request.system).toContain('不要为了“去 AI 味”把正常比喻、短句、口语和方言一并删掉')

    expect(request.prompt).toContain('### chapter_plan')
    expect(request.prompt).toContain('### world_plan')
    expect(request.prompt).toContain('### summary_ch002')
    expect(request.prompt).toContain('### handoff_ch002')
    expect(request.prompt).toContain('### previous_text_ch002')
    expect(request.prompt).toContain('### prior_text_ch001')
    expect(request.prompt).toContain('### ledger')
    expect(request.prompt).toContain('### revision_instructions')
    expect(request.prompt).toContain('字数硬约束')
    expect(request.prompt).toContain('门控允许')
    expect(request.prompt).toContain('上次机检扣分项')
    expect(request.prompt).toContain('沈砚在柜台下拿到账本')
    expect(request.prompt).not.toContain('## 写作规则')
    expect(request.prompt).not.toContain(RULE_GUIDANCE['R-F-01']!.requirement)

    const blocks = request.contextMeta.included.map((item) => item.block)
    expect(blocks).toContain('role_rules')
    expect(blocks).toContain('previous_text_ch002')
    expect(blocks).toContain('prior_text_ch001')
    const roleRules = request.contextMeta.included.find((item) => item.block === 'role_rules')
    expect(roleRules?.kind).toBe('system')
    expect(roleRules?.tokens).toBeGreaterThan(1000)
  })

  it('P3 初稿不携带修订任务书，P5 修订才携带', () => {
    const draft = buildRoleRequest('drafter', roleInput(), { attempt: 1, reservedOut: 4000 })
    expect(draft.prompt).not.toContain('### revision_instructions')
    expect(draft.prompt).not.toContain('这是修订模式')
    expect(draft.prompt).not.toContain('只改 blocker 涉及的句子与段落')

    const revision = buildRoleRequest('drafter', roleInput(), {
      attempt: 2,
      reservedOut: 4000,
    })
    expect(revision.prompt).toContain('### revision_instructions')
    expect(revision.prompt).toContain('这是修订模式')
  })

  it('humanizer：定点精修的独立 system 与上下文（体检/正文/章卡/账本）', () => {
    const request = buildRoleRequest('humanizer', roleInput(), { reservedOut: 12_000 })
    expect(request.role).toBe('humanizer')
    expect(request.system).toContain('人味编辑')
    expect(request.system).toContain('定点去 AI 味精修规程（preservation-first）')
    expect(request.system).toContain('不得为了“更像人”编造原文没有的道具')
    expect(request.system).toContain('删除测试')
    expect(request.system).toContain('三层顺序')
    expect(request.system).toContain('数字、编号、日期、金额与专有名词')
    expect(request.system).toContain('HTML、零宽字符')
    expect(request.system).toContain('短句是工具，不是默认')
    expect(request.system).toContain('风格包与人物既定声口优先')
    expect(request.system).toContain('N-37')
    expect(request.system).toContain('N-25')
    expect(request.system).not.toContain('N-01')
    expect(request.system).toContain('"edits"')
    expect(request.prompt).toContain('### human_texture_audit')
    expect(request.prompt).toContain('### current_text')
    expect(request.prompt).toContain('### chapter_plan')
    expect(request.prompt).toContain('### ledger')
    expect(request.prompt).toContain('沈砚翻开账本')
    expect(request.prompt).not.toContain('### revision_instructions')
    const blocks = request.contextMeta.included.map((item) => item.block)
    expect(blocks).toContain('human_texture_audit')
    expect(blocks).toContain('current_text')

    const second = buildRoleRequest(
      'humanizer',
      roleInput({
        chapterNo: 9,
        plan: { ...plan, title: '另一章标题' },
        currentText: '# 第9章 标题\n\n另一段正文。',
      }),
      { reservedOut: 12_000 },
    )
    expect(second.system).toBe(request.system)
  })

  it('system 前缀与章节解耦：同一本书跨章逐字一致，缓存才能真正命中', () => {
    const first = buildRoleRequest('drafter', roleInput(), { reservedOut: 4000 })
    const second = buildRoleRequest(
      'drafter',
      roleInput({
        chapterNo: 9,
        plan: { ...plan, title: '另一章标题', wordTarget: { min: 500, max: 700 } },
        settings: { wordsMin: 500, wordsMax: 700, minScore: 120, budgetCents: 3000 },
      }),
      { reservedOut: 4000 },
    )
    expect(second.system).toBe(first.system)
    expect(first.system).not.toContain('第 3 章')
    expect(first.system).not.toContain('2600')
    expect(first.system).toContain('单场景章节不需要任何分隔符')
    expect(first.system).toContain('对话换人必须另起自然段')
    expect(first.prompt).toContain('第 3 章')
    expect(second.prompt).toContain('第 9 章')
    expect(second.prompt).toContain('500–700 字')

    const reviewerFirst = buildRoleRequest('reviewer', roleInput(), { reservedOut: 4000 })
    const reviewerSecond = buildRoleRequest(
      'reviewer',
      roleInput({
        chapterNo: 9,
        plan: { ...plan, title: '另一章标题' },
        previous: { chapterNo: 8, title: '八', text: '不同的前文。' },
      }),
      { reservedOut: 4000 },
    )
    expect(reviewerSecond.system).toBe(reviewerFirst.system)
  })

  it('任务句不把不存在的章卡标题拼进蓝图/章卡/世界切片提示词', () => {
    const showrunner = buildRoleRequest('showrunner', roleInput({ plan: null }), {
      reservedOut: 4000,
    })
    expect(showrunner.prompt).toContain('全书 20 章')
    expect(showrunner.prompt).not.toContain('以 chapter_plan 的 title 为准')

    const outliner = buildRoleRequest('outliner', roleInput({ plan: null }), {
      reservedOut: 4000,
    })
    expect(outliner.prompt).toContain('第 3 章生成章卡；目标')
    expect(outliner.prompt).not.toContain('以 chapter_plan 的 title 为准')

    const worldsmith = buildRoleRequest('worldsmith', roleInput({ plan: null }), {
      reservedOut: 4000,
    })
    expect(worldsmith.prompt).toContain('第 3 章生成世界切片；目标')
    expect(worldsmith.prompt).not.toContain('以 chapter_plan 的 title 为准')

    const drafter = buildRoleRequest('drafter', roleInput(), { reservedOut: 4000 })
    expect(drafter.prompt).toContain('第 3 章《雾里的第七码头》初稿')
    expect(drafter.prompt).toContain('第一行标题必须是「# 第3章 雾里的第七码头」')
  })

  it('评审官：拿到全量详细规则、当前章、前两章正文、账本与机检', () => {
    const request = buildRoleRequest('reviewer', roleInput(), { reservedOut: 5000 })
    expect(request.system).toContain('全部 67 条')
    expect(request.system).toContain('R-W-15')
    expect(request.system).toContain(DIMENSION_GUIDANCE['R-W-15']!.description)
    expect(request.system).toContain('风格包基线（P4 风格评审的唯一口径）')
    expect(request.system).toContain('参考指标只是辅助数据')
    expect(request.system).toContain('R-P-05 的 blocking 阈值是节拍覆盖率 <80%')
    expect(request.system).toContain('R-P-08 只有在全章确实找不到主角目标/欲望句')
    expect(request.system).toContain('severity 必须与 message 结论一致')
    expect(request.system).toContain('styleReview')
    expect(request.system).toContain('允许平均句长、段长低于参考区间')
    expect(request.system).toContain('指标只提示可能的问题，不作为偏离证据')
    expect(request.system).toContain('单场景章节不扣分')
    expect(request.system).not.toContain('至少 2 个场景')
    expect(request.system).toContain('若你的理由只能落在数值上，verdict 必须写 aligned')
    expect(request.system).toContain('P4 如何判 AI 味')
    expect(request.system).toContain('不要因为出现比喻、破折号、短句、口语、方言就判 AI 味')
    expect(request.system).toContain('不要把“不完美”理解成错别字、病句、逻辑漏洞')
    expect(request.prompt).toContain('### current_text')
    expect(request.prompt).toContain('### previous_text_ch002')
    expect(request.prompt).toContain('### prior_text_ch001')
    expect(request.prompt).toContain('### machine_score')
    expect(request.prompt).toContain('最后一页写着他自己的名字')
  })

  it('P5 修订和 P3 一样携带完整风格包，并追加当前实测', () => {
    const request = buildRoleRequest(
      'drafter',
      roleInput({
        currentText: '# 第3章 名字\n\n沈砚翻开账本。',
        styleAudit: [
          {
            code: 'R-S-02',
            label: '对话占比',
            value: 0.12,
            min: 0.18,
            max: 0.28,
            pass: false,
          },
        ],
      }),
      { revise: true, reservedOut: 4000 },
    )
    expect(request.system).toContain('风格目标（按风格包定性说明写作）')
    expect(request.system).toContain('叙述声音')
    expect(request.system).toContain('对白短、带试探和隐瞒')
    expect(request.system).toContain('明确避免')
    expect(request.prompt).toContain('### revision_instructions')
    expect(request.prompt).toContain('### 当前文风实测')
    expect(request.prompt).toContain('R-S-02 对话占比：当前 12%')
  })

  it('P5 只强制 blocker，advisory 不逼模型改坏已达标段落', () => {
    const request = buildRoleRequest(
      'drafter',
      roleInput({
        review: {
          issues: [
            { code: 'R-W-04', severity: 'blocking', message: '人物像提线木偶' },
            { code: 'R-S-02', severity: 'advisory', message: '对话占比略低' },
          ],
        },
      }),
      { attempt: 2, reservedOut: 5000 },
    )
    expect(request.prompt).toContain('上次 P4 评审 blocker')
    expect(request.prompt).toContain('R-W-04')
    expect(request.prompt).toContain('上次 P4 评审 advisory')
    expect(request.prompt).toContain('R-S-02')
    expect(request.prompt).toContain('人味修订')
    expect(request.prompt).toContain('只改 blocker 问题段落')
  })

  it('评审官收到风格实测参考块，但明确不是门控结论', () => {
    const request = buildRoleRequest(
      'reviewer',
      roleInput({
        styleAudit: [
          {
            code: 'R-S-02',
            label: '对话占比',
            value: 0.12,
            min: 0.18,
            max: 0.28,
            pass: false,
          },
        ],
      }),
      { reservedOut: 5000 },
    )
    expect(request.prompt).toContain('### style_measurements')
    expect(request.prompt).toContain('当前 12%')
    expect(request.prompt).toContain('参考 18%–28%')
    expect(request.prompt).toContain('单项数值超出参考区间不等于风格偏离')
  })

  it('P4 收到人味体检块，但明确不是门控结论', () => {
    const request = buildRoleRequest(
      'reviewer',
      roleInput({
        currentText:
          '# 第3章 名字\n\n对于他来说，这个决定使得他心中涌起一股难以言喻的情绪。与此同时，他仿佛看见了命运的齿轮。',
      }),
      { reservedOut: 5000 },
    )
    expect(request.prompt).toContain('### human_texture_audit')
    expect(request.prompt).toContain('只作参考，不是门控结论')
    expect(request.prompt).toContain('翻译腔命中')
    expect(request.prompt).toContain('AI/文青套话')
    expect(request.prompt).toContain('不要机械删除比喻、短句、口语和方言')
  })

  it('连续性：SEM 五项详细口径在 system，前两章正文在 user', () => {
    const request = buildRoleRequest('continuity', roleInput(), { reservedOut: 3200 })
    expect(request.system).toContain('SEM-03')
    expect(request.system).toContain('同一人物同一时刻两处')
    expect(request.system).toContain('只有能在当前章正文中找到逐字原句')
    expect(request.system).toContain('N-02')
    expect(request.system).toContain('角色知识边界')
    expect(request.system).not.toContain('N-08')
    expect(request.prompt).toContain('### previous_text_ch002')
    expect(request.prompt).toContain('### prior_text_ch001')
    expect(ruleCodesForRole('continuity')).toContain('R-C-03')
    expect(ruleCodesForRole('continuity')).not.toContain('R-F-01')
  })

  it('归档整理员：摘要卡与账本 delta 使用不同契约', () => {
    const summary = buildRoleRequest('archivist', roleInput(), {
      archivistMode: 'summary',
      reservedOut: 2600,
    })
    expect(summary.system).toContain('十个字段')
    expect(summary.system).toContain('下章接口')
    expect(summary.prompt).toContain('### current_text')
    expect(summary.prompt).toContain('### summary_ch002')

    const ledgerRequest = buildRoleRequest('archivist', roleInput(), {
      archivistMode: 'ledger',
      reservedOut: 4000,
    })
    expect(ledgerRequest.system).toContain('七类 delta')
    expect(ledgerRequest.system).toContain('没有变化时输出 {"delta":[]}')
    expect(ledgerRequest.prompt).toContain('### ledger')
  })

  it('67 条详细规则与全部叙事规则都有模型角色消费，评审官消费全量', () => {
    expect(modelConsumedRuleCodes()).toHaveLength(RULE_CODES.length)
    expect(ruleCodesForRole('reviewer')).toHaveLength(RULE_CODES.length)
    expect(new Set(modelConsumedRuleCodes()).size).toBe(RULE_CODES.length)
    expect(modelConsumedNarrativeRules()).toHaveLength(NARRATIVE_RULES.length)
    expect(narrativeRulesForRole('reviewer').length).toBeGreaterThanOrEqual(30)
    expect(narrativeRulesForRole('drafter').length).toBeGreaterThanOrEqual(25)
  })

  it('作者素材：蓝图/章卡/世界观角色看到全文，执笔与评审不重复注入', () => {
    const materials = [
      {
        id: 'mat-001',
        name: '总大纲.md',
        kind: 'outline' as const,
        format: 'markdown' as const,
        chars: 20,
        tokens: 20,
        digest: 'sha256:outline',
        importedAt: '2026-12-12T00:00:00.000Z',
        preview: '主角沈雾舟',
        content: '主角沈雾舟，提灯夜巡人。',
      },
      {
        id: 'mat-002',
        name: '世界设定.md',
        kind: 'setting' as const,
        format: 'markdown' as const,
        chars: 20,
        tokens: 20,
        digest: 'sha256:setting',
        importedAt: '2026-12-12T00:00:00.000Z',
        preview: '鲸油',
        content: '雾灯必须以鲸油为燃料。',
      },
    ]
    const input = roleInput({ materials })
    for (const role of ['showrunner', 'outliner', 'worldsmith'] as const) {
      const request = buildRoleRequest(role, input, { reservedOut: 4000, contextTokens: 60_000 })
      expect(request.system).toContain('作者素材使用纪律')
      expect(request.prompt).toContain('### author_material_01')
      expect(request.prompt).toContain('沈雾舟')
      expect(request.prompt).toContain('鲸油')
      const blocks = request.contextMeta.included.filter((item) =>
        item.block.startsWith('author_material_'),
      )
      expect(blocks).toHaveLength(2)
      expect(blocks.every((item) => item.trust === 'untrusted')).toBe(true)
    }
    for (const role of ['drafter', 'reviewer'] as const) {
      const request = buildRoleRequest(role, input, { reservedOut: 4000, contextTokens: 60_000 })
      expect(request.system).not.toContain('## 作者素材使用纪律')
      expect(request.prompt).not.toContain('author_material_')
    }
  })

  it('上下文块按角色裁剪：评审官不需要修订指令，执笔不需要当前正文', () => {
    const reviewer = contextBlocksFor('reviewer', roleInput()).map((block) => block.id)
    const drafter = contextBlocksFor('drafter', roleInput()).map((block) => block.id)
    expect(reviewer).toContain('current_text')
    expect(reviewer).not.toContain('revision_instructions')
    expect(drafter).not.toContain('current_text')
    expect(drafter).toContain('previous_text_ch002')
    expect(reviewer).toContain('foreshadow_focus')
    expect(drafter).toContain('foreshadow_focus')
  })

  it('foreshadow_focus 显式注入本章到期/已逾期/已回收清单并区分角色动作', () => {
    const focusLedger: NonNullable<RoleContextInput['ledger']> = {
      ...ledger,
      foreshadows: [
        {
          code: 'FS-DUE',
          title: '本章到期',
          state: 'planted',
          plantedChapter: 1,
          plannedPayoff: 8,
        },
        {
          code: 'FS-OVER',
          title: '已逾期',
          state: 'advanced',
          plantedChapter: 2,
          plannedPayoff: 5,
        },
        {
          code: 'FS-PAID',
          title: '本章回收',
          state: 'paid',
          plantedChapter: 1,
          plannedPayoff: 8,
          paidChapter: 8,
        },
        {
          code: 'FS-FUTURE',
          title: '未来',
          state: 'planted',
          plantedChapter: 2,
          plannedPayoff: 12,
        },
      ],
    }
    const focusInput = roleInput({ chapterNo: 8, ledger: focusLedger })
    const drafter = buildRoleRequest('drafter', focusInput, { reservedOut: 4000 })
    expect(drafter.prompt).toContain('### foreshadow_focus')
    expect(drafter.prompt).toContain('### 本章到期（1）')
    expect(drafter.prompt).toContain('[FS-DUE] 本章到期')
    expect(drafter.prompt).toContain('### 已逾期未回收（1）')
    expect(drafter.prompt).toContain('[FS-OVER] 已逾期')
    expect(drafter.prompt).toContain('### 本章已回收（1）')
    expect(drafter.prompt).toContain('[FS-PAID] 本章回收')
    expect(drafter.prompt).toContain('已逾期未回收伏笔必须在本章或下一章安排回收')
    expect(drafter.system).toContain('foreshadow_focus')

    const outliner = contextBlocksFor('outliner', focusInput).find(
      (block) => block.id === 'foreshadow_focus',
    )
    expect(outliner?.required).toBe(true)
    expect(outliner?.kind).toBe('ledger')
    expect(outliner?.content).toContain('章卡必须在本章 beats 或 hook 中')

    const reviewer = buildRoleRequest('reviewer', focusInput, { reservedOut: 4000 })
    expect(reviewer.prompt).toContain('逐条核对上述到期/逾期/已回收伏笔')
    expect(reviewer.system).toContain('foreshadow_focus')

    const continuity = buildRoleRequest('continuity', focusInput, { reservedOut: 4000 })
    expect(continuity.prompt).toContain('语义检查以正文逐字证据为准')

    const ledgerArchive = buildRoleRequest('archivist', focusInput, {
      archivistMode: 'ledger',
      reservedOut: 4000,
    })
    expect(ledgerArchive.prompt).toContain('只有正文明确写出回收/推进/明确放弃时才输出')
    expect(ledgerArchive.system).toContain('foreshadow_focus')

    const summaryArchive = buildRoleRequest('archivist', focusInput, {
      archivistMode: 'summary',
      reservedOut: 4000,
    })
    expect(summaryArchive.prompt).toContain('必须在 summary.伏笔动作 写出')
    expect(summaryArchive.system).toContain('foreshadow_focus')

    const revision = buildRoleRequest('drafter', focusInput, {
      attempt: 2,
      reservedOut: 4000,
    })
    expect(revision.prompt).toContain('本次为 P5 修订：不得凭空新增未发生事件')
    // 人类精修与总编不接收伏笔焦点块，避免在表达层改写剧情事实。
    expect(contextBlocksFor('humanizer', focusInput).map((block) => block.id)).not.toContain(
      'foreshadow_focus',
    )
    expect(contextBlocksFor('showrunner', focusInput).map((block) => block.id)).not.toContain(
      'foreshadow_focus',
    )
  })
})
