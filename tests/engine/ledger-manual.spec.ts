import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import { WorkspaceService } from '@inkcube/engine'
import { tempProject } from '../kernel/helpers.js'

function workspace(): { service: WorkspaceService; root: string } {
  const base = tempProject()
  const root = join(base, 'book')
  return { service: new WorkspaceService(join(base, 'shelf.json')), root }
}

function create(service: WorkspaceService, root: string): void {
  service.create({
    title: '雾港档案',
    genre: '悬疑',
    platform: 'fanqie',
    stylePack: 'cold-suspense',
    totalChapters: 20,
    wordsMin: 10,
    wordsMax: 2000,
    budgetCents: 3000,
    rootPath: root,
  })
}

describe('ledger manual correction', () => {
  it('runs the foreshadow state machine and writes audit', () => {
    const { service, root } = workspace()
    try {
      create(service, root)
      const planted = service.saveForeshadow(root, {
        code: 'fs-001',
        title: '账本最后一页的名字',
        state: 'planted',
        plantedChapter: 1,
        plannedPayoff: 5,
      })
      expect(planted.code).toBe('FS-001')
      expect(planted.state).toBe('planted')

      const advanced = service.saveForeshadow(root, {
        code: 'FS-001',
        state: 'advanced',
        reason: '第 3 章推进',
      })
      expect(advanced.state).toBe('advanced')

      expect(() =>
        service.saveForeshadow(root, {
          code: 'FS-001',
          state: 'paid',
        }),
      ).toThrow(InkError)

      const paid = service.saveForeshadow(root, {
        code: 'FS-001',
        state: 'paid',
        paidChapter: 4,
        reason: '第 4 章回收',
      })
      expect(paid.paidChapter).toBe(4)
      expect(paid.state).toBe('paid')

      expect(() =>
        service.saveForeshadow(root, {
          code: 'FS-001',
          state: 'planted',
        }),
      ).toThrow(InkError)

      const auditPath = join(root, 'state', 'ledger-audit.jsonl')
      expect(existsSync(auditPath)).toBe(true)
      const audit = readFileSync(auditPath, 'utf8')
      expect(audit).toContain('foreshadow')
      expect(audit).toContain('第 4 章回收')
      // 账本 patch 不进入稿件台历史版本列表
      expect(service.revisions(root, 4)).toHaveLength(0)
    } finally {
      service.closeAll()
    }
  })

  it('upserts timeline/item/address/taboo rows and keeps ids', () => {
    const { service, root } = workspace()
    try {
      create(service, root)
      service.saveLedgerEntry(root, {
        table: 'timeline',
        data: { chapterNo: 1, storyTime: '雨夜', summary: '沈砚拿到账本', cast: ['沈砚'] },
      })
      const timeline = service.ledgerOverview(root).timeline
      expect(timeline).toHaveLength(1)
      expect(timeline[0]?.id).toBeTruthy()
      expect(timeline[0]?.cast).toEqual(['沈砚'])

      service.saveLedgerEntry(root, {
        table: 'timeline',
        id: timeline[0]!.id,
        data: { chapterNo: 1, storyTime: '雨夜', summary: '沈砚藏起账本', cast: ['沈砚'] },
      })
      expect(service.ledgerOverview(root).timeline[0]?.summary).toBe('沈砚藏起账本')

      // 带 id 的纠错必须命中真实行；否则 UPDATE 0 行后仍会写审计并返回成功。
      const auditBefore = readFileSync(join(root, 'state', 'ledger-audit.jsonl'), 'utf8')
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'timeline',
          id: 'missing-row',
          data: { chapterNo: 2, storyTime: '清晨', summary: '不应写入', cast: [] },
        }),
      ).toThrow(/账本条目不存在/)
      expect(service.ledgerOverview(root).timeline).toHaveLength(1)
      expect(service.ledgerOverview(root).timeline[0]?.summary).toBe('沈砚藏起账本')
      expect(readFileSync(join(root, 'state', 'ledger-audit.jsonl'), 'utf8')).toBe(auditBefore)

      service.saveLedgerEntry(root, {
        table: 'item',
        data: { name: '旧船票', owner: '沈砚', state: 'holding', chapterNo: 1 },
      })
      const item = service.ledgerOverview(root).items[0]!
      expect(item.id).toBeTruthy()
      service.saveLedgerEntry(root, {
        table: 'item',
        id: item.id,
        data: { name: '旧船票', owner: '阿棠', state: 'transferred', chapterNo: 2 },
      })
      expect(service.ledgerOverview(root).items[0]).toMatchObject({
        owner: '阿棠',
        state: 'transferred',
      })
      service.saveLedgerEntry(root, {
        table: 'item',
        id: item.id,
        data: { name: '旧船票', owner: '阿棠', state: 'missing', chapterNo: 3 },
      })
      expect(service.ledgerOverview(root).items[0]?.state).toBe('missing')

      service.saveLedgerEntry(root, {
        table: 'faction',
        data: { a: '码头公会', b: '巡夜人', relation: '敌对', since: 1 },
      })
      service.saveLedgerEntry(root, {
        table: 'power',
        data: { owner: '沈砚', name: '夜视', level: '一级', cost: '灯油' },
      })
      service.saveLedgerEntry(root, {
        table: 'address',
        data: { from: '阿棠', to: '沈砚', term: '砚哥', context: '私下' },
      })
      service.saveLedgerEntry(root, {
        table: 'taboo',
        data: { scope: '雾港', rule: '不可在午夜念出账本名字', penalty: '失踪' },
      })
      const overview = service.ledgerOverview(root)
      expect(overview.factions[0]?.id).toBeTruthy()
      expect(overview.powers[0]?.name).toBe('夜视')
      expect(overview.addresses[0]?.term).toBe('砚哥')
      expect(overview.taboos[0]?.rule).toContain('午夜')

      service.saveLedgerEntry(root, {
        table: 'faction',
        id: overview.factions[0]!.id,
        data: { a: '码头公会', b: '巡夜人', relation: '停战', since: 3, evidence: '停战协议' },
      })
      service.saveLedgerEntry(root, {
        table: 'power',
        id: overview.powers[0]!.id,
        data: { owner: '沈砚', name: '夜视', level: '二级', cost: '记忆', limits: '仅夜间' },
      })
      service.saveLedgerEntry(root, {
        table: 'address',
        id: overview.addresses[0]!.id,
        data: { from: '阿棠', to: '沈砚', term: '砚哥', context: '公开' },
      })
      service.saveLedgerEntry(root, {
        table: 'taboo',
        id: overview.taboos[0]!.id,
        data: { scope: '雾港', rule: '不可在午夜念出账本名字', penalty: '被雾吞没' },
      })
      const updated = service.ledgerOverview(root)
      expect(updated.factions[0]?.relation).toBe('停战')
      expect(updated.powers[0]?.level).toBe('二级')
      expect(updated.addresses[0]?.context).toBe('公开')
      expect(updated.taboos[0]?.penalty).toBe('被雾吞没')
    } finally {
      service.closeAll()
    }
  })

  it('带 id 的局部纠正保留省略字段', () => {
    const { service, root } = workspace()
    try {
      create(service, root)
      service.saveLedgerEntry(root, {
        table: 'timeline',
        data: {
          chapterNo: 3,
          storyTime: '雨夜',
          summary: '沈砚拿到账本',
          location: '第七码头',
          cast: ['沈砚', '阿棠'],
        },
      })
      const timeline = service.ledgerOverview(root).timeline[0]!
      service.saveLedgerEntry(root, {
        table: 'timeline',
        id: timeline.id,
        data: { summary: '沈砚藏起账本' },
      })
      expect(service.ledgerOverview(root).timeline[0]).toMatchObject({
        chapterNo: 3,
        storyTime: '雨夜',
        summary: '沈砚藏起账本',
        location: '第七码头',
        cast: ['沈砚', '阿棠'],
      })

      service.saveLedgerEntry(root, {
        table: 'item',
        data: {
          name: '旧船票',
          owner: '沈砚',
          state: 'holding',
          chapterNo: 2,
          evidence: '第 2 章票根',
        },
      })
      const item = service.ledgerOverview(root).items[0]!
      service.saveLedgerEntry(root, {
        table: 'item',
        id: item.id,
        data: { owner: '阿棠' },
      })
      expect(service.ledgerOverview(root).items[0]).toMatchObject({
        name: '旧船票',
        owner: '阿棠',
        state: 'holding',
        chapterNo: 2,
        evidence: '第 2 章票根',
      })

      service.saveLedgerEntry(root, {
        table: 'faction',
        data: {
          a: '码头公会',
          b: '巡夜人',
          relation: '敌对',
          since: 1,
          evidence: '封城令',
        },
      })
      const faction = service.ledgerOverview(root).factions[0]!
      service.saveLedgerEntry(root, {
        table: 'faction',
        id: faction.id,
        data: { relation: '停战' },
      })
      expect(service.ledgerOverview(root).factions[0]).toMatchObject({
        a: '码头公会',
        b: '巡夜人',
        relation: '停战',
        since: 1,
        evidence: '封城令',
      })
    } finally {
      service.closeAll()
    }
  })

  it('rejects invalid ledger fields', () => {
    const { service, root } = workspace()
    try {
      create(service, root)
      expect(() => service.saveForeshadow(root, { code: 'bad', state: 'planted' })).toThrow(
        InkError,
      )
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'item',
          data: { name: '旧船票', state: 'lost' },
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'timeline',
          data: { storyTime: '', summary: '' },
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveForeshadow(root, {
          code: 'FS-002',
          title: '早于埋设',
          state: 'planted',
          plantedChapter: 5,
          plannedPayoff: 2,
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveForeshadow(root, {
          code: 'FS-003',
          state: 'planted',
          plantedChapter: 1,
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveForeshadow(root, {
          code: 'FS-004',
          title: '新伏笔',
          state: 'paid',
          paidChapter: 1,
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'faction',
          data: { a: 'a', b: '', relation: '' },
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'power',
          data: { owner: '', name: '' },
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'address',
          data: { from: '', to: '', term: '' },
        }),
      ).toThrow(InkError)
      expect(() =>
        service.saveLedgerEntry(root, {
          table: 'taboo',
          data: { scope: '', rule: '' },
        }),
      ).toThrow(InkError)
    } finally {
      service.closeAll()
    }
  })

  it('放弃伏笔必须填写至少 10 个字理由', () => {
    const { service, root } = workspace()
    try {
      create(service, root)
      service.saveForeshadow(root, {
        code: 'FS-002',
        title: '备用线索',
        state: 'planted',
        plantedChapter: 1,
      })
      expect(() => service.saveForeshadow(root, { code: 'FS-002', state: 'abandoned' })).toThrow(
        InkError,
      )
      expect(() =>
        service.saveForeshadow(root, { code: 'FS-002', state: 'abandoned', reason: '太短' }),
      ).toThrow(InkError)
      const abandoned = service.saveForeshadow(root, {
        code: 'FS-002',
        state: 'abandoned',
        reason: '作者决定删去这条支线，后续章节不再回收',
      })
      expect(abandoned.state).toBe('abandoned')
    } finally {
      service.closeAll()
    }
  })

  it('实体 / 伏笔 / 其他账本变更都会同步 YAML 镜像', () => {
    const { service, root } = workspace()
    try {
      create(service, root)
      service.saveEntity(root, {
        kind: '人物',
        name: '沈砚',
        aliases: ['阿砚'],
        summary: '主角',
        locked: '左眼有疤',
      })
      service.saveEntity(root, {
        kind: '人物',
        name: '阿棠',
        aliases: [],
        summary: '引路人',
        locked: '三十岁',
      })
      service.saveEntity(root, {
        kind: '人物',
        name: '老刁',
        aliases: [],
        summary: '管事',
        locked: '身份是码头管事',
      })
      service.saveEntity(root, {
        kind: '地点',
        name: '第七码头',
        aliases: [],
        summary: '雾港码头',
        locked: '分东西两区',
      })
      expect(
        service.ledgerSnapshot(root).entities?.find((entity) => entity.name === '阿棠')?.locked,
      ).toEqual({ age: '三十岁' })
      expect(
        service.ledgerSnapshot(root).entities?.find((entity) => entity.name === '老刁')?.locked,
      ).toEqual({ identity: '身份是码头管事' })
      expect(
        service.ledgerSnapshot(root).entities?.find((entity) => entity.name === '第七码头')?.locked,
      ).toEqual({ detail: '分东西两区' })
      service.saveForeshadow(root, {
        code: 'FS-003',
        title: '账本名字',
        state: 'planted',
        plantedChapter: 1,
      })
      service.saveLedgerEntry(root, {
        table: 'item',
        data: { name: '账本', owner: '沈砚', state: 'holding', chapterNo: 1 },
      })
      const entities = readFileSync(join(root, 'ledger/entities.yaml'), 'utf8')
      expect(entities).toContain('沈砚')
      expect(entities).toContain('阿砚')
      const foreshadows = readFileSync(join(root, 'ledger/foreshadows.yaml'), 'utf8')
      expect(foreshadows).toContain('FS-003')
      const items = readFileSync(join(root, 'ledger/items.yaml'), 'utf8')
      expect(items).toContain('账本')
      const mirror = readFileSync(join(root, 'state/ledger.yaml'), 'utf8')
      expect(mirror).toContain('inkcube/ledger-mirror@1')
      expect(mirror).toContain('entities: 4')
    } finally {
      service.closeAll()
    }
  })
})
