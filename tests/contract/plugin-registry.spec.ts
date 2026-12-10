import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PLUGIN_REGISTRY_SOURCE,
  parsePluginRegistrySource,
  sameRepository,
} from '@inkcube/contract'

describe('插件市场源解析', () => {
  it('默认源是 GitHub topic', () => {
    expect(DEFAULT_PLUGIN_REGISTRY_SOURCE).toBe('github-topic:inkcube-plugin')
    expect(parsePluginRegistrySource(DEFAULT_PLUGIN_REGISTRY_SOURCE)).toEqual({
      type: 'github-topic',
      topic: 'inkcube-plugin',
    })
  })

  it('接受 GitHub topic 页面与自定义 JSON 索引', () => {
    expect(parsePluginRegistrySource('https://github.com/topics/inkcube-plugin')).toEqual({
      type: 'github-topic',
      topic: 'inkcube-plugin',
    })
    expect(parsePluginRegistrySource('https://example.test/plugins/index.json')).toEqual({
      type: 'json',
      url: 'https://example.test/plugins/index.json',
    })
    expect(parsePluginRegistrySource('OFF')).toEqual({ type: 'off' })
  })

  it('拒绝非法 topic、协议与本地路径', () => {
    for (const value of [
      '',
      'github-topic:',
      'github-topic:bad_topic',
      'github-topic:-leading',
      'https://github.com/topics/',
      'file:///tmp/plugins.json',
      'javascript:alert(1)',
      'not a url',
    ]) {
      expect(parsePluginRegistrySource(value)).toBeUndefined()
    }
  })

  it('仓库比较忽略大小写、www、尾斜杠与 .git', () => {
    expect(
      sameRepository(
        'https://github.com/ThzxxArt/InkCube',
        'https://www.github.com/thzxxart/inkcube.git/',
      ),
    ).toBe(true)
    expect(
      sameRepository('https://github.com/ThzxxArt/InkCube', 'https://github.com/other/InkCube'),
    ).toBe(false)
    expect(sameRepository(undefined, 'https://github.com/ThzxxArt/InkCube')).toBe(false)
    expect(sameRepository('not a url', 'https://github.com/ThzxxArt/InkCube')).toBe(false)
  })
})
