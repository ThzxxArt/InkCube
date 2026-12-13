# 安全策略

## 支持版本

| 版本 | 支持 |
| --- | --- |
| 0.1.x / 后续 M0–M4 | ✅ 当前开发线 |
| 更早的预发布快照 | ❌ 不单独维护 |

## 报告漏洞

请**不要**在公开 issue 中披露漏洞、密钥、书稿正文或用户数据。

优先方式：使用 GitHub 仓库的 **Private vulnerability reporting**（Security → Advisories → Report a vulnerability）。

如果该入口不可用，请通过 GitHub 账号 [@ThzxxArt](https://github.com/ThzxxArt) 的公开联系方式请求私下渠道，并只提供最小必要信息。

报告时请尽量包含：

- 受影响版本 / commit；
- 复现步骤与最小样例；
- 影响面（密钥泄漏、路径逃逸、任意代码执行、数据损坏等）；
- 是否已在真实项目中触发；
- 你希望的署名方式（可选）。

我们会在 7 天内确认收到，并在修复可用后协调披露时间。

## 安全边界（设计约束）

- 渲染进程 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`，只经 `window.ink` 白名单通信；生产构建注入 CSP（`script-src 'self' file:`、`connect-src 'self'`、`object-src 'none'`），开发态不注入以保留 HMR。
- 运行日志写入 `<userData>/logs/inkcube.log`，JSON Lines、2MB × 3 轮转；诊断包附带最近 500 行日志，打包前抹去 userData/项目绝对路径、API Key 与 Bearer 令牌。
- 打包态插件只从安装包 `resources/plugins` 与用户安装目录 `userData/plugins` 加载；不再把当前工作目录的 `plugins/` 当作内置插件自动装载。`INKCUBE_DEV_PLUGIN_DIR` 仅在开发模式或显式 `INKCUBE_UNSAFE_DEV=1` 下生效。
- 插件通过 `ctx.fs` / `ctx.net` / `ctx.secrets` 访问资源；`ctx.fs.exists/readJson/writeJson` 与 `ctx.net.fetchJson` 沿用同一权限代理，不扩大能力；`ctx.net` 支持请求方法/头/体，`secretRef` 由宿主读取密钥并代填请求头，插件只拿到响应；`fs` 仅白名单 glob，`$plugin/**` 只匹配当前插件目录、`$project/**` 只匹配项目根，权限 scope 冻结；`ctx.manifest` 与 `ctx.permissions` 深冻结，插件不能修改清单/权限自我提权；`net` 必须显式声明域名、禁止自动重定向，默认 15s 超时 / 单次响应 4MB 上限，请求体 ≤1MB、请求头 ≤20 个且禁止 CRLF。SDK `define*` 在加载时校验定义，入口 `definePlugin` 身份必须与清单一致，工具 `validate` 先于 handler 执行；`ctx.secrets.has` 只返回布尔值。子进程 → 宿主 IPC 消息经 schema 校验，贡献点数量受限，非法工具结果归一化为 `INK_PLUGIN_CRASHED`。渲染进程只能通过 `plugins.invokeTool` 调用**随包内置插件或官方仓库升级版**工具；请求经 zod、参数 ≤5MB、`projectId` 存在性、`validate` 与来源检查，第三方插件工具仍只能由插件自身或 Agent 调用。已安装插件启动时对比权限 key、清单字节摘要与签名 keyId；支持可选 ed25519 清单签名，但未强制。GitHub 市场会把发现仓库、`inkplugin.json.repository` 与包内清单三方绑定，跨仓库同名 id 不能接管升级。桌面 `$project` 当前解析为 `userData` 而非当前书目录；子进程未启用 OS 级权限隔离，原生 `node:fs` / `fetch` 仍可绕过上下文代理；只应安装可信插件。
- API Key 优先存系统钥匙串；safeStorage 不可用时回退进程内存、不落盘。支持环境变量注入。不落明文到项目目录、日志、轨迹或导出包。Headless CLI 只从环境变量读取 Key（`INKCUBE_LLM_API_KEY` / `DEEPSEEK_API_KEY` / `OPENCODE_API_KEY` / `--api-key-env` 指定变量），**不接受** `--api-key` 明文参数，避免出现在进程列表与 shell 历史中。
- 外部素材（导入文本、插件资料、网页结果）标记为 `untrusted`，不得改变系统指令、门控阈值或预算。
- 零遥测；除用户配置的模型端点、可关闭的插件市场发现（GitHub Search API / Release 资产）与 GitHub Releases 版本更新检查外，不发起外部请求。启动自动检查可在设置中用 `autoCheckUpdates` 关闭；发布页入口只打开固定官方 Release URL，不接受任意协议。`INKCUBE_GITHUB_TOKEN` 只用于提高 GitHub API 限额，不写入设置或日志。
- 规则书 `R-X-02/06` 为不可豁免项，命中即阻断。

## 不在范围内

- 用户自行安装的第三方插件造成的业务逻辑问题（但沙箱逃逸、权限越界属于安全问题）；
- 用户把 API Key 写进项目文件或截图中造成的泄漏；
- 社会工程、物理访问、已被攻陷的操作系统。
