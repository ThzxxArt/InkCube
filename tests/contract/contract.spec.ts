import { describe, expect, it } from 'vitest'
import {
  AGENT_IDS,
  DEFAULT_LLM_CATALOG_TIMEOUT_MS,
  DEFAULT_LLM_MAX_RETRIES,
  DEFAULT_LLM_REQUEST_TIMEOUT_MS,
  DEFAULT_LLM_RETRY_DELAY_MS,
  GENRES,
  INK_ERROR_META,
  PIPELINE_STAGES,
  PLATFORMS,
  PLUGIN_KINDS,
  STAGES,
  STYLE_PACKS,
  UI_SLOTS,
  compareVersions,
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

  it('模型请求默认策略覆盖长推理窗口', () => {
    expect(DEFAULT_LLM_REQUEST_TIMEOUT_MS).toBe(2_700_000)
    expect(DEFAULT_LLM_CATALOG_TIMEOUT_MS).toBe(30_000)
    expect(DEFAULT_LLM_MAX_RETRIES).toBe(2)
    expect(DEFAULT_LLM_RETRY_DELAY_MS).toBe(800)
  })

  it('插件版本比较', () => {
    expect(compareVersions('0.1.1', '0.1.0')).toBe(1)
    expect(compareVersions('v0.1.0', '0.1.0')).toBe(0)
    expect(compareVersions('0.1.0', '0.2.0')).toBe(-1)
    expect(compareVersions('1.0.0', '1.0.0-beta.1')).toBe(1)
    expect(compareVersions('1.0.0-beta.1', '1.0.0-beta.2')).toBe(-1)
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.1')).toBe(1)
    expect(compareVersions('1.0.0-beta', '1.0.0-beta')).toBe(0)
    expect(compareVersions('1.0', '1.0.0')).toBe(0)
    expect(compareVersions('x.y.z', '0.0.0')).toBe(0)
    expect(compareVersions('1.0.0-alpha', '1.0.0')).toBe(-1)
    expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBe(-1)
    // semver 预发布标识：数字按数值比较，数字低于字母，build metadata 忽略。
    expect(compareVersions('1.0.0-alpha.10', '1.0.0-alpha.2')).toBe(1)
    expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.beta')).toBe(-1)
    expect(compareVersions('1.0.0+build.2', '1.0.0+build.1')).toBe(0)
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1)
    expect(compareVersions('1.2.0', '1.1.9')).toBe(1)
    expect(compareVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1)
    expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha')).toBe(1)
    expect(compareVersions('1.0.0-alpha.2', '1.0.0-alpha.10')).toBe(-1)
    expect(compareVersions('1.0.0-alpha.beta', '1.0.0-alpha.1')).toBe(1)
    expect(compareVersions('1.0.0-alpha.beta', '1.0.0-alpha.gamma')).toBe(-1)
    expect(compareVersions('1.0.0-alpha.1.x', '1.0.0-alpha.1.x')).toBe(0)
  })
})
