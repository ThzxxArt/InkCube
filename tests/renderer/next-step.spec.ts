import { describe, expect, it } from 'vitest'
import { buildNextStep } from '../../apps/desktop/src/renderer/src/utils/next-step.js'

describe('buildNextStep', () => {
  it('没有项目时指向开书向导', () => {
    expect(buildNextStep({ projectId: '', chapter: 1, stage: 'idle', totalChapters: 120 }).to).toBe(
      '/onboarding',
    )
  })

  it('P0/P1 只打开指挥台，不假装已经提交门控', () => {
    const p0 = buildNextStep({
      projectId: 'p1',
      chapter: 4,
      stage: 'P0',
      totalChapters: 120,
    })
    expect(p0.actionLabel).toBe('打开指挥台')
    expect(p0.to).toBe('/p/p1/command')

    const p1 = buildNextStep({
      projectId: 'p1',
      chapter: 4,
      stage: 'P1',
      totalChapters: 120,
    })
    expect(p1.actionLabel).toBe('打开指挥台')
    expect(p1.to).toBe('/p/p1/command')
  })

  it('归档后下一步是下一章，而不是质量台', () => {
    const step = buildNextStep({
      projectId: 'p1',
      chapter: 4,
      stage: 'done',
      totalChapters: 120,
    })
    expect(step.title).toContain('第 5 章')
    expect(step.actionLabel).toBe('打开第 5 章')
    expect(step.to).toBe('/p/p1/manuscript/5')
  })

  it('最后一章归档后指向质量台', () => {
    const step = buildNextStep({
      projectId: 'p1',
      chapter: 12,
      stage: 'done',
      totalChapters: 12,
    })
    expect(step.title).toContain('全书 12 章已归档')
    expect(step.actionLabel).toBe('打开质量台')
    expect(step.to).toBe('/p/p1/quality')
  })

  it('P5 修订后下一步明确先重新评审 P4', () => {
    const step = buildNextStep({
      projectId: 'p1',
      chapter: 4,
      stage: 'P5',
      totalChapters: 120,
    })
    expect(step.title).toContain('重新评审 P4')
    expect(step.description).toContain('先重新评审 P4')
    expect(step.to).toBe('/p/p1/manuscript/4')
  })

  it('章节号被夹在项目范围内', () => {
    const step = buildNextStep({
      projectId: 'p1',
      chapter: 999,
      stage: 'P3',
      totalChapters: 12,
    })
    expect(step.to).toBe('/p/p1/manuscript/12')
  })
})
