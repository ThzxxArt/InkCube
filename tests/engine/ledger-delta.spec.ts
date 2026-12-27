import { describe, expect, it } from 'vitest'
import { InkError } from '@inkcube/contract'
import {
  normalizeLedgerItemState,
  parseLedgerDeltaPayload,
  validateLedgerDeltaOperations,
} from '@inkcube/engine'

describe('P7 账本 delta 解析与校验', () => {
  it('解析七类合法操作，并兼容 story_time 别名', () => {
    const parsed = parseLedgerDeltaPayload(
      JSON.stringify({
        delta: [
          { op: 'entity.upsert', kind: '人物', name: '沈砚', summary: '主角' },
          { op: 'item.upsert', name: '账本', owner: '沈砚', state: 'lost' },
          { op: 'foreshadow.upsert', code: 'FS-001', title: '账本名字', state: 'advanced' },
          { op: 'timeline.add', story_time: '雾港夜', summary: '沈砚拿到账本', cast: ['沈砚'] },
          { op: 'faction.upsert', a: '沈砚', b: '老刁', relation: '敌对', since: 1 },
          { op: 'power.upsert', owner: '沈砚', name: '心眼', level: '一阶' },
          { op: 'address.upsert', from: '阿棠', to: '沈砚', term: '砚哥' },
        ],
      }),
    )
    expect(parsed).toHaveLength(7)
    expect(parsed[3]).toMatchObject({
      op: 'timeline.add',
      storyTime: '雾港夜',
      summary: '沈砚拿到账本',
    })
    expect(parsed[0]).toMatchObject({ op: 'entity.upsert', kind: '人物', name: '沈砚' })
  })

  it('timeline.add 缺 summary/storyTime 或状态非法时给出可修复错误', () => {
    expect(() => validateLedgerDeltaOperations([{ op: 'timeline.add', location: '码头' }])).toThrow(
      /第 1 项 timeline\.add 缺 storyTime\/summary/u,
    )
    expect(() =>
      validateLedgerDeltaOperations([{ op: 'timeline.add', storyTime: '夜', summary: '   ' }]),
    ).toThrow(/timeline\.add 缺 summary/u)
    expect(() =>
      validateLedgerDeltaOperations([{ op: 'timeline.add', storyTime: '', summary: '夜' }]),
    ).toThrow(/timeline\.add 缺 storyTime/u)
    expect(() =>
      validateLedgerDeltaOperations([{ op: 'item.upsert', name: '账本', state: '乱写' }]),
    ).toThrow(/item\.upsert state 非法/u)
    expect(() =>
      validateLedgerDeltaOperations([{ op: 'item.upsert', name: '账本', state: '' }]),
    ).toThrow(/item\.upsert state 不能为空/u)
    expect(() =>
      validateLedgerDeltaOperations([{ op: 'item.upsert', name: '账本', state: null }]),
    ).toThrow(/item\.upsert state 非法/u)
    expect(() =>
      validateLedgerDeltaOperations([
        { op: 'foreshadow.upsert', code: 'FS-1', title: 'x', state: 'bad' },
      ]),
    ).toThrow(/foreshadow\.upsert state 非法/u)
    expect(() =>
      validateLedgerDeltaOperations([{ op: 'foreshadow.upsert', code: 'FS-1' }]),
    ).toThrow(/foreshadow\.upsert 缺 title/u)
    expect(() =>
      validateLedgerDeltaOperations([
        { op: 'foreshadow.upsert', code: 'FS-1', title: 'x', state: '   ' },
      ]),
    ).toThrow(/state 不能为空/u)
    // 新伏笔不能直接以 paid/abandoned 开始；已存在编号允许更新到终态。
    expect(() =>
      validateLedgerDeltaOperations(
        [{ op: 'foreshadow.upsert', code: 'fs-1', title: 'x', state: 'paid' }],
        { existingForeshadowCodes: new Set(['FS-002']) },
      ),
    ).toThrow(/只能从 planted 或 advanced 开始/u)
    expect(() =>
      validateLedgerDeltaOperations(
        [{ op: 'foreshadow.upsert', code: 'fs-002', title: 'x', state: 'abandoned' }],
        { existingForeshadowCodes: new Set(['FS-002']) },
      ),
    ).not.toThrow()
    expect(() =>
      validateLedgerDeltaOperations(
        [{ op: 'foreshadow.upsert', code: 'fs-001', title: 'x', state: 'paid' }],
        { existingForeshadowCodes: new Set(['FS-001']) },
      ),
    ).not.toThrow()
  })

  it('逐类检查必填字段、未知 op 与非对象项', () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ op: 'entity.upsert', kind: '人物' }, /entity\.upsert 缺 name/u],
      [{ op: 'item.upsert' }, /item\.upsert 缺 name/u],
      [{ op: 'faction.upsert', a: 'A', b: 'B' }, /faction\.upsert 缺 relation/u],
      [{ op: 'power.upsert', owner: 'A' }, /power\.upsert 缺 name/u],
      [{ op: 'address.upsert', from: 'A', to: 'B' }, /address\.upsert 缺 term/u],
      [{ op: 'unknown.upsert' }, /未知操作：unknown\.upsert/u],
      [{ name: 'x' }, /缺 op/u],
    ]
    for (const [operation, error] of cases) {
      expect(() => validateLedgerDeltaOperations([operation])).toThrow(error)
    }
    expect(() => validateLedgerDeltaOperations([null])).toThrow(/必须是对象/u)
    expect(() =>
      validateLedgerDeltaOperations(Array.from({ length: 101 }, () => ({ op: 'timeline.add' }))),
    ).toThrow(/≤100/u)
    expect(() => parseLedgerDeltaPayload('{"delta":"not-array"}')).toThrow(InkError)
    expect(() => parseLedgerDeltaPayload('{bad}')).toThrow(InkError)
  })

  it('物品状态别名归一化保持与 P7 写入一致', () => {
    expect(normalizeLedgerItemState('held')).toBe('holding')
    expect(normalizeLedgerItemState('遗失')).toBe('missing')
    expect(normalizeLedgerItemState('转交')).toBe('transferred')
    expect(normalizeLedgerItemState('destroyed')).toBe('destroyed')
    expect(normalizeLedgerItemState('unknown')).toBeUndefined()
    expect(normalizeLedgerItemState('')).toBeUndefined()
  })
})
