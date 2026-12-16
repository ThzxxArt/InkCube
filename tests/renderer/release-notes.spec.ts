import { describe, expect, it } from 'vitest'
import {
  escapeReleaseHtml,
  releaseNotesExcerpt,
  renderReleaseNotes,
} from '../../apps/desktop/src/renderer/src/utils/release-notes.js'
import {
  formatUpdateBytes,
  formatUpdateDate,
  formatUpdateSpeed,
  updateAssetKindLabel,
  updatePhaseLabel,
  updatePlatformLabel,
} from '../../apps/desktop/src/renderer/src/utils/update-format.js'

describe('Release Notes 安全渲染', () => {
  it('渲染标题、引用、表格、列表、代码块与分隔线', () => {
    const html = renderReleaseNotes(
      [
        '# InkCube v0.1.66 · 更新中心',
        '',
        '> **修复版** ｜ 规则包 `1.1.1`',
        '',
        '## 变更',
        '',
        '普通段落 **加粗**、*斜体*、~~删除~~ 与 `inline`。',
        '',
        '- 第一项',
        '  - 子项 [发布页](https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.66)',
        '- [x] 已完成',
        '- [ ] 待办',
        '',
        '1. 有序一',
        '2. 有序二',
        '',
        '| 场景 | 结果 | 数量 |',
        '| --- | :---: | ---: |',
        '| 流式 | **通过** | 12 |',
        '',
        '```ts',
        'const version = "0.1.66"',
        '```',
        '',
        '---',
      ].join('\n'),
    )
    expect(html).toContain('<h1 class="release-heading release-h1">InkCube v0.1.66 · 更新中心</h1>')
    expect(html).toContain('<h2 class="release-heading release-h2">变更</h2>')
    expect(html).toContain('<blockquote class="release-quote">')
    expect(html).toContain('<strong>修复版</strong>')
    expect(html).toContain('<code class="release-inline-code">1.1.1</code>')
    expect(html).toContain('<strong>加粗</strong>')
    expect(html).toContain('<em>斜体</em>')
    expect(html).toContain('<del>删除</del>')
    expect(html).toContain('<code class="release-inline-code">inline</code>')
    expect(html).toContain('<ul class="release-list">')
    expect(html).toContain('<ul class="release-list release-list-nested">')
    expect(html).toContain('<ol class="release-list">')
    expect(html).toContain('class="release-note-link"')
    expect(html).toContain('data-release-link="1"')
    expect(html).toContain('release-task is-done')
    expect(html).toContain('release-task ')
    expect(html).toContain('<div class="release-table-wrap">')
    expect(html).toContain('class="release-align-center"')
    expect(html).toContain('class="release-align-right"')
    expect(html).toContain('<strong>通过</strong>')
    expect(html).toContain('<div class="release-code-block">')
    expect(html).toContain('<span>ts</span>')
    expect(html).toContain('const version = &quot;0.1.66&quot;')
    expect(html).toContain('<hr class="release-rule">')
  })

  it('转义原始 HTML，拒绝 javascript/data 链接并保留图片为文字提示', () => {
    const html = renderReleaseNotes(
      [
        '<script>alert(1)</script>',
        '',
        '<img src=x onerror=alert(1)>',
        '',
        '[危险](javascript:alert(1)) 与 [数据](data:text/html,boom) 与 [安全](https://example.com/a?b=1&c=2)',
        '',
        '![截图](https://evil.example/x.png)',
        '',
        '`<b>code</b>` 与 **<i>tag</i>**',
      ].join('\n'),
    )
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('data:text/html')
    expect(html).not.toContain('<b>code</b>')
    expect(html).not.toContain('<i>tag</i>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).toContain('安全')
    expect(html).toContain('href="https://example.com/a?b=1&amp;c=2"')
    expect(html).toContain('图片：截图')
    expect(html).toContain('&lt;b&gt;code&lt;/b&gt;')
    expect(html).toContain('&lt;i&gt;tag&lt;/i&gt;')
  })

  it('支持 CRLF、空内容、转义字符与未闭合代码块', () => {
    expect(renderReleaseNotes('')).toBe('')
    expect(renderReleaseNotes('   \n\n')).toBe('')
    const html = renderReleaseNotes('第一行\\*字面星号\\*\r\n\r\n第二段\n\n```\nconst a = 1')
    expect(html).toContain('第一行*字面星号*')
    expect(html).toContain('第二段')
    expect(html).toContain('<pre class="release-code"><code>const a = 1</code></pre>')
    expect(escapeReleaseHtml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;',
    )
  })

  it('设置页摘要去除 Markdown 标记并截断', () => {
    expect(
      releaseNotesExcerpt(
        '# InkCube v0.1.66\n\n> **新更新中心**：[发布说明](https://example.com) 与 `代码`\n\n- 列表项',
        100,
      ),
    ).toBe('InkCube v0.1.66 新更新中心：发布说明 与 代码 列表项')
    expect(
      releaseNotesExcerpt(
        '# InkCube v0.1.66\n\n> **新更新中心**：[发布说明](https://example.com) 与 `代码`\n\n- 列表项',
        20,
      ),
    ).toHaveLength(21)
    expect(releaseNotesExcerpt('', 30)).toBe('')
  })
})

describe('更新展示格式化', () => {
  it('字节、速度、日期与中文标签', () => {
    expect(formatUpdateBytes(undefined)).toBe('0 B')
    expect(formatUpdateBytes(512)).toBe('512 B')
    expect(formatUpdateBytes(2048)).toBe('2.0 KB')
    expect(formatUpdateBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatUpdateBytes(2 * 1024 * 1024 * 1024)).toBe('2.00 GB')
    expect(formatUpdateSpeed(0)).toBe('—')
    expect(formatUpdateSpeed(1024 * 1024)).toBe('1.0 MB/s')
    expect(formatUpdateDate(undefined)).toBe('—')
    expect(formatUpdateDate('not-a-date')).toBe('—')
    expect(formatUpdateDate('2026-12-16T12:00:00.000Z')).toMatch(/^2026-12-16 \d{2}:\d{2}$/u)
    expect(updatePhaseLabel('available')).toBe('发现新版本')
    expect(updatePhaseLabel('downloading')).toBe('正在下载')
    expect(updatePhaseLabel('downloaded')).toBe('更新已下载')
    expect(updatePhaseLabel('scheduled')).toBe('已安排安装')
    expect(updatePhaseLabel('error')).toBe('检查失败')
    expect(updateAssetKindLabel('windows')).toBe('Windows')
    expect(updateAssetKindLabel('macos')).toBe('macOS')
    expect(updateAssetKindLabel('linux')).toBe('Linux')
    expect(updateAssetKindLabel('metadata')).toBe('元数据')
    expect(updateAssetKindLabel('other')).toBe('文件')
    expect(updatePlatformLabel('win32')).toBe('Windows')
    expect(updatePlatformLabel('darwin')).toBe('macOS')
    expect(updatePlatformLabel('linux')).toBe('Linux')
    expect(updatePlatformLabel('freebsd')).toBe('freebsd')
    expect(updatePlatformLabel(undefined)).toBe('当前平台')
  })
})
