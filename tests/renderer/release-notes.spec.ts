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

  it('渲染 GitHub Atom/electron-updater 返回的 HTML 发布说明', () => {
    const html = renderReleaseNotes(
      [
        '<h1>InkCube v0.1.68 · <code>Update</code></h1>',
        '<blockquote><p><strong>修复发行版</strong> ｜ 规则包 <code>1.1.1</code></p></blockquote>',
        '<p>普通段落 <strong>加粗</strong>、<em>斜体</em>、<del>删除</del> 与 <code>inline &lt;tag&gt;</code>。</p>',
        '<ul>',
        '<li>第一项</li>',
        '<li>第二项<ul><li>子项 <a href="https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.68?x=1&amp;y=2">发布页</a></li></ul></li>',
        '<li class="task-list-item"><input type="checkbox" disabled checked> 已完成</li>',
        '<li><input type="checkbox"> 待办</li>',
        '</ul>',
        '<ol start="3"><li>有序三</li><li>有序四</li></ol>',
        '<table><thead><tr><th align="left">场景</th><th align="center">结果</th><th align="right">数量</th></tr></thead>',
        '<tbody><tr><td align="left">流式</td><td align="center"><strong>通过</strong></td><td align="right">12</td></tr></tbody></table>',
        '<pre lang="ts"><code>const version = &quot;0.1.68&quot;\nif (a &lt; b) ok()</code></pre>',
        '<p><img src="https://evil.example/x.png" alt="截图"></p>',
        '<hr>',
      ].join(''),
    )
    expect(html).toContain(
      '<h1 class="release-heading release-h1">InkCube v0.1.68 · <code class="release-inline-code">Update</code></h1>',
    )
    expect(html).toContain('<blockquote class="release-quote"><p class="release-paragraph">')
    expect(html).toContain('<strong>修复发行版</strong>')
    expect(html).toContain('<strong>加粗</strong>')
    expect(html).toContain('<em>斜体</em>')
    expect(html).toContain('<del>删除</del>')
    expect(html).toContain('<code class="release-inline-code">inline &lt;tag&gt;</code>')
    expect(html).toContain('<ul class="release-list">')
    expect(html).toContain('<ul class="release-list release-list-nested">')
    expect(html).toContain(
      'href="https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.68?x=1&amp;y=2"',
    )
    expect(html).toContain('data-release-link="1"')
    expect(html).toContain('class="release-task is-done"')
    expect(html).toContain('class="release-task "')
    expect(html).toContain('<ol class="release-list" start="3">')
    expect(html).toContain('<div class="release-table-wrap"><table class="release-table">')
    expect(html).toContain('<th class="release-align-left">')
    expect(html).toContain('<th class="release-align-center">')
    expect(html).toContain('<th class="release-align-right">')
    expect(html).toContain('<td class="release-align-center"><strong>通过</strong></td>')
    expect(html).toContain('<div class="release-code-block">')
    expect(html).toContain('<span>ts</span>')
    expect(html).toContain('const version = &quot;0.1.68&quot;')
    expect(html).toContain('if (a &lt; b) ok()')
    expect(html).toContain('<span class="release-note-image"')
    expect(html).toContain('图片：截图')
    expect(html).not.toContain('<img')
    expect(html).toContain('<hr class="release-rule">')
  })

  it('HTML 发布说明只保留白名单标签，过滤脚本/事件/危险协议并解码实体', () => {
    const html = renderReleaseNotes(
      [
        '<!-- <p>注释不显示</p> -->',
        '<h2>安全</h2>',
        '<script>alert(1)</script>',
        '<style>body{display:none}</style>',
        '<p onclick="x()">正文 <a href="javascript:alert(1)" onclick="x()">坏链</a> ',
        '<a href="data:text/html,boom">数据链</a> ',
        '<a href="https://example.com/ok" onmouseover="x()">好链</a> ',
        '&lt;b&gt;实体&amp;文本&#39;!</p>',
        '<img src="https://evil.example/x.png" onerror="alert(1)" alt="远端图">',
        '<svg><script>alert(2)</script></svg>',
        '<iframe src="https://evil.example"></iframe>',
        '<p>1 &lt; 2 &amp;&amp; 3 &gt; 2</p>',
        '<p>未闭合 <strong>加粗</p>',
      ].join(''),
    )
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<style')
    expect(html).not.toContain('<svg')
    expect(html).not.toContain('<iframe')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('onmouseover')
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('data:text/html')
    expect(html).not.toContain('alert(1)')
    expect(html).not.toContain('注释不显示')
    expect(html).toContain('<h2 class="release-heading release-h2">安全</h2>')
    expect(html).toContain('坏链')
    expect(html).toContain('数据链')
    expect(html).toContain(
      '<a class="release-note-link" href="https://example.com/ok" data-release-link="1" rel="noreferrer noopener">好链</a>',
    )
    expect(html).toContain('&lt;b&gt;实体&amp;文本&#39;!')
    expect(html).toContain('图片：远端图')
    expect(html).toContain('<p class="release-paragraph">1 &lt; 2 &amp;&amp; 3 &gt; 2</p>')
    expect(html).toContain('<p class="release-paragraph">未闭合 <strong>加粗</strong></p>')
  })

  it('HTML 发布说明摘要去除标签并解码实体、截断', () => {
    const html =
      '<h1>InkCube v0.1.68 · 修复</h1><p>普通 <strong>加粗</strong> 与 <code>代码</code> 和 <img alt="截图"></p><script>secret</script>'
    expect(releaseNotesExcerpt(html, 100)).toBe(
      'InkCube v0.1.68 · 修复 普通 加粗 与 代码 和 图片：截图',
    )
    expect(releaseNotesExcerpt(html, 12)).toHaveLength(13)
    expect(releaseNotesExcerpt('<h1>只有标题</h1>', 4)).toBe('只有标题')
    expect(releaseNotesExcerpt('<p>&nbsp;</p><script>x</script>', 10)).toBe('')
    expect(renderReleaseNotes('<!-- c -->\n<h2>HTML</h2><p>正文</p>')).toContain(
      '<h2 class="release-heading release-h2">HTML</h2>',
    )
    expect(renderReleaseNotes('<p>仅段落</p>')).toContain('<p class="release-paragraph">仅段落</p>')
    expect(renderReleaseNotes('<p>   </p>')).toBe('')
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
