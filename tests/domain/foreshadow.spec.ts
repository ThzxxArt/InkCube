import { describe, expect, it } from 'vitest'
import {
  collectForeshadowFocus,
  DEFAULT_FORESHADOW_PAYOFF_WINDOW,
  foreshadowDueChapter,
  isActiveForeshadowState,
  isForeshadowDueOnChapter,
  isForeshadowOverdue,
  missingForeshadowSummaryCodes,
} from '@inkcube/domain'

const rows = [
  {
    code: 'FS-DUE',
    title: '本章到期',
    state: 'planted',
    plantedChapter: 1,
    plannedPayoff: 8,
    paidChapter: null,
  },
  {
    code: 'FS-OVER',
    title: '已逾期',
    state: 'advanced',
    plantedChapter: 2,
    plannedPayoff: 5,
    paidChapter: null,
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
    code: 'FS-EARLIER-PAID',
    title: '更早回收',
    state: 'paid',
    plantedChapter: 1,
    plannedPayoff: 3,
    paidChapter: 4,
  },
  {
    code: 'FS-ABANDONED',
    title: '已放弃',
    state: 'abandoned',
    plantedChapter: 1,
    plannedPayoff: 2,
    paidChapter: null,
  },
  {
    code: 'FS-FUTURE',
    title: '尚未到期',
    state: 'planted',
    plantedChapter: 2,
    plannedPayoff: 12,
    paidChapter: null,
  },
]

describe('伏笔到期/逾期统一口径', () => {
  it('plannedPayoff 是绝对计划回收章；缺省按埋设章 + 30 章计算', () => {
    expect(DEFAULT_FORESHADOW_PAYOFF_WINDOW).toBe(30)
    expect(foreshadowDueChapter({ plantedChapter: 5, plannedPayoff: 12 })).toBe(12)
    expect(foreshadowDueChapter({ plantedChapter: 5, plannedPayoff: null })).toBe(35)
    expect(foreshadowDueChapter({ plantedChapter: 5 })).toBe(35)
    expect(foreshadowDueChapter({ plantedChapter: Number.NaN, plannedPayoff: null })).toBe(31)
    expect(foreshadowDueChapter({ plantedChapter: 5, plannedPayoff: 0 })).toBe(35)
  })

  it('只有 planted/advanced 是活跃；到期章等于当前章不算逾期，小于当前章才算', () => {
    const due = { state: 'planted', plantedChapter: 1, plannedPayoff: 8 }
    const overdue = { state: 'advanced', plantedChapter: 1, plannedPayoff: 7 }
    expect(isActiveForeshadowState('planted')).toBe(true)
    expect(isActiveForeshadowState('advanced')).toBe(true)
    expect(isActiveForeshadowState('paid')).toBe(false)
    expect(isActiveForeshadowState('abandoned')).toBe(false)
    expect(isForeshadowDueOnChapter(due, 8)).toBe(true)
    expect(isForeshadowOverdue(due, 8)).toBe(false)
    expect(isForeshadowOverdue(overdue, 8)).toBe(true)
    expect(isForeshadowOverdue({ ...due, state: 'paid' }, 99)).toBe(false)
    expect(isForeshadowOverdue({ ...due, state: 'abandoned' }, 99)).toBe(false)
    expect(isForeshadowOverdue({ state: 'planted', plantedChapter: 1 }, 31)).toBe(false)
    expect(isForeshadowOverdue({ state: 'planted', plantedChapter: 1 }, 32)).toBe(true)
  })

  it('collectForeshadowFocus 产出本章到期/已逾期/本章已回收三个清单', () => {
    const focus = collectForeshadowFocus(rows, 8)
    expect(focus.dueThisChapter.map((item) => item.code)).toEqual(['FS-DUE'])
    expect(focus.overdue.map((item) => item.code)).toEqual(['FS-OVER'])
    expect(focus.recoveredThisChapter.map((item) => item.code)).toEqual(['FS-PAID'])
    expect(collectForeshadowFocus(undefined, 8)).toEqual({
      dueThisChapter: [],
      overdue: [],
      recoveredThisChapter: [],
    })
    expect(
      collectForeshadowFocus(
        [{ code: 'FS-1', state: 'planted', plantedChapter: 1, plannedPayoff: 1 }],
        Number.NaN,
      ).dueThisChapter.map((item) => item.code),
    ).toEqual(['FS-1'])
  })

  it('同到期章/已回收排序、无编号项与循环 handoff 也有确定结果', () => {
    const active = (
      code: string | undefined,
      plannedPayoff: number,
      state = 'planted',
    ): {
      code?: string
      state: string
      plantedChapter: number
      plannedPayoff: number
    } => ({
      ...(code !== undefined ? { code } : {}),
      state,
      plantedChapter: 1,
      plannedPayoff,
    })
    const focus = collectForeshadowFocus(
      [
        active('FS-B', 8),
        active(undefined, 8),
        active('FS-A', 8),
        { code: 'FS-P2', state: 'paid', plantedChapter: 1, plannedPayoff: 8, paidChapter: 8 },
        { state: 'paid', plantedChapter: 1, plannedPayoff: 8, paidChapter: 8 },
        { code: 'FS-P1', state: 'paid', plantedChapter: 1, plannedPayoff: 8, paidChapter: 8 },
      ],
      8,
    )
    expect(focus.dueThisChapter).toHaveLength(3)
    expect(focus.recoveredThisChapter).toHaveLength(3)
    expect(focus.dueThisChapter.some((item) => item.code === undefined)).toBe(true)
    expect(focus.recoveredThisChapter.some((item) => item.code === undefined)).toBe(true)

    const circular: Record<string, unknown> = {}
    circular['self'] = circular
    expect(
      missingForeshadowSummaryCodes(
        { 伏笔动作: 'FS-A 已处理' },
        circular,
        [active('FS-A', 8), active(undefined, 8)],
        8,
      ),
    ).toEqual([])
    expect(
      missingForeshadowSummaryCodes({ 伏笔动作: '无' }, circular, [active('FS-B', 8)], 8),
    ).toEqual(['FS-B'])
  })

  it('P8 摘要/交接必须点名到期、逾期与本章回收的 FS 编号（不区分大小写）', () => {
    expect(
      missingForeshadowSummaryCodes(
        { 伏笔动作: 'fs-due 推进；FS-OVER 仍未回收' },
        { openThreads: ['fs-over 继续追查'], notes: 'FS-PAID 已回收' },
        rows,
        8,
      ),
    ).toEqual([])
    expect(
      missingForeshadowSummaryCodes({ 伏笔动作: '只写了 FS-DUE' }, { openThreads: [] }, rows, 8),
    ).toEqual(['FS-OVER', 'FS-PAID'])
    expect(
      missingForeshadowSummaryCodes(
        { 伏笔动作: '无' },
        'handoff 文本里提到 FS-PAID 与 FS-OVER',
        rows,
        8,
      ),
    ).toEqual(['FS-DUE'])
    expect(missingForeshadowSummaryCodes(null, null, rows, 8)).toEqual([
      'FS-DUE',
      'FS-OVER',
      'FS-PAID',
    ])
    expect(missingForeshadowSummaryCodes({ 伏笔动作: 'FS-DUE' }, {}, undefined, 8)).toEqual([])
    expect(missingForeshadowSummaryCodes({ 伏笔动作: '' }, {}, rows, 1)).toEqual([])
  })

  it('FS 编号按独立 token 匹配，数组/对象形态的伏笔动作也能识别', () => {
    const items = [
      { code: 'FS-1', state: 'planted', plantedChapter: 1, plannedPayoff: 8 },
      { code: 'FS-2', state: 'planted', plantedChapter: 1, plannedPayoff: 8 },
    ]
    // FS-10 / FS-20 不能冒充 FS-1 / FS-2 已被点名。
    expect(
      missingForeshadowSummaryCodes({ 伏笔动作: 'FS-10 已回收，FS-20 推进' }, {}, items, 8),
    ).toEqual(['FS-1', 'FS-2'])
    // 标点、空格与中文包围的独立编号可以命中。
    expect(
      missingForeshadowSummaryCodes(
        { 伏笔动作: '（fs-1）已回收' },
        { openThreads: ['继续追查：FS-2'] },
        items,
        8,
      ),
    ).toEqual([])
    expect(
      missingForeshadowSummaryCodes(
        { 伏笔动作: ['FS-1 已回收', { 说明: 'FS-2 未回收' }] },
        {},
        items,
        8,
      ),
    ).toEqual([])
    expect(
      collectForeshadowFocus(
        [{ code: 'FS-X', state: 'planted', plantedChapter: 1, plannedPayoff: 1 }],
        -5,
      ).dueThisChapter.map((item) => item.code),
    ).toEqual(['FS-X'])
  })
})
