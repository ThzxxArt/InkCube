import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  BlueprintPipeline,
  WorkspaceService,
  inspectMaterialFile,
  saveMaterialDrafts,
  type BlueprintModel,
  type BlueprintModelRequest,
} from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

const encoder = new TextEncoder()

const blueprint = {
  logline: '提灯夜巡人发现雾灯能照出失踪者的名字。',
  themes: ['记忆', '身份'],
  worldRules: [{ title: '鲸油雾灯', detail: '雾灯必须以鲸油为燃料，熄灭后三息内不可点燃。' }],
  factions: [{ name: '雾港夜巡司', goal: '维持雾中的灯序。' }],
  characters: [{ name: '沈雾舟', role: '主角', motivation: '查清妹妹失踪。', locked: '左眼有疤' }],
  volumes: [{ title: '第一卷 灯下无影', chapters: 2, arc: '从借灯到发现灯序有缺口。' }],
  foreshadows: [{ code: 'FS-001', title: '灯序缺口', payoffChapter: 2 }],
}

const plan = (no: number) => ({
  no,
  title: no === 1 ? '借灯' : '还灯',
  pov: '沈雾舟',
  goal: '完成当夜巡灯',
  obstacle: '灯油被人换掉',
  hook: '灯焰里出现一个名字',
  beats: Array.from({ length: 5 }, (_, index) => ({
    goal: `目标${index + 1}`,
    obstacle: '阻力',
    turn: '转折',
  })),
  wordTarget: { min: 10, max: 2000 },
})

function setup() {
  const base = tempProject()
  const root = join(base, 'book')
  const service = new WorkspaceService(join(base, 'shelf.json'))
  const project = service.create({
    title: '灯下无影',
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

function materialModel(requests: BlueprintModelRequest[]): BlueprintModel {
  return {
    async complete(request) {
      requests.push(request)
      return {
        text: JSON.stringify(
          request.purpose === 'blueprint' ? blueprint : { plans: [plan(1), plan(2)] },
        ),
        costCents: 3,
      }
    },
  }
}

describe('开书素材进入蓝图 P1/P2', () => {
  it('完整注入所有素材，并在 context_meta 标记 untrusted 来源', async () => {
    const { service, root, project } = setup()
    try {
      const outline = await inspectMaterialFile(
        '大纲.md',
        encoder.encode(
          '书名：灯下无影\n主角：沈雾舟，提灯夜巡人，左眼有疤。\n第一卷 灯下无影\n第1章 借灯\n第2章 还灯\n禁忌：不得让雾灯在无鲸油时点燃。',
        ),
      )
      const setting = await inspectMaterialFile(
        '世界设定.md',
        encoder.encode('雾港硬规则：雾灯必须以鲸油为燃料；熄灭后三息内不可点燃。'),
      )
      saveMaterialDrafts(root, [outline, setting])
      const requests: BlueprintModelRequest[] = []
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        materialModel(requests),
        { chapterCount: 2, contextTokens: 60_000 },
      )
      expect(report.materials).toBe(2)
      expect(report.materialChars).toBe(outline.chars + setting.chars)
      expect(requests).toHaveLength(2)
      expect(requests[0]?.prompt).toContain('作者素材：大纲.md')
      expect(requests[0]?.prompt).toContain('沈雾舟')
      expect(requests[0]?.prompt).toContain('鲸油')
      // P2 章卡也必须看到完整素材，而不是只看到 P1 的压缩结果。
      expect(requests[1]?.prompt).toContain('作者素材：世界设定.md')
      expect(requests[1]?.prompt).toContain('三息内不可点燃')
      const included = requests[0]?.contextMeta?.included ?? []
      const materialBlocks = included.filter((item) => item.block.startsWith('author_material_'))
      expect(materialBlocks).toHaveLength(2)
      expect(materialBlocks.every((item) => item.trust === 'untrusted')).toBe(true)
      expect(requests[0]?.system).toContain('作者素材使用纪律')
    } finally {
      service.closeAll()
    }
  })

  it('素材总字数超过开书上限时在装配前失败', async () => {
    const { service, root, project } = setup()
    try {
      const requests: BlueprintModelRequest[] = []
      let error: unknown
      try {
        await new BlueprintPipeline(service).generate(
          root,
          project,
          service.projectSettings(root),
          materialModel(requests),
          {
            chapterCount: 2,
            materials: [
              {
                id: 'mat-001',
                name: '超长.md',
                kind: 'outline',
                format: 'markdown',
                chars: 2_000_001,
                tokens: 2_000_001,
                digest: 'sha256:large',
                importedAt: new Date(0).toISOString(),
                preview: '',
                content: 'x',
              },
            ],
          },
        )
      } catch (cause) {
        error = cause
      }
      expect(error).toBeInstanceOf(InkError)
      expect((error as InkError).code).toBe('INK_LLM_CONTEXT_OVERFLOW')
      expect(requests).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })

  it('没有素材时保持原有报告字段与提示词', async () => {
    const { service, root, project } = setup()
    try {
      const requests: BlueprintModelRequest[] = []
      const report = await new BlueprintPipeline(service).generate(
        root,
        project,
        service.projectSettings(root),
        materialModel(requests),
        { chapterCount: 2, contextTokens: 60_000 },
      )
      expect(report.materials).toBeUndefined()
      expect(report.materialChars).toBeUndefined()
      expect(requests[0]?.system).not.toContain('## 作者素材使用纪律')
      expect(requests[0]?.prompt).not.toContain('author_material_')
    } finally {
      service.closeAll()
    }
  })

  it('素材超出模型上下文时在调用模型前失败，不静默截断', async () => {
    const { service, root, project } = setup()
    try {
      const huge = await inspectMaterialFile(
        '超长设定.md',
        encoder.encode(`主角：沈雾舟\n${'雾灯以鲸油为燃料。'.repeat(4000)}`),
      )
      saveMaterialDrafts(root, [huge])
      const requests: BlueprintModelRequest[] = []
      let error: unknown
      try {
        await new BlueprintPipeline(service).generate(
          root,
          project,
          service.projectSettings(root),
          materialModel(requests),
          { chapterCount: 2, contextTokens: 4000 },
        )
      } catch (cause) {
        error = cause
      }
      expect(error).toBeInstanceOf(InkError)
      expect((error as InkError).code).toBe('INK_LLM_CONTEXT_OVERFLOW')
      expect((error as InkError).message).toContain('作者素材')
      expect(requests).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })
})
