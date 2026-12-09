# 第三方插件发布与市场运营

> 适用版本：InkCube `0.1.29` ｜ 插件 API：`inkcube/v1`

这份文档面向插件作者与市场运营者，覆盖“本地开发 → 校验 → 打包 → 上架 → 升级/回滚”的最小闭环。

---

## 1. 目录结构

```text
my-plugin/
  plugin.yaml
  package.json
  src/
    index.ts
  assets/
```

最低要求：

- `plugin.yaml` 声明 `apiVersion / id / name / version / kind / engines / entry`；`permissions / config / trust` 可缺省并按空值归一化
- `id` 必须是 `ink-plugin-<slug>`，全小写
- `version` 必须是 semver
- `entry.host` 必须位于插件目录内（**禁止绝对路径与 `../`**）
- 不支持符号链接；安装器会拒绝包内 symlink

---

## 2. 包完整性：entry checksum 与 packageChecksum

InkCube 有两层校验：

| 字段 | 覆盖范围 | 用途 |
| --- | --- | --- |
| `trust.checksum` | 入口文件 | 快速校验单入口；`sha256:dev-placeholder` 视为未校验 |
| `trust.packageChecksum` | 除根目录 `plugin.yaml`、根目录 `node_modules`、`.git` / `.staging` / `.backup` 外的全部文件 | 防止旁路 import / 资源被替换 |
| `trust.signature` + `trust.publicKey` | 去掉 `trust` 后的清单稳定 JSON | 可选 ed25519 签名；启动时验签并钉住 keyId |
| `trust.keyId` | 公钥指纹 | 可选；必须等于 `ed25519:sha256:<SPKI DER 指纹>` |

已安装插件在安装成功时记录 `plugin.yaml` 字节摘要与签名 keyId；启动时摘要、权限 key 或 keyId 任一变化都会拒绝装载并要求重新安装。签名仍未强制（`docs/deviations.md` #9）。

签名示例（生成密钥后，对 `manifestSignaturePayload(manifest)` 的 UTF-8 字节签名）：

```bash
# INKCUBE_PLUGIN_SIGNING_KEY 可以是 PEM 文件路径，或 ed25519 PKCS8 DER 的 base64
INKCUBE_PLUGIN_SIGNING_KEY=./signing-key.pem pnpm plugin:sign plugins/my-plugin
```

```yaml
trust:
  signature: 'ed25519:<base64 signature>'
  publicKey: 'ed25519:<base64 SPKI DER>'
  keyId: 'ed25519:sha256:<DER sha256>'
```

生成并写回摘要（保留 YAML 注释）：

```bash
pnpm plugin:seal plugins/my-plugin
```

等价于手动写入：

```yaml
trust:
  checksum: 'sha256:...'
  packageChecksum: 'sha256:...'
```

只查看摘要而不改文件：

```bash
pnpm plugin:checksum plugins/my-plugin
```

本地开发可以保留 `sha256:dev-placeholder`，但**市场远端安装必须提供真实归档 SHA256**；缺少或 placeholder 会被拒绝。入口 `trust.checksum` 的 placeholder 当前不会被安装器拒绝，发布前请用 `plugin:seal` 写入真实值。

---

## 3. 本地校验

```bash
pnpm plugin:validate plugins/my-plugin
pnpm plugin:validate plugins/my-plugin --strict
pnpm check:plugins
```

`--strict` 会要求：

- `trust.packageChecksum` 已声明且匹配
- `package.json` 版本与 `plugin.yaml` 一致
- 入口 checksum 为 placeholder 时仍只告警；发布流水线应额外拒绝 placeholder

`pnpm check:plugins` 会校验：

- `plugins/` 正式内置插件
- `examples/plugins/` 开发夹具（允许共享 `../shared` 入口）
- `examples/market-plugins/` 市场示例

---

## 4. 打包

```bash
pnpm plugin:pack plugins/my-plugin
```

输出：

```json
{
  "archive": "dist/ink-plugin-my-plugin-0.1.0.inkpkg",
  "bytes": 12345,
  "checksum": "sha256:...",
  "packageChecksum": "sha256:..."
}
```

- `archive`：可上传的 `.inkpkg`
- `checksum`：**市场索引里的 `checksum` 应填这个值**（整个归档的 SHA256）
- `packageChecksum`：应写入 `plugin.yaml` 的包摘要（解包后文件内容）

远端安装流程会：

1. 下载 `.inkpkg`
2. 校验市场索引 `checksum`
3. 解压（路径、文件数、解压体积限制）
4. 校验 `entry.host` / `trust.checksum` / `trust.packageChecksum`
5. 校验 manifest / engines
6. 原子安装到 `id@version`

---

## 5. 市场索引条目

```json
{
  "id": "ink-plugin-my-plugin",
  "name": "我的插件",
  "version": "0.1.0",
  "description": "一句话说明",
  "author": "作者名",
  "kinds": ["tool", "gate"],
  "permissions": { "net": ["api.example.com"] },
  "license": "MIT",
  "engines": { "inkcube": ">=0.1.22 <2.0.0", "node": ">=24.9.0" },
  "verified": true,
  "checksum": "sha256:<整个 .inkpkg 的摘要>",
  "downloadUrl": "https://plugins.inkcube.app/packages/my-plugin-0.1.0.inkpkg",
  "category": "写作辅助",
  "tags": ["对话", "节奏"],
  "homepage": "https://example.com/my-plugin",
  "repository": "https://github.com/example/my-plugin",
  "changelog": "0.1.0 · 首个版本",
  "featured": false,
  "downloads": 0,
  "publishedAt": "2026-12-08T00:00:00.000Z"
}
```

规则：

- `version` 必须 semver；市场索引与安装目录中同一 id 多版本时都选最高版本
- `downloadUrl` 必须 HTTPS；仅 `localhost` / `127.0.0.1` / `::1` 允许 HTTP（本地开发）
- 远端条目必须有真实 `checksum`；`sha256:dev-placeholder` 只允许随包内置条目
- 当前安装器校验归档 `checksum` 与包内 `checksum` / `packageChecksum`，但不验证 `trust.signature`
- `verified: true` 表示官方/人工审核；未标记按“社区插件”展示
- `engines` 会展示在插件台；实际安装仍以 manifest 校验为准

---

## 6. 权限与授权

安装/升级时，主进程只对**新增权限**弹一次确认，列出：

- `fs.read:*` / `fs.write:*`
- `db.read:*` / `db.write:*`
- `net:*`
- `llm`（模型调用）
- `ui:*`（界面插槽）
- `secrets:*`（密钥引用）

授权记录写入 `plugin-approvals.json`（原子写 + `.bak`）。插件后续新增权限会再次确认；移除权限不会自动回收历史授权。

插件在独立 Node 子进程中运行：

- 通过 `ctx.fs` / `ctx.net` / `ctx.secrets` 的未授权访问会被拒绝并写审计；`db` / `llm` 权限仍是清单预留，尚无运行时 API
- 子进程 → 宿主消息必须通过 zod schema；工具 200 / Agent 100 / 门控 200 / 阶段 100 / UI 500 是单插件贡献点上限；只有 `ui/theme` 插件能注册 UI 插槽
- 工具 `handler` 必须返回合法 `ToolResult`；非法结构统一归一化为 `INK_PLUGIN_CRASHED`
- `ctx.net.fetchText` 默认 15s 超时、单次响应 4MB 上限；流式读取超过上限会立即取消
- 子进程未启用 Node 权限模型，原生 `node:fs` / `fetch` 不在宿主拦截范围内；请只安装可信插件
- UI 只允许声明式插槽与 token，不执行第三方组件代码
- 插件崩溃 / `fatal` / 非法 IPC 会立即回收贡献点并终止子进程，不自动重启，由插件台手动重载；卸载超时会按 `pluginId` 兜底清理注册表

---

## 7. 生命周期与审计

插件台支持：

- 安装、升级、重载、禁用、卸载
- 查看生命周期日志（安装/更新/启用/禁用/重载/崩溃/权限拒绝）
- 显示“官方验证 / 社区插件”、包校验状态、权限风险摘要、市场更新

日志超过 1MB 会轮转为 `plugin-audit.jsonl.1`，避免无限增长。

---

## 8. 升级与回滚

- 升级会原子替换 `id@version`；失败恢复旧版本
- 同一 id 只保留当前版本目录（ADR-0005）
- 需要回滚时，重新安装旧版本 `.inkpkg`，或在插件台从本地包安装
- 远端升级必须通过新的 archive checksum 与包摘要；不匹配直接拒绝

---

## 9. 发布检查清单

- [ ] `pnpm plugin:validate <dir> --strict`
- [ ] `pnpm plugin:pack <dir>`
- [ ] `plugin.yaml` 的 `packageChecksum` 已写入
- [ ] 市场索引 `checksum` 使用 `.inkpkg` 的 SHA256
- [ ] `engines.inkcube` 覆盖目标宿主版本
- [ ] `permissions` 最小化；没有未使用的 fs/db/net/secrets
- [ ] `author` / `license` / `homepage` / `repository` 完整
- [ ] 在插件台完成一次真实安装、升级、禁用、卸载回归
