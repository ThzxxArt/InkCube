import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  BlueprintPipeline,
  WorkspaceService,
  mergeBlueprint,
  readBlueprint,
  type BlueprintModel,
} from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const blueprint = {
  logline: '一个巡夜人在账本最后一页看见自己的名字。',
  themes: ['记忆', '身份'],
  worldRules: [{ title: '雾港潮汐', detail: '雾中视觉半径不超过 5 米。' }],
  factions: [{ name: '码头帮', goal: '控制账本交易。' }],
  characters: [{ name: '沈砚', role: '主角', motivation: '查清妹妹失踪。', locked: '左眼有疤' }],
  volumes: [{ title: '第一卷 雾港', chapters: 3, arc: '从查账到被账本追猎。' }],
  foreshadows: [{ code: 'FS-001', title: '账本名字', payoffChapter: 3 }],
}

const plan = (no: number) => ({
  no,
  title: `第${no}章 雾`,
  pov: '沈砚',
  goal: '找到账本',
  obstacle: '管事阻拦',
  hook: '账本最后一页',
  beats: Array.from({ length: 6 }, (_, index) => ({
    goal: `目标${index + 1}`,
    obstacle: '阻力',
    turn: '转折',
  })),
  wordTarget: { min: 10, max: 2000 },
})

const plans = { plans: [plan(1), plan(2), plan(3)] }

function fakeModel(overrides: Record<string, unknown> = {}): BlueprintModel {
  return {
    async complete(request) {
      const payload =
        overrides[request.purpose] ?? (request.purpose === 'blueprint' ? blueprint : plans)
      return {
        text: typeof payload === 'string' ? payload : JSON.stringify(payload),
        costCents: 7,
      }
    },
  }
}

function setup() {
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
  return { service, root, project }
}

describe('P0–P2 blueprint pipeline', () => {
  it('生成蓝图、实体与前三章章卡并推进到 P2', async () => {
    const { service, root, project } = setup()
    try {
      const progress: string[] = []
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel(),
        { chapterCount: 3, premise: '雾港账本', onProgress: (message) => progress.push(message) },
      )
      expect(report).toMatchObject({ chapters: 3, entities: 3, volumes: 1, costCents: 14 })
      expect(report.logline).toContain('巡夜人')
      expect(progress).toHaveLength(2)
      expect(readBlueprint(root)?.logline).toContain('巡夜人')
      expect(service.outline(root)).toHaveLength(3)
      expect(service.outline(root).every((row) => row.beats === 6)).toBe(true)
      expect(service.pipelineStatus(root, 1).stage).toBe('P2')
      expect(service.readChapter(root, 1).status).toBe('P2')
      expect(service.entities(root)).toHaveLength(3)
      expect(service.entities(root).map((entity) => entity.name)).toEqual(
        expect.arrayContaining(['沈砚', '码头帮', '雾港潮汐']),
      )
      expect(service.readChapterPlan(root, 1)?.title).toBe('第1章 雾')
    } finally {
      service.closeAll()
    }
  })

  it('蓝图首次缺 logline 时执行一次结构修复后继续', async () => {
    const { service, root, project } = setup()
    const base = fakeModel()
    let blueprintCalls = 0
    const model: BlueprintModel = {
      async complete(request) {
        if (request.purpose !== 'blueprint') return base.complete(request)
        blueprintCalls += 1
        if (blueprintCalls === 1) return { text: '{"characters":[]}', costCents: 7 }
        return base.complete(request)
      },
    }
    try {
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        model,
        { chapterCount: 3 },
      )
      expect(report.chapters).toBe(3)
      expect(report.costCents).toBe(21)
      expect(blueprintCalls).toBe(2)
      expect(readBlueprint(root)?.logline).toContain('巡夜人')
    } finally {
      service.closeAll()
    }
  })

  it('蓝图提示包含作者、受众、视角、标签与创作禁忌', async () => {
    const { service, root, project } = setup()
    try {
      const prompts: string[] = []
      const base = fakeModel()
      const model: BlueprintModel = {
        async complete(request) {
          prompts.push(request.prompt)
          return base.complete(request)
        },
      }
      await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        model,
        {
          chapterCount: 3,
          premise: '巡夜人看见自己的名字',
          sellingPoint: '账本规则',
          mainline: '追查妹妹失踪',
          rhythm: '稳健推进',
          targetAudience: '男频悬疑读者',
          pov: '第三人称限制视角',
          referenceWorks: ['雾中列车'],
          forbidden: ['不写系统流'],
          notes: '反转必须有物证',
          tags: ['雾港', '账本'],
        },
      )
      expect(prompts[0]).toContain('目标读者：男频悬疑读者')
      expect(prompts[0]).toContain('默认叙事视角：第三人称限制视角')
      expect(prompts[0]).toContain('作品标签：雾港、账本')
      expect(prompts[0]).toContain('对标作品：雾中列车')
      expect(prompts[0]).toContain('创作禁忌：不写系统流')
      expect(prompts[0]).toContain('补充说明：反转必须有物证')
    } finally {
      service.closeAll()
    }
  })

  it('章卡超过 6 张时按批生成，单批坏 JSON 先做结构修复', async () => {
    const { service, root, project } = setup()
    try {
      let plansCalls = 0
      const prompts: string[] = []
      const model: BlueprintModel = {
        async complete(request) {
          prompts.push(request.prompt)
          if (request.purpose === 'blueprint') {
            return { text: JSON.stringify(blueprint), costCents: 7 }
          }
          plansCalls += 1
          const range = /第 (\d+)–(\d+) 章章卡/u.exec(request.prompt)
          if (!range) throw new Error('missing range in plans prompt')
          const start = Number(range[1])
          const end = Number(range[2])
          // 第二批第一次故意返回断掉的 JSON，验证只修复该批。
          if (plansCalls === 2) return { text: '{"plans":[', costCents: 7 }
          return {
            text: JSON.stringify({
              plans: Array.from({ length: end - start + 1 }, (_, index) => plan(start + index)),
            }),
            costCents: 7,
          }
        },
      }
      const progress: string[] = []
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        model,
        { chapterCount: 12, onProgress: (message) => progress.push(message) },
      )
      expect(report.chapters).toBe(12)
      expect(service.outline(root)).toHaveLength(12)
      expect(service.outline(root).map((row) => row.chapterNo)).toEqual(
        Array.from({ length: 12 }, (_, index) => index + 1),
      )
      // 12 章分两批：第 1 批成功，第 2 批第一次坏 JSON，修复调用成功。
      expect(plansCalls).toBe(3)
      expect(prompts.some((prompt) => prompt.includes('结构化输出修复'))).toBe(true)
      expect(progress.some((message) => message.includes('重试本批'))).toBe(false)
    } finally {
      service.closeAll()
    }
  })

  it('批量章卡少给时只补缺失章，不废掉整批', async () => {
    const { service, root, project } = setup()
    try {
      let plansCalls = 0
      const model: BlueprintModel = {
        async complete(request) {
          if (request.purpose === 'blueprint') {
            return { text: JSON.stringify(blueprint), costCents: 7 }
          }
          plansCalls += 1
          return {
            text: JSON.stringify({
              plans: plansCalls === 1 ? [plan(1), plan(2)] : [plan(3)],
            }),
            costCents: 7,
          }
        },
      }
      const progress: string[] = []
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        model,
        { chapterCount: 3, onProgress: (message) => progress.push(message) },
      )
      expect(report.chapters).toBe(3)
      expect(service.outline(root).map((row) => row.chapterNo)).toEqual([1, 2, 3])
      expect(plansCalls).toBe(2)
      expect(progress.some((message) => message.includes('重试本批'))).toBe(true)
    } finally {
      service.closeAll()
    }
  })

  it('章卡 no 不是正整数时拒绝，不能静默装到别的章号', async () => {
    const { service, root, project } = setup()
    try {
      await expect(
        new BlueprintPipeline(service).generate(
          root,
          project,
          service.projectSettings(root),
          fakeModel({
            plans: {
              plans: [
                { ...plan(1), no: 'abc' },
                { ...plan(2), no: 1.5 },
                { ...plan(3), no: '第3章' },
              ],
            },
          }),
          { chapterCount: 3 },
        ),
      ).rejects.toThrow(InkError)
      expect(service.outline(root)).toHaveLength(0)
      expect(readBlueprint(root)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('已有蓝图时 P2 失败保持旧蓝图不变', async () => {
    const { service, root, project } = setup()
    try {
      service.saveBlueprint(root, { logline: '旧蓝图' })
      await expect(
        new BlueprintPipeline(service).generate(
          root,
          project,
          service.projectSettings(root),
          fakeModel({
            plans: 'not json',
          }),
          { chapterCount: 1 },
        ),
      ).rejects.toThrow(InkError)
      expect(readBlueprint(root)?.logline).toBe('旧蓝图')
      expect(service.outline(root)).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })

  it('批量章卡直接返回根数组也能解析', async () => {
    const { service, root, project } = setup()
    try {
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel({ plans: [plan(1), plan(2), plan(3)] }),
        { chapterCount: 3 },
      )
      expect(report.chapters).toBe(3)
      expect(service.outline(root).map((row) => row.chapterNo)).toEqual([1, 2, 3])
    } finally {
      service.closeAll()
    }
  })

  it('批量契约持续缺章时逐章兜底补生成', async () => {
    const { service, root, project } = setup()
    try {
      let plansCalls = 0
      const model: BlueprintModel = {
        async complete(request) {
          if (request.purpose === 'blueprint') {
            return { text: JSON.stringify(blueprint), costCents: 7 }
          }
          plansCalls += 1
          // 前三轮批量/缺失重试都只返回 1、2 章；第四轮单章兜底才返回第 3 章。
          if (plansCalls >= 4) {
            return { text: JSON.stringify(plan(3)), costCents: 7 }
          }
          return {
            text: JSON.stringify({ plans: [plan(1), plan(2)] }),
            costCents: 7,
          }
        },
      }
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        model,
        { chapterCount: 3 },
      )
      expect(report.chapters).toBe(3)
      expect(service.outline(root).map((row) => row.chapterNo)).toEqual([1, 2, 3])
      expect(plansCalls).toBe(4)
    } finally {
      service.closeAll()
    }
  })

  it('G-B 可读取/保存蓝图，重生成保留作者修改', async () => {
    const { service, root, project } = setup()
    try {
      service.saveBlueprintDocument(root, {
        ...blueprint,
        logline: '作者改过的 logline',
        characters: [
          {
            name: '沈砚',
            role: '作者改过的角色定位',
            motivation: '查清妹妹失踪。',
            locked: '左眼有疤',
          },
        ],
      })
      const detail = service.blueprintDetail(root)
      expect(detail?.logline).toBe('作者改过的 logline')
      expect(detail?.characters[0]?.role).toBe('作者改过的角色定位')

      const generated = {
        ...blueprint,
        logline: '模型新 logline',
        characters: [
          { name: '沈砚', role: '模型角色', motivation: '模型动机', locked: '模型锁定' },
          { name: '阿棠', role: '新增角色', motivation: '新增动机' },
        ],
      }
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel({ blueprint: generated }),
        { chapterCount: 3, preserveEdits: true },
      )
      expect(report.logline).toBe('作者改过的 logline')
      const saved = readBlueprint(root) as {
        logline: string
        characters: Array<{ name: string; role: string }>
      }
      expect(saved.logline).toBe('作者改过的 logline')
      expect(saved.characters.find((item) => item.name === '沈砚')?.role).toBe('作者改过的角色定位')
      expect(saved.characters.find((item) => item.name === '阿棠')?.role).toBe('新增角色')
    } finally {
      service.closeAll()
    }
  })

  it('可选字段缺省时仍可使用', async () => {
    const { service, root, project } = setup()
    try {
      const minimal = {
        logline: '极简蓝图',
        themes: [null, '主题'],
        worldRules: [
          { title: '规则', detail: '细节' },
          { title: '无细节' },
          null,
          { title: '', detail: '' },
        ],
        factions: [null, { name: '帮派' }, { name: '' }],
        characters: [{ name: '主角' }, { name: '', role: '空' }, null],
        locked: null,
        volumes: [{ title: '第一卷' }, null],
        foreshadows: [null, { code: 'FS-001', title: '伏笔' }, { code: '', title: '空' }],
      }
      const minimalPlans = {
        plans: [
          {
            title: '开篇',
            beats: Array.from({ length: 5 }, () => ({
              goal: '目标',
              obstacle: '阻力',
              turn: '转折',
            })),
            wordTarget: {},
          },
        ],
      }
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel({ blueprint: minimal, plans: minimalPlans }),
        { chapterCount: 1 },
      )
      expect(report).toMatchObject({ chapters: 1, entities: 3, volumes: 1 })
      expect(readBlueprint(root)?.themes).toEqual(['null', '主题'])
      expect(service.readChapterPlan(root, 1)?.wordTarget).toEqual({ min: 10, max: 2000 })
    } finally {
      service.closeAll()
    }
  })

  it('模型缩窄章卡字数区间时仍使用项目设置', async () => {
    const { service, root, project } = setup()
    try {
      const narrow = {
        plans: [{ ...plan(1), wordTarget: { min: 500, max: 1000 } }],
      }
      await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel({ plans: narrow }),
        { chapterCount: 1 },
      )
      expect(service.readChapterPlan(root, 1)?.wordTarget).toEqual({ min: 10, max: 2000 })
      expect(service.readChapterPlan(root, 1)?.wordTargetSource).toBe('project')
    } finally {
      service.closeAll()
    }
  })

  it('缺省数组与偏好字段时仍走完整生成链', async () => {
    const { service, root, project } = setup()
    try {
      const sparse = {
        logline: '缺省蓝图',
        characters: [{ name: '主角' }],
        worldRules: [{ title: '规则', detail: '细节' }],
        volumes: [{ title: '第一卷' }],
      }
      const sparsePlans = {
        plans: [
          {
            title: '开篇',
            beats: Array.from({ length: 5 }, () => ({
              goal: '目标',
              obstacle: '阻力',
              turn: '转折',
            })),
          },
        ],
      }
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel({ blueprint: sparse, plans: sparsePlans }),
        {
          chapterCount: 1,
          sellingPoint: '账本悬念',
          mainline: '查妹妹',
          rhythm: '快节奏',
          volumeCount: 2,
        },
      )
      expect(report.chapters).toBe(1)
      const saved = readBlueprint(root) as {
        themes: unknown
        factions: unknown
        foreshadows: unknown
        characters: Array<{ role: string }>
        volumes: Array<{ chapters: number; arc: string }>
      }
      expect(saved.themes).toEqual([])
      expect(saved.factions).toEqual([])
      expect(saved.foreshadows).toEqual([])
      expect(saved.characters[0]?.role).toBe('')
      expect(saved.volumes[0]?.chapters).toBe(0)
      expect(saved.volumes[0]?.arc).toBe('')
      expect(service.readChapterPlan(root, 1)).toMatchObject({
        pov: '',
        goal: '',
        obstacle: '',
        hook: '',
      })
    } finally {
      service.closeAll()
    }
  })

  it('蓝图与章卡非法时拒绝落盘', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new BlueprintPipeline(service)
      const settings = service.projectSettings(root)
      const cases: Array<{ override: Record<string, unknown>; count: number }> = [
        { override: { blueprint: 'not-json' }, count: 3 },
        { override: { blueprint: '{bad}' }, count: 3 },
        { override: { plans: { foo: 'bar' } }, count: 1 },
        { override: { plans: { plans: 'not-an-array' } }, count: 1 },
        {
          override: {
            blueprint: {
              logline: '',
              worldRules: [{ title: 'a', detail: 'b' }],
              characters: [{ name: 'x' }],
              volumes: [{}],
            },
          },
          count: 3,
        },
        {
          override: {
            blueprint: {
              logline: 'x',
              worldRules: [],
              characters: [{ name: 'x' }],
              volumes: [{}],
            },
          },
          count: 3,
        },
        {
          override: {
            blueprint: {
              logline: 'x',
              worldRules: [{ title: 'a', detail: 'b' }],
              characters: [],
              volumes: [{}],
            },
          },
          count: 3,
        },
        {
          override: {
            blueprint: {
              logline: 'x',
              worldRules: [{ title: 'a', detail: 'b' }],
              characters: [{ name: 'x' }],
              volumes: [],
            },
          },
          count: 3,
        },
        { override: { plans: { plans: [plan(2)] } }, count: 3 },
        { override: { plans: { plans: [] } }, count: 3 },
        { override: { plans: { plans: [null] } }, count: 1 },
        { override: { plans: { plans: [{ ...plan(1), title: '' }] } }, count: 1 },
        { override: { plans: { plans: [{ ...plan(1), beats: [] }] } }, count: 1 },
        {
          override: {
            plans: {
              plans: [
                {
                  ...plan(1),
                  beats: Array.from({ length: 6 }, () => ({
                    goal: '',
                    obstacle: '阻力',
                    turn: '转折',
                  })),
                },
              ],
            },
          },
          count: 1,
        },
        { override: { plans: { plans: [{ ...plan(1), no: 2 }] } }, count: 1 },
      ]
      for (const item of cases) {
        await expect(
          pipeline.generate(root, project, settings, fakeModel(item.override), {
            chapterCount: item.count,
          }),
        ).rejects.toThrow(InkError)
      }
      expect(service.outline(root)).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })

  it('readBlueprint 容忍缺失与损坏 YAML', async () => {
    const { service, root } = setup()
    try {
      expect(readBlueprint(root)).toBeNull()
      service.saveBlueprint(root, { logline: 'ok' })
      expect(readBlueprint(root)?.logline).toBe('ok')
      const path = join(root, 'outline/blueprint.yaml')
      writeFileSync(path, '42', 'utf8')
      expect(readBlueprint(root)).toBeNull()
      writeFileSync(path, 'bad: [', 'utf8')
      expect(readBlueprint(root)).toBeNull()
    } finally {
      service.closeAll()
    }
  })

  it('preserveEdits 遇到损坏旧蓝图时按新蓝图重新生成', async () => {
    const { service, root, project } = setup()
    try {
      writeFileSync(join(root, 'outline/blueprint.yaml'), 'logline: broken\n', 'utf8')
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        fakeModel(),
        { chapterCount: 1, preserveEdits: true },
      )
      expect(report.logline).toContain('巡夜人')
      expect(readBlueprint(root)?.logline).toContain('巡夜人')
    } finally {
      service.closeAll()
    }
  })

  it('mergeBlueprint 保留作者修改、限制角色上限并在 logline 为空时回退', () => {
    const previous = {
      logline: '',
      themes: ['旧主题'],
      worldRules: [{ title: '规则', detail: '旧细节' }],
      factions: [],
      characters: Array.from({ length: 12 }, (_, index) => ({
        name: `角色${index}`,
        role: '旧定位',
        motivation: '旧动机',
      })),
      volumes: [],
      foreshadows: [],
    }
    const generated = {
      logline: '新 logline',
      themes: ['新主题'],
      worldRules: [{ title: '规则', detail: '新细节' }],
      factions: [],
      characters: [
        { name: '角色0', role: '新定位', motivation: '新动机' },
        { name: '第 13 人', role: '越界', motivation: '被截断' },
      ],
      volumes: [],
      foreshadows: [],
    }
    const merged = mergeBlueprint(previous, generated)
    expect(merged.logline).toBe('新 logline')
    expect(merged.themes).toEqual(['旧主题', '新主题'])
    expect(merged.characters).toHaveLength(12)
    // 已有角色保留作者修改后的旧字段，不让生成内容覆盖。
    expect(merged.characters[0]).toMatchObject({ role: '旧定位', motivation: '旧动机' })
    expect(merged.characters.some((item) => item.name === '第 13 人')).toBe(false)
  })

  it('章卡定位符兼容数字字符串/空字符串/第N章，并拒绝 0 或无效章号', async () => {
    const { service, root, project } = setup()
    try {
      const pipeline = new BlueprintPipeline(service)
      const settings = service.projectSettings(root)
      const positional = {
        plans: [
          { ...plan(1), no: '  ' },
          { ...plan(2), no: '第2章' },
          { ...plan(3), no: '3' },
        ],
      }
      const report = await pipeline.generate(
        root,
        project,
        settings,
        fakeModel({ plans: positional }),
        { chapterCount: 3 },
      )
      expect(report.chapters).toBe(3)
      expect(service.outline(root).map((row) => row.chapterNo)).toEqual([1, 2, 3])
    } finally {
      service.closeAll()
    }

    const invalid = setup()
    try {
      for (const no of [0, '0', '第0章']) {
        await expect(
          new BlueprintPipeline(invalid.service).generate(
            invalid.root,
            invalid.project,
            invalid.service.projectSettings(invalid.root),
            fakeModel({ plans: { plans: [{ ...plan(1), no }] } }),
            { chapterCount: 1 },
          ),
        ).rejects.toThrow(InkError)
      }
    } finally {
      invalid.service.closeAll()
    }
  })

  it('批量契约不足时，单章兜底也拒绝把多章/无号数组当单章', async () => {
    const { service, root, project } = setup()
    try {
      const noNo = { ...plan(1), no: undefined }
      const payload = { plans: [noNo, { ...plan(2), no: undefined }] }
      await expect(
        new BlueprintPipeline(service).generate(
          root,
          project,
          service.projectSettings(root),
          fakeModel({ plans: payload }),
          { chapterCount: 3 },
        ),
      ).rejects.toThrow(InkError)
      expect(service.outline(root)).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })

  it('P2 修复调用抛出中止/取消类致命错误立即中断并保留原因', async () => {
    const makeModel = (repairError: () => unknown): BlueprintModel => ({
      async complete(request) {
        if (request.purpose === 'blueprint') {
          return { text: JSON.stringify(blueprint), costCents: 1 }
        }
        if (request.temperature === 0.2) throw repairError()
        return { text: JSON.stringify({ plans: [] }), costCents: 1 }
      },
    })
    for (const repairError of [
      () => new DOMException('aborted', 'AbortError'),
      () => Object.assign(new Error('aborted'), { name: 'AbortError' }),
      () => Object.assign(new Error('aborted'), { code: 'ABORT_ERR' }),
      () => new InkError('INK_COST_BUDGET_EXCEEDED', '预算耗尽'),
    ]) {
      const { service, root, project } = setup()
      try {
        await expect(
          new BlueprintPipeline(service).generate(
            root,
            project,
            service.projectSettings(root),
            makeModel(repairError),
            { chapterCount: 1 },
          ),
        ).rejects.toThrow()
        expect(service.outline(root)).toHaveLength(0)
      } finally {
        service.closeAll()
      }
    }
  })

  it('单章兜底阶段的致命错误同样重抛；非 Error 修复错误累计成本后按普通失败处理', async () => {
    const { service, root, project } = setup()
    try {
      let plansCalls = 0
      const model: BlueprintModel = {
        async complete(request) {
          if (request.purpose === 'blueprint') {
            return { text: JSON.stringify(blueprint), costCents: 1 }
          }
          plansCalls += 1
          if (request.temperature === 0.2) {
            if (request.prompt.includes('只生成第 1 章')) {
              throw new InkError('INK_RUN_CANCELLED', '已取消')
            }
            return { text: JSON.stringify({ plans: [] }), costCents: 1 }
          }
          return { text: JSON.stringify({ plans: [] }), costCents: 1 }
        },
      }
      await expect(
        new BlueprintPipeline(service).generate(
          root,
          project,
          service.projectSettings(root),
          model,
          { chapterCount: 1 },
        ),
      ).rejects.toThrow('已取消')
      expect(plansCalls).toBeGreaterThan(0)
    } finally {
      service.closeAll()
    }

    const raw = setup()
    try {
      const model: BlueprintModel = {
        async complete(request) {
          if (request.purpose === 'blueprint') {
            return { text: JSON.stringify(blueprint), costCents: 1 }
          }
          if (request.temperature === 0.2) throw 'raw repair failure'
          return { text: JSON.stringify({ plans: [] }), costCents: 1 }
        },
      }
      await expect(
        new BlueprintPipeline(raw.service).generate(
          raw.root,
          raw.project,
          raw.service.projectSettings(raw.root),
          model,
          { chapterCount: 1 },
        ),
      ).rejects.toThrow(/单章模式$/)
    } finally {
      raw.service.closeAll()
    }
  })

  it('maxOutputTokens 与 contextTokens 选项参与预留输出计算', async () => {
    const { service, root, project } = setup()
    try {
      const model = fakeModel()
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        model,
        { chapterCount: 1, maxOutputTokens: 2000, contextTokens: 60_000 },
      )
      expect(report.chapters).toBe(1)
    } finally {
      service.closeAll()
    }
  })

  it('蓝图文档字段缺失/越界时拒绝保存', () => {
    const { service, root } = setup()
    try {
      const base = {
        logline: '有效',
        themes: [],
        worldRules: [{ title: '规则', detail: '细节' }],
        factions: [],
        characters: [{ name: '沈砚', role: '主角', motivation: '查案' }],
        volumes: [{ title: '第一卷', chapters: 3, arc: '起' }],
        foreshadows: [],
      }
      for (const document of [
        { ...base, logline: '' },
        { ...base, characters: [] },
        {
          ...base,
          characters: Array.from({ length: 13 }, (_, index) => ({
            name: `角色${index}`,
            role: '配角',
            motivation: '推进',
          })),
        },
        { ...base, worldRules: [] },
        { ...base, volumes: [] },
        { ...base, characters: [{ ...base.characters[0], name: '' }] },
      ]) {
        expect(() =>
          service.saveBlueprintDocument(
            root,
            document as Parameters<WorkspaceService['saveBlueprintDocument']>[1],
          ),
        ).toThrow(InkError)
      }
      expect(service.blueprintDetail(root)).toBeNull()
    } finally {
      service.closeAll()
    }
  })
})
