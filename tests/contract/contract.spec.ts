import { describe, expect, it } from 'vitest'
import {
  AGENT_IDS,
  GENRES,
  INK_ERROR_META,
  PIPELINE_STAGES,
  PLATFORMS,
  PLUGIN_KINDS,
  STAGES,
  STYLE_PACKS,
  UI_SLOTS,
} from '@inkcube/contract'

describe('契约常量', () => {
  it('阶段与错误码', () => {
    expect(STAGES).toHaveLength(12)
    expect(PIPELINE_STAGES).toHaveLength(10)
    expect(Object.keys(INK_ERROR_META)).toHaveLength(44)
  })

  it('枚举闭合', () => {
    expect(GENRES).toHaveLength(12)
    expect(PLATFORMS).toHaveLength(5)
    expect(STYLE_PACKS).toHaveLength(9)
    expect(PLUGIN_KINDS).toHaveLength(10)
    expect(UI_SLOTS).toHaveLength(16)
    expect(AGENT_IDS).toHaveLength(8)
  })
})
