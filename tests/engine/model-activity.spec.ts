import { describe, expect, it } from 'vitest'
import type { ModelActivity } from '@inkcube/contract'
import { ModelActivityReporter } from '@inkcube/engine'

function setup(start = 1_000) {
  let now = start
  const events: ModelActivity[] = []
  const reporter = new ModelActivityReporter(
    'chapter',
    'project-1',
    3,
    (event) => events.push(event),
    () => now,
  )
  return {
    reporter,
    events,
    advance(ms: number) {
      now += ms
    },
  }
}

describe('ModelActivityReporter', () => {
  it('阶段事件立即上报并带上章节与计时', () => {
    const { reporter, events, advance } = setup()
    advance(250)
    reporter.stage('第 3 章：生成初稿')
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      scope: 'chapter',
      projectId: 'project-1',
      chapterNo: 3,
      active: true,
      kind: 'stage',
      stage: '第 3 章：生成初稿',
      elapsedMs: 250,
      textChars: 0,
      reasoningChars: 0,
    })
  })

  it('正文与推理分别累计，正文只保留尾部片段', () => {
    const { reporter, events, advance } = setup()
    reporter.stage('撰写正文')
    advance(200)
    reporter.delta({ type: 'reasoning', text: '先想清楚人物动机。' })
    advance(200)
    reporter.delta({ type: 'text', text: '潮水退到第七根界桩。' })
    const last = events.at(-1)
    expect(last).toMatchObject({
      kind: 'text',
      textChars: 10,
      reasoningChars: 9,
      active: true,
    })
    expect(last?.textTail).toContain('潮水退到第七根界桩。')

    advance(200)
    reporter.delta({ type: 'text', text: '一'.repeat(400) })
    expect(events.at(-1)?.textTail?.length).toBe(280)
  })

  it('120ms 内的高频增量被节流，但不会丢计数', () => {
    const { reporter, events } = setup()
    reporter.stage('撰写正文')
    const before = events.length
    reporter.delta({ type: 'text', text: '一' })
    reporter.delta({ type: 'text', text: '二' })
    reporter.delta({ type: 'text', text: '三' })
    expect(events.length).toBe(before)
    // 节流只影响上报频率；下一次强制阶段事件会带上累计计数。
    reporter.stage('评审与机检')
    expect(events.at(-1)).toMatchObject({ textChars: 3, kind: 'stage' })
  })

  it('结束与失败只发一次，并保留最终正文预览', () => {
    const { reporter, events, advance } = setup()
    reporter.stage('撰写正文')
    advance(200)
    reporter.delta({ type: 'text', text: '最后一句。' })
    reporter.end('第 3 章已归档')
    reporter.end('重复结束不应再发')
    reporter.fail('失败也不应覆盖结束')
    const last = events.at(-1)
    expect(last).toMatchObject({
      kind: 'done',
      active: false,
      stage: '第 3 章已归档',
      textChars: 5,
    })
    expect(last?.textTail).toContain('最后一句。')
    expect(events.filter((event) => event.kind === 'done')).toHaveLength(1)
  })

  it('失败事件带错误信息并停止活动状态', () => {
    const { reporter, events } = setup()
    reporter.stage('撰写正文')
    reporter.fail('模型连接中断')
    expect(events.at(-1)).toMatchObject({ kind: 'error', active: false, stage: '模型连接中断' })
  })

  it('调用开始使用用途标签，未知用途有兜底', () => {
    const { reporter, events } = setup()
    reporter.callStart('draft')
    expect(events.at(-1)?.stage).toBe('正在撰写正文…')
    reporter.callStart('unknown-purpose')
    expect(events.at(-1)?.stage).toBe('正在调用模型…')
  })

  it('夜航切换章节后事件带新章号', () => {
    const { reporter, events } = setup()
    reporter.setChapter(9)
    reporter.stage('第 9 章：评审与机检')
    expect(events.at(-1)?.chapterNo).toBe(9)
  })
})
