import { describe, expect, it } from 'vitest'
import { isBlueprintProgressFor } from '../../apps/desktop/src/renderer/src/utils/blueprint-progress.js'

describe('isBlueprintProgressFor', () => {
  it('只接受当前项目的蓝图进度', () => {
    const event = { projectId: 'a', message: 'P1', at: '2026-12-13T00:00:00.000Z' }
    expect(isBlueprintProgressFor(event, 'a')).toBe(true)
    expect(isBlueprintProgressFor(event, 'b')).toBe(false)
    expect(isBlueprintProgressFor(null, 'a')).toBe(false)
    expect(isBlueprintProgressFor(event, '')).toBe(false)
  })
})
