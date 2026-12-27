# 第三方插件开发、打包与 GitHub 发布

> 适用版本：InkCube `0.1.41` ｜ 插件 API：`inkcube/v1` ｜ 市场协议：`inkcube/plugin-release@1`

本文是第三方插件作者的完整手册：从本地开发、校验、签名、打包，到用 GitHub topic `inkcube-plugin` 发布、被发现、安装、升级与卸载。

---

## 0. 先看结论

一个可被 InkCube 市场发现的第三方插件，需要同时满足：

1. 公开 GitHub 仓库带 topic **`inkcube-plugin`**（不要是 fork / archived / disabled）。
2. 仓库根目录有 `plugin.yaml`，`repository` 与真实仓库 URL 一致。
3. 发布一个 **latest Release**，tag 为 `v<semver>`。
4. Release 里至少包含三个资产：
   - `inkplugin.json`：市场元数据；
   - `<plugin-id>-<version>.inkpkg`：插件包；
   - `SHA256SUMS.txt`：归档校验和。
5. Release 不是 draft / prerelease；`releases/latest` 必须能取到这份 Release。

最短命令链（在 InkCube 仓库内执行）：

```bash
pnpm plugin:validate /path/to/my-plugin --strict
pnpm plugin:seal /path/to/my-plugin
INKCUBE_PLUGIN_SIGNING_KEY=./signing-key.pem pnpm plugin:sign /path/to/my-plugin
pnpm plugin:release /path/to/my-plugin /path/to/release-output
gh release create v0.1.0 /path/to/release-output/* --title "v0.1.0"
```

> `plugin:release` 会重新打包，因此 `plugin:seal` 必须在打包前执行，且 `plugin:seal` 在源码改动后可直接重算并写回新的 `checksum` / `packageChecksum`（无需先手改旧摘要）；`plugin:sign` 必须放在 `plugin:seal` 之后，因为签名载荷覆盖 `publicKey` / `keyId` / `checksum` / `packageChecksum` 等除 `signature` 外的全部清单字段，而 `packageChecksum` 不包含 `plugin.yaml` 自身。推荐顺序：**validate → seal → sign → release**。

---

## 1. 市场是怎么工作的

### 1.1 默认来源：GitHub topic

自 `0.1.34` 起，默认插件源是：

```text
github-topic:inkcube-plugin
```

应用打开「插件台 → 插件市场」或点击「刷新市场」时：

1. 调用 GitHub Search API：
   `GET https://api.github.com/search/repositories?q=topic:inkcube-plugin&sort=updated&order=desc`
2. 过滤 private、fork、archived、disabled 仓库；
3. 对每个仓库读取 latest Release 的元数据：
   `https://github.com/<owner>/<repo>/releases/latest/download/inkplugin.json`
4. 用元数据里的 `repository` 与发现仓库做绑定校验；
5. 把同仓库 Release 的 `<plugin-id>-<version>.inkpkg` 作为下载地址；
6. 安装时先校验归档 SHA256，再校验包内 `plugin.yaml` / `checksum` / `packageChecksum` / 可选签名。

市场列表在内存中缓存 **60 秒**；点击「刷新市场」会绕过缓存。

### 1.2 旧地址说明

`0.1.33` 及更早版本内置的：

```text
https://plugins.inkcube.app/index/v1.json
```

是一个**占位域名，从未真实存在**（DNS 不解析）。旧版本实际上一直回退到随包内置的 `resources/plugin-registry.json`。`0.1.34` 起：

- 默认改为 GitHub topic；
- 旧设置中的该 URL 会在加载/保存时自动迁移为 `github-topic:inkcube-plugin`；
- 不再把虚构域名写进新文档或默认值。

### 1.3 插件源类型

设置页「插件市场源」支持：

| 值 | 行为 |
| --- | --- |
| `github-topic:inkcube-plugin` | 默认；GitHub topic 发现 + Release 安装 |
| `https://github.com/topics/inkcube-plugin` | 与上一行等价，便于直接粘贴 topic 页面 |
| `https://…/index.json` | 自建静态 JSON 索引，兼容旧市场格式 |
| `off` | 不发起在线市场请求，只显示随包内置官方目录 |

环境变量 `INKCUBE_PLUGIN_REGISTRY` 优先于设置页。GitHub API 额度不足时，可设置只读 Token：

```bash
INKCUBE_GITHUB_TOKEN=ghp_xxx
```

Token 只用于 GitHub Search API，不会写入设置、日志或插件包。没有 Token 时，GitHub 搜索限额约为 10 次/分钟。

### 1.4 离线回退

GitHub / 自定义索引不可达、超时、返回结构错误，或 GitHub topic 暂无有效插件时：

- 应用不会阻断插件台；
- 自动回退到随包 `resources/plugin-registry.json` 中的 **12 个官方内置插件**；
- 运行日志 `logs/inkcube.log` 记录回退原因；
- 已在本地安装的第三方插件不受影响。

---

## 2. 开发环境与目录

### 2.1 环境要求

- Node.js **≥ 24.9**
- pnpm **≥ 11**
- InkCube **≥ 0.1.41**（使用 0.1.41 SDK 新能力时，宿主版本必须满足插件 `engines.inkcube`）

### 2.2 推荐目录

```text
my-plugin/
  plugin.yaml
  package.json
  src/
    index.ts
  assets/
  README.md
  LICENSE
  CHANGELOG.md
```

最低要求：

- `plugin.yaml` 是唯一权威清单；
- `plugin.yaml` 必须位于包根目录；
- `entry.host` 必须位于插件目录内；
- 不允许符号链接；
- `package.json` 版本必须与 `plugin.yaml` 一致（`--strict` 会检查）。

### 2.3 使用 InkCube 的发布工具

发布工具目前随 InkCube 仓库提供：

```bash
git clone https://github.com/ThzxxArt/InkCube.git
cd InkCube
pnpm install
pnpm plugin:validate /path/to/my-plugin --strict
```

独立插件仓库推荐在 GitHub Actions 中同时 checkout InkCube 与插件仓库；见 §8.4 的工作流模板。

### 2.4 本地开发模式

在 InkCube 设置页开启「开发者模式」，或：

```bash
INKCUBE_UNSAFE_DEV=1 pnpm dev
# 或
pnpm dev -- --unsafe-dev
```

开发模式会：

- 扫描 `INKCUBE_DEV_PLUGIN_DIR` 指定的目录；
- 监听 `.js/.mjs/.cjs/.ts/.json/.yaml` 变化并热重载；
- 允许装载 `examples/plugins` 示例；
- 连续 3 次热重载失败自动禁用插件并写审计。

示例：

```bash
INKCUBE_DEV_PLUGIN_DIR=/path/to/my-plugin pnpm dev
```

---

## 3. `plugin.yaml` 完整参考

### 3.1 最小清单

```yaml
apiVersion: inkcube/v1
id: ink-plugin-dialogue-rhythm
name: 对话节奏检查
version: 0.1.0
kind: [gate]
description: 检查长对话与信息密度，给出可执行的拆分建议。
category: 写作辅助
tags: [对话, 节奏]
homepage: 'https://github.com/example/inkcube-plugin-dialogue'
repository: 'https://github.com/example/inkcube-plugin-dialogue'
author: { name: 林深, url: 'https://github.com/example' }
license: MIT
engines:
  inkcube: '>=0.1.41 <2.0.0'
  node: '>=24.9.0'
entry:
  host: ./src/index.ts
permissions: {}
config:
  defaults: {}
trust:
  checksum: 'sha256:<入口文件摘要>'
  packageChecksum: 'sha256:<包内容摘要>'
```

### 3.2 字段说明

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `apiVersion` | 是 | 固定 `inkcube/v1` |
| `id` | 是 | `ink-plugin-<slug>`，小写字母/数字/连字符，2–40 字符 |
| `name` | 是 | 展示名，≤ 40 字 |
| `version` | 是 | 合法 semver；升级判断按 semver 比较 |
| `kind` | 是 | 非空数组：`provider:llm`、`provider:store`、`tool`、`agent`、`stage`、`gate`、`rulepack`、`ui`、`exporter`、`theme` |
| `description` | 市场建议必填 | ≤ 200 字；GitHub 市场发布要求存在 |
| `category` / `tags` | 否 | 市场分类与标签；tags ≤ 12 个 |
| `homepage` / `repository` | GitHub 市场必填 `repository` | `repository` 必须等于发现仓库 URL |
| `author.name` | 严格发布建议 | 缺失时只告警 |
| `license` | 严格发布建议 | 缺失时只告警 |
| `engines.inkcube` / `engines.node` | 是 | semver 范围；不满足直接拒绝装载 |
| `entry.host` | 是 | 插件宿主侧入口，必须在插件目录内 |
| `entry.ui` | 否 | 当前只做声明式 UI，不执行第三方 Vue/ESM 组件 |
| `permissions` | 否 | 缺省按全空归一化 |
| `config.defaults` | 否 | 传给 `ctx.pluginConfig`；`config.schema` 暂不执行 |
| `trust.*` | 否 | 入口/包摘要与可选 ed25519 签名 |

### 3.3 权限

```yaml
permissions:
  fs:
    read: ['$plugin/**']
    write: ['$plugin/**']
  net: ['api.example.com']
  db:
    read: ['chapters']
    write: ['plugin_state']
  llm:
    budget: { maxCallsPerChapter: 10 }
  ui:
    slots: ['quality.column', 'stage.views']
  secrets: ['keychain://my-plugin/api-key']
```

| 权限 | 运行时现状 |
| --- | --- |
| `fs.read` / `fs.write` | 经 `ctx.fs` 白名单；`$plugin/**` 只匹配当前插件目录，`$project/**` 当前解析为 `userData` |
| `net` | 经 `ctx.net.fetchText`；必须声明域名，默认 15s 超时 / 单次 4MB，禁止自动重定向 |
| `db` / `llm` | 清单预留；当前 SDK 尚未暴露运行时 API |
| `ui.slots` | 只有 `ui` / `theme` 等声明式贡献点；渲染进程不执行第三方组件代码 |
| `secrets` | `ctx.secrets.get()` 只返回 `{ ref, redacted: true }`，不返回明文 |

安装/升级时，宿主只对**新增权限**弹一次 G-E 授权；授权记录写入 `plugin-approvals.json`。插件后续新增权限会再次确认。

> 安全边界：插件宿主进程是 `child_process.fork`，不是 OS 级权限沙箱。原生 `node:fs` / `fetch` 仍可绕过 `ctx` 代理。只安装你信任的插件。

### 3.4 清单签名

可选 ed25519 签名：

```yaml
trust:
  signature: 'ed25519:<base64 signature>'
  publicKey: 'ed25519:<base64 SPKI DER>'
  keyId: 'ed25519:sha256:<SPKI DER sha256>'
```

签名载荷是**仅排除 `trust.signature` 自身后的稳定键序 JSON**：`trust.publicKey`、`trust.keyId`、`trust.checksum`、`trust.packageChecksum` 以及权限、入口、版本等全部可执行契约都在签名覆盖范围内，篡改入口/整包摘要或替换公钥都会导致验签失败。验签失败、`keyId` 与公钥指纹不一致、安装后 `keyId` 变化都会拒绝装载。

生成签名：

```bash
# PKCS8 PEM 文件
INKCUBE_PLUGIN_SIGNING_KEY=./signing-key.pem pnpm plugin:sign /path/to/my-plugin

# 或 PKCS8 DER 的 base64
INKCUBE_PLUGIN_SIGNING_KEY="$(base64 -w0 signing-key.der)" pnpm plugin:sign /path/to/my-plugin
```

签名仍是可选项；未签名插件依赖：

- 市场/Release 归档 SHA256；
- `trust.checksum`；
- `trust.packageChecksum`；
- 安装时记录的 `plugin.yaml` 字节摘要（TOFU，首次信任）；
- 本地 G-E 权限审批。

完整发布者公钥信任库/强制签名尚未实现，见 `docs/deviations.md` #9。

---

## 4. 插件入口示例

### 4.1 门控插件

`src/index.ts`：

```ts
import { defineGate, definePlugin } from '@inkcube/sdk'

export const dialogueGate = defineGate({
  id: 'XG-market-dialogue',
  title: '对话节奏与信息密度检查',
  severity: 'advisory',
  order: 111,
  appliesTo: ['P3', 'P4', 'P5'],
  rules: [
    {
      code: 'R-L-09',
      pattern: '[“"][^”"\\n]{80,}[”"]',
      flags: 'u',
      message: '单段对话过长，建议拆分动作与停顿',
      severity: 'advisory',
    },
  ],
})

export default definePlugin({
  id: 'ink-plugin-dialogue-rhythm',
  name: '对话节奏检查',
  version: '0.1.0',
  kinds: ['gate'],
  apply(ctx) {
    ctx.registerGate(dialogueGate)
    ctx.log('dialogue gate registered')
  },
})
```

### 4.2 工具插件

```ts
import { definePlugin, defineTool } from '@inkcube/sdk'

export default definePlugin({
  id: 'ink-plugin-word-count',
  name: '字数统计工具',
  version: '0.1.0',
  kinds: ['tool'],
  apply(ctx) {
    ctx.registerTool(
      defineTool({
        name: 'plugin.wordCount',
        title: '统计字数',
        description: '返回当前章节字数；不修改正文。',
        scopes: ['chapter:read'],
        idempotent: true,
        validate: (args) => {
          const value = (args as { chapterNo?: unknown }).chapterNo
          return (
            value === undefined ||
            (typeof value === 'number' && Number.isInteger(value) && value > 0)
          )
        },
        async handler(args, toolCtx) {
          const chapterNo = Number((args as { chapterNo?: number }).chapterNo ?? toolCtx.chapterNo)
          if (!chapterNo) {
            return {
              ok: false,
              error: { code: 'INK_SCHEMA_FIELD_MISSING', message: '缺少章节号', hint: '传入 chapterNo' },
            }
          }
          return { ok: true, value: { chapterNo } }
        },
      }),
    )
  },
})
```

### 4.3 约束

- 每个插件工具 ≤ 200、Agent ≤ 100、门控 ≤ 200、阶段 ≤ 100、UI 贡献点 ≤ 500；
- 工具必须返回合法 `ToolResult`，否则归一化为 `INK_PLUGIN_CRASHED`；
- 随包内置插件或官方仓库升级版的视图可以通过 `window.ink.plugins.invokeTool` 调用**该插件**注册的工具；请求经主进程 zod 校验、`ToolDefinition.validate` 与 `ToolResult` 归一化，项目 ID 只做存在性校验，不会自动读取正文。第三方插件的工具不允许从渲染进程直接调用，仍由插件通过 `ctx.invokeTool` 或 Agent 工具循环使用。
- 所有副作用必须通过 `ctx.effect()` 注册，保证卸载可逆；
- 不得直接写 `chapters/`、`ledger_*`、`inkcube.db`；
- 不得注册同名 blocking 门控绕过审查；
- 日志不得输出正文片段超过 200 字。

### 4.4 SDK 运行时契约（0.1.41+）

- `definePlugin` / `defineTool` / `defineAgent` / `defineGate` / `defineStage` / `defineUi` 会在模块加载时校验字段；非法定义直接抛错，不会进入 `apply`。
- 入口 `definePlugin` 的 `id` / `name` / `version` 必须与 `plugin.yaml` 一致；不一致时沙箱与非沙箱装载都会拒绝。
- `ctx.fs` 提供 `readFile` / `writeFile` / `exists` / `readJson` / `writeJson`；JSON helper 仍受同一 `fs.read` / `fs.write` 白名单约束。
- `ctx.net` 提供 `fetchText` / `fetchJson`，支持 `method` / `headers` / `body` / `secretRef` / `secretHeader` / `secretPrefix`；仍然只允许声明过的域名，默认 15s 超时、单次 4MB 响应上限、请求体 1MB 上限且不跟随重定向。
- `secretRef` 会让宿主从密钥库取明文并代填请求头，插件只能拿到响应；密钥不会出现在 `ctx` 返回值、日志或导出包中。`secretHeader` 默认 `Authorization`，`secretPrefix` 可用于 `Bearer ` 等前缀。
- `ctx.secrets.has(ref)` 检查引用是否已授权且密钥真实存在；`ctx.secrets.get(ref)` 仍只返回 `{ ref, redacted }` 句柄。
- `definePlugin<TConfig>` 可为 `apply(ctx, config)` 与 `ctx.pluginConfig` 提供配置类型；运行时配置仍来自 `plugin.yaml` 的 `config.defaults`。
- `ToolDefinition.validate` 会在 handler 前执行；失败返回 `INK_SCHEMA_FIELD_MISSING`。沙箱外部调用、插件内 `ctx.invokeTool` 与非沙箱调用使用同一语义。
- `ctx.invokeTool(name, args, ctx)` 在沙箱中不仅能看到本插件工具，也能通过宿主 RPC 调用其它已注册插件的工具；找不到时返回 `INK_TOOL_NOT_FOUND`。
- 渲染进程的 `plugins.invokeTool` 只开放随包内置插件或官方仓库升级版工具，走同一套 `validate` / `ToolResult` 语义；它是官方视图的确定性分析入口，不是第三方 UI 执行通道。
- 同一插件重复注册同名工具、或同 slot 同 id 的 UI 贡献点，会在 `apply` 阶段立即失败。
- `ctx.manifest` 与 `ctx.permissions` 是深冻结快照；不要尝试修改它们来增加 kind 或权限。
- 日志提供 `ctx.log`（info）/ `ctx.warn` / `ctx.error`；非沙箱宿主会覆盖插件传入的 `plugin` 字段，归属不可伪造。
- `ctx.effect` 的 disposer 抛错不会中断其它 disposer；错误会写日志后继续清理。

---

## 5. 本地校验与摘要

### 5.1 校验

```bash
pnpm plugin:validate /path/to/my-plugin
pnpm plugin:validate /path/to/my-plugin --strict
pnpm check:plugins
```

`--strict` 要求：

- `trust.packageChecksum` 已声明且匹配；
- `package.json` 版本与 `plugin.yaml` 一致；
- 签名（若有）验签通过。

仍只告警的项：

- 入口 checksum 缺失或 `sha256:dev-placeholder`；
- 缺少 `author.name` / `license` / `description`。

发布到 GitHub 前，请把告警清零或明确接受。

### 5.2 写回摘要

```bash
pnpm plugin:seal /path/to/my-plugin
```

会保留 YAML 注释，写入：

```yaml
trust:
  checksum: 'sha256:<入口文件>'
  packageChecksum: 'sha256:<除 plugin.yaml / node_modules / .git 外的包内容>'
```

只查看不写回：

```bash
pnpm plugin:checksum /path/to/my-plugin
```

### 5.3 摘要覆盖范围

| 字段 | 覆盖范围 |
| --- | --- |
| `trust.checksum` | 入口文件 |
| `trust.packageChecksum` | 除根 `plugin.yaml`、根 `node_modules`、`.git` / `.staging` / `.backup` 外的全部文件 |
| Release `.inkpkg` SHA256 | 整个 ZIP 归档 |

三层都通过，才能说明“市场声明的包”和“实际安装的包”一致。

---

## 6. 打包

```bash
pnpm plugin:pack /path/to/my-plugin
pnpm plugin:pack /path/to/my-plugin /tmp/my-plugin.inkpkg --strict
```

输出示例：

```json
{
  "status": "ok",
  "archive": "/path/to/dist/ink-plugin-dialogue-rhythm-0.1.0.inkpkg",
  "bytes": 2019,
  "checksum": "sha256:<整个 .inkpkg>",
  "packageChecksum": "sha256:<包内容>",
  "entryChecksum": "sha256:<入口文件>"
}
```

`.inkpkg` 是 ZIP 容器，安装器会：

- 拒绝绝对路径、`..`、盘符路径；
- 拒绝符号链接；
- 限制文件数 ≤ 5000；
- 限制解压后体积 ≤ 200MB；
- 校验入口真实路径仍在插件目录内；
- 校验 `entry.host` / `trust.checksum` / `trust.packageChecksum` / 签名；
- 先复制到 `.staging` 并二次校验，再原子替换 `id@version`。

---

## 7. GitHub 发布

### 7.1 仓库设置

1. 创建**公开**仓库；
2. 仓库根目录放 `plugin.yaml`、`package.json`、`src/` 等；
3. 在仓库 **About → Topics** 添加 `inkcube-plugin`；
4. `plugin.yaml.repository` 必须填写该仓库 URL，例如：
   `https://github.com/alice/inkcube-plugin-dialogue`；
5. 不要使用 fork 仓库发布；fork 会被市场过滤。

### 7.2 版本与 tag

- `plugin.yaml.version` 与 `package.json.version` 必须一致；
- Release tag 必须是 `v<version>`，例如 `v0.1.0`；
- 升级判断使用 semver：`0.1.1 > 0.1.0`，预发布版本按 semver 规则比较；
- 发布后不要删除旧 tag；需要回滚时优先发布新的修复版本，或让用户本地安装旧 `.inkpkg`。

### 7.3 Release 资产

每个 latest Release 必须包含：

| 资产 | 说明 |
| --- | --- |
| `inkplugin.json` | 市场元数据，见 §7.4 |
| `<plugin-id>-<version>.inkpkg` | 插件包，文件名必须完全匹配 |
| `SHA256SUMS.txt` | 建议提供，便于人工核对 |

> 下载地址由应用按 `<id>-<version>.inkpkg` 自动拼接：
> `https://github.com/<owner>/<repo>/releases/latest/download/<id>-<version>.inkpkg`
> 因此文件名不能改。

### 7.4 `inkplugin.json`

```json
{
  "schema": "inkcube/plugin-release@1",
  "id": "ink-plugin-dialogue-rhythm",
  "name": "对话节奏检查",
  "version": "0.1.0",
  "description": "检查长对话与信息密度，给出可执行的拆分建议。",
  "author": "林深",
  "kinds": ["gate"],
  "permissions": {},
  "license": "MIT",
  "engines": { "inkcube": ">=0.1.41 <2.0.0", "node": ">=24.9.0" },
  "category": "写作辅助",
  "tags": ["对话", "节奏"],
  "homepage": "https://github.com/alice/inkcube-plugin-dialogue",
  "repository": "https://github.com/alice/inkcube-plugin-dialogue",
  "changelog": "0.1.0 · 首个版本",
  "checksum": "sha256:<整个 .inkpkg 的 SHA256>",
  "publishedAt": "2026-12-10T00:00:00.000Z"
}
```

规则：

- `repository` 必须与发现仓库一致，否则该条目被跳过；
- `checksum` 必须是 64 位小写 sha256；
- `id` / `version` 必须与 `inkplugin.json` 和 Release 资产文件名一致；
- `permissions` 只用于市场展示；安装授权以包内 `plugin.yaml` 为准；
- `verified` 不由作者填写；应用只把官方 owner（`ThzxxArt`）标记为“官方验证”，其余均为“社区插件”。

### 7.5 用 `plugin:release` 生成资产

```bash
pnpm plugin:release /path/to/my-plugin /path/to/release-output
```

输出：

```text
release-output/
  ink-plugin-dialogue-rhythm-0.1.0.inkpkg
  inkplugin.json
  SHA256SUMS.txt
```

命令会：

1. 以 `--strict` 校验；
2. 检查 `description` 与 `repository`；
3. 打包 `.inkpkg`；
4. 写入 `checksum`、`publishedAt`、`repository`；
5. 生成 `SHA256SUMS.txt`。

可选环境变量：

```bash
INKCUBE_PLUGIN_CHANGELOG='0.1.0 · 首个版本；新增对话节奏门控' \
  pnpm plugin:release /path/to/my-plugin /path/to/release-output
```

### 7.6 手动发布

```bash
gh release create v0.1.0 release-output/* \
  --repo alice/inkcube-plugin-dialogue \
  --title "v0.1.0" \
  --notes "首个版本"
```

确认：

```bash
gh release view v0.1.0 --repo alice/inkcube-plugin-dialogue --json isDraft,isPrerelease,assets
```

`isDraft=false`、`isPrerelease=false`，且资产名完全匹配。

### 7.7 GitHub Actions 自动发布

在插件仓库 `.github/workflows/release.yml`：

```yaml
name: Release plugin

on:
  push:
    tags: ['v*']

permissions:
  contents: write

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout plugin
        uses: actions/checkout@v7

      - name: Checkout InkCube tooling
        uses: actions/checkout@v7
        with:
          repository: ThzxxArt/InkCube
          path: .inkcube
          ref: v0.1.41

      - uses: pnpm/action-setup@v6
      - uses: actions/setup-node@v7
        with:
          node-version: 24

      - name: Install tooling
        run: pnpm install --frozen-lockfile
        working-directory: .inkcube

      - name: Build release assets
        run: |
          pnpm plugin:release "$GITHUB_WORKSPACE" "$GITHUB_WORKSPACE/release-output"
        working-directory: .inkcube

      - name: Publish GitHub Release
        uses: softprops/action-gh-release@v2
        with:
          files: release-output/*
          generate_release_notes: true
```

注意：

- `plugin:release` 的第二个参数是**输出目录**，不是文件；
- `working-directory` 必须是 InkCube 仓库，否则找不到 workspace 依赖；
- tag 必须与 `plugin.yaml.version` 一致；
- 发布后 GitHub Search 有延迟，应用最多等待 60 秒缓存或手动刷新。

---

## 8. 安装、升级与卸载

### 8.1 发现

应用在插件市场显示：

- 名称、id、版本、说明、作者、分类、标签；
- `GitHub 社区` / `自定义索引` / `内置目录` 来源标签；
- 官方验证 / 社区插件；
- SHA256 状态、权限风险摘要、兼容范围；
- 已安装版本与可用更新。

### 8.2 安装

点击「安装」后：

1. `marketEntries()` 找到条目；
2. 下载 `.inkpkg`（HTTPS，30s 超时，≤ 50MB）；
3. 校验 Release 归档 SHA256；
4. 解压并校验路径/文件数/体积；
5. 校验包内清单 `id` / `version` / `repository` 与市场条目一致；
6. 校验入口/包摘要/签名；
7. 对新增权限触发 G-E 逐项确认；
8. 原子安装到 `<userData>/plugins/<id>@<version>`；
9. 记录 `plugin.yaml` 字节摘要、版本、可选 keyId；
10. 卸载旧版本运行时并装载新版本。

如果包内清单 id、版本或仓库与市场条目不一致，安装会被拒绝：

- `INK_PLUGIN_INCOMPATIBLE`：id/版本不一致；
- `INK_PLUGIN_SIGNATURE_INVALID`：仓库不一致、归档/包摘要/签名失败。

### 8.3 升级

- 市场版本 semver 高于已安装版本时显示「更新到 v…」；
- 「更新全部」逐个升级，单个失败不阻断其它插件；
- 升级会原子替换 `id@version`，失败恢复旧版本；
- 同一 id 只保留当前版本目录；
- 升级后权限只对**新增 key**再次确认；
- 运行时按版本变化自动重载。

跨仓库升级会被拒绝：市场条目声明 `repository` 时，必须与已安装清单 `repository` 一致。这样另一个仓库不能仅凭同名 id 接管升级；GitHub 条目的 `repository` 由发现仓库强制提供。

### 8.4 禁用与重载

- 禁用插件会移除 UI 贡献点、不再装载运行时；
- 重载会卸载后重新装载；连续 3 次失败自动禁用并写审计；
- 开发模式文件变化会自动重载。

### 8.5 卸载

- 只允许卸载 `source=installed` 的插件；
- 确认后删除所有 `<id>@<version>` 目录；
- 清除禁用状态、权限审批、清单摘要记录；
- 卸载运行时并按 `pluginId` 清理贡献点；
- 内置与示例插件不可卸载。

### 8.6 回滚

- 本地回滚：重新安装旧 `.inkpkg`（插件台「安装插件」）；
- 远端回滚：Releases 的 `latest` 始终指向最新发布；如果必须让市场回退，发布一个**更高版本号**的修复包，或让用户本地安装旧包；
- 不建议删除已发布的 Release/tag，会破坏已安装用户的更新判断与审计。

---

## 9. 自定义 JSON 索引（可选）

如果不想用 GitHub topic，仍可自建静态索引：

```json
{
  "schema": "inkcube/registry@1",
  "generatedAt": "2026-12-10T00:00:00.000Z",
  "plugins": [
    {
      "id": "ink-plugin-dialogue-rhythm",
      "name": "对话节奏检查",
      "version": "0.1.0",
      "description": "检查长对话与信息密度。",
      "author": "林深",
      "kinds": ["gate"],
      "permissions": {},
      "license": "MIT",
      "engines": { "inkcube": ">=0.1.41 <2.0.0", "node": ">=24.9.0" },
      "checksum": "sha256:<整个 .inkpkg>",
      "downloadUrl": "https://example.com/packages/ink-plugin-dialogue-rhythm-0.1.0.inkpkg",
      "repository": "https://github.com/alice/inkcube-plugin-dialogue",
      "category": "写作辅助",
      "tags": ["对话"],
      "changelog": "0.1.0 · 首个版本",
      "publishedAt": "2026-12-10T00:00:00.000Z"
    }
  ]
}
```

规则：

- `downloadUrl` 必须 HTTPS；仅 `localhost` / `127.0.0.1` / `::1` 允许 HTTP；
- 远端条目必须有真实 `checksum`；`sha256:dev-placeholder` 只允许随包内置条目；
- 自定义索引条目若声明 `repository`，包内清单也必须一致；
- 索引不可达时回退内置官方目录。

---

## 10. 安全模型与已知边界

### 10.1 已实现

- Release 归档 SHA256；
- 入口 checksum；
- 包级 `packageChecksum`（覆盖旁路 import）；
- 可选 ed25519 清单签名与 keyId 钉住；
- 安装记录 `plugin.yaml` 字节摘要，启动复核；
- 权限 key 与 G-E 审批记录启动复核；
- GitHub 发现仓库与元数据 `repository` 绑定；
- 包内清单 id/版本/仓库与市场条目绑定；
- 解压路径/数量/体积限制；
- 拒绝符号链接；
- 插件子进程崩溃隔离、贡献点回收、卸载兜底；
- 插件生命周期审计 `plugin-audit.jsonl`（1MB 轮转）。

### 10.2 尚未实现

- 强制所有插件签名；
- 发布者公钥信任库 / key 轮换；
- GitHub Asset API 的 `digest` 强制比对（当前以 `inkplugin.json` 的 `checksum` 为准）；
- 中心化人工审核 / 恶意插件下架机制；
- OS 级插件沙箱（原生 `node:fs` / `fetch` 仍可绕过 `ctx`）；
- 按书目录隔离 `$project`（当前是 `userData`）。

### 10.3 信任边界

- **GitHub 账号被攻陷**：攻击者可替换 Release 资产和 `inkplugin.json`。签名插件能降低风险，但公钥信任库尚未实现；请优先安装带签名且你已核对 keyId 的插件。
- **同名 id 跨仓库**：应用会优先官方 owner；两个社区仓库声明同一 id 时全部忽略。
- **市场元数据与包内权限不一致**：安装授权以包内 `plugin.yaml` 为准；市场卡片只作展示。
- **仓库迁移**：`repository` 变更会导致包内清单/市场条目不一致；请发布新 id 或明确迁移公告。

---

## 11. 故障排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 市场里看不到插件 | 仓库没有 `inkcube-plugin` topic；fork/archived；缓存未过期 | 添加 topic；确认公开且非 fork；点「刷新市场」 |
| `GitHub Release 元数据返回 404` | latest Release 没有 `inkplugin.json`，或 Release 是 draft/prerelease | 重新发布非 draft Release，上传 `inkplugin.json` |
| 安装 404 | 资产名不是 `<id>-<version>.inkpkg` | 用 `plugin:release` 生成，原样上传 |
| `插件包清单 id … 与市场条目 … 不一致` | 元数据/资产与实际包不一致 | 重新执行 `plugin:release`，不要手改元数据 |
| `插件包版本 … 与市场条目 … 不一致` | tag、`plugin.yaml`、`inkplugin.json` 版本不一致 | 三处统一为同一 semver |
| `插件包仓库 … 与市场来源 … 不一致` | `plugin.yaml.repository` 不是发现仓库 | 改成真实仓库 URL 并重新发布 |
| `插件入口 checksum 校验失败` | `trust.checksum` 过期 | `pnpm plugin:seal` 后重新打包 |
| `插件包 checksum 校验失败` | `packageChecksum` 过期或包内容被改 | `pnpm plugin:seal` 后重新打包 |
| `插件清单签名校验失败` | 签名后改了清单/权限 | 重新 `plugin:sign` |
| `插件清单字节摘要已变更` | 安装后手改 `plugin.yaml` | 重新安装并确认权限 |
| `插件清单签名密钥已变更` | 发布者 keyId 变化 | 核对发布者后重新安装 |
| GitHub API 403 / 限额 | 未配置 Token 或额度用尽 | 设置 `INKCUBE_GITHUB_TOKEN`；等待重置 |
| 市场一直显示内置目录 | 源被设为 `off`、GitHub 不可达或自定义索引损坏 | 检查设置页；查看 `logs/inkcube.log` |
| 插件装载失败 | `engines` 不匹配、入口缺失、权限/摘要变化 | 插件台查看日志；修正清单或重装 |

---

## 12. 发布检查清单

- [ ] 仓库公开，带 topic `inkcube-plugin`，不是 fork/archived
- [ ] `plugin.yaml` 的 `id` 符合 `ink-plugin-<slug>`
- [ ] 入口 `definePlugin` 的 `id/name/version` 与 `plugin.yaml` 一致
- [ ] `defineTool/Agent/Gate/Stage/Ui` 通过 SDK 运行时校验；工具 `validate` 与 handler 参数一致
- [ ] `plugin.yaml.repository` 等于真实 GitHub 仓库 URL
- [ ] `plugin.yaml.version` = `package.json.version` = tag `v<version>`
- [ ] `pnpm plugin:validate <dir> --strict` 通过
- [ ] `pnpm plugin:seal <dir>` 写入入口与包摘要
- [ ] 如使用签名：`pnpm plugin:sign <dir>` 验签通过，私钥未入库
- [ ] `pnpm plugin:release <dir> <out>` 生成三个资产
- [ ] Release 非 draft / 非 prerelease
- [ ] 资产名 `<id>-<version>.inkpkg` 完全匹配
- [ ] `inkplugin.json.repository` 与仓库一致
- [ ] `inkplugin.json.checksum` 等于归档 SHA256
- [ ] 在 InkCube 插件台完成一次真实安装、升级、禁用、重载、卸载
- [ ] 权限最小化；没有未使用的 fs/db/net/secrets
- [ ] README 写明权限、数据访问、外部网络请求与卸载残留

---

## 13. 兼容性

- 插件 API：`inkcube/v1`
- 市场元数据：`inkcube/plugin-release@1`
- 内置 JSON 索引：`inkcube/registry@1`（可选）
- InkCube `0.1.41` 不改变 `.inkproject`、规则包 `1.0.0`、数据库 schema v2。
- 旧 `https://plugins.inkcube.app/index/v1.json` 设置会自动迁移；不需要手动清空配置。
