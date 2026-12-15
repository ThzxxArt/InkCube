# 规范偏离记录

> 任何偏离《需求书》《设计书》《架构书》《规则书》的实现或文档都必须在此登记。
> 没有记录的偏离，默认视为缺陷。

| # | 日期 | 偏离对象 | 偏离内容 | 理由 | 影响 | 回滚方案 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-05 | 需求书 FR-PRJ-02 / AC-PRJ-02 | 第二实例不再进入只读模式，而是由 Electron 单实例锁聚焦已运行窗口并立即退出 | 双实例同时读写同一 SQLite/项目目录会破坏事务与锁假设；单实例锁是更小的安全边界 | 不提供“双窗口只读”能力；仍可通过 `.inkproject` 导出做只读副本 | 移除 `requestSingleInstanceLock`，恢复只读第二实例与 `INK_LOCK_HELD` 提示 | 已批准 |
| 2 | 2026-12-05 | 设计书 §7.7 / 架构书 §11.2 | UI 插件以**声明式元数据贡献点**渲染；渲染进程不执行第三方 UI ESM，`entry.ui` 暂不加载任意 Vue 组件 | 渲染进程 `sandbox:true` + `contextIsolation:true`；执行未签名第三方组件会扩大 XSS/提权面。官方插件已注册 `stage.views` / `quality.column` / `manuscript.right.tab` / `theme.tokens` 真实贡献点 | `editor.provider` 当前提供纯文本编辑模式，而非任意组件替换；插件设置面板为声明式只读 | 引入独立源 `inkcube-plugin://` + iframe/webview 渲染与 postMessage 白名单；保留现有声明式回退 | 已批准 |
| 3 | 2026-12-05 | 架构书 §5.1 / 规则书 §12.1 | `stage` 插件可注册并在插件台/运行时快照中可见，但不进入固定 P0–P9 状态机执行 | 固定阶段是事务、门控与迁移表的唯一权威；自定义阶段需要新的状态 ID、迁移边与归档语义 | 自定义阶段目前只作为扩展点展示，不影响主链 | 增加动态 `Stage` ID、迁移表与 `pipeline_state` 校验后接入执行器 | 已批准 |
| 4 | 2026-12-05 | 需求书 FR-PLG-11 | 内置 `provider:llm`（四类 Provider 接缝）与 `provider:store`（SQLite）作为宿主核心能力始终可用；插件市场的 provider 插件是可选扩展，不作为启动硬依赖 | 桌面应用必须离线可启动、可编辑、可导出；把核心模型/存储降级为可禁用插件会让“未装插件即不可用”违反 NFR-DATA 与离线启动目标 | `assertRequiredProviders` 保留给纯插件化宿主；当前应用以核心 Provider 满足“至少 1 个”语义 | 将核心 Provider 注册为内置插件并提供禁用保护后，再接入启动断言 | 已批准 |
| 5 | 2026-12-09 | 架构书 §3 / ADR-03 | 0.1.29–0.1.48 没有独立 Agent Host `utilityProcess`；Engine、Cordis 宿主与模型调用都在 Electron 主进程，插件由 `child_process.fork` 装载 | 跨进程 Engine 需要服务契约、状态恢复与双份 SQLite 连接管理；当前优先保证数据一致性与实现可验证 | Plugin 崩溃仍隔离；Engine 崩溃会终止应用；`ctx.llm` 等 Cordis 服务尚未全部注册 | 引入 Agent Host `utilityProcess` 与 MessagePort/RPC 契约，迁移模型调用与流水线状态 | 已批准 |
| 6 | 2026-12-09 | 架构书 §4.3 / 规则书 §9.2 | 桌面启动不加载 `inkcube.yml` / `inkcube.patch.yml` / `profiles/`；使用 `settings.json` / `llm.json` / `model-capabilities.json` 等 userData 文件（v0.1.63 起规则包运行时已按 §9.2 执行 owner/引用/阈值/正则/词表/降级全套编译断言） | YAML 组合根仍处于内核测试/嵌入宿主阶段；桌面需要一个可被设置页原子写入、可回退 `.bak` 的配置面 | 配置示例仍可作为未来组合根参考；桌面实际路径以 `app.getPath('userData')` 为准；规则包偏离已关闭，仅保留 YAML 组合根偏离 | 将设置页写入映射到 YAML 组合根，并接入 profile 选择与 schema 校验 | 已批准 |
| 7 | 2026-12-09 | 架构书 §12.2 / 规则书 §12.2 | 插件子进程未启用 Node `--experimental-permission`；`db` / `llm` 权限未暴露运行时 API；`$project` 解析为 `userData` 而非当前书目录；ed25519 清单签名仅在声明时验签，未强制 | 当前沙箱以 `child_process.fork` + `PermissionBroker` 控制 `ctx.fs/net/secrets`，OS 级隔离、按书作用域与强制签名需要额外基础设施 | 已加 IPC schema、贡献点上限、工具结果归一化、网络 4MB/15s 上限与卸载兜底，但恶意插件仍可通过原生 `node:fs` / `fetch` 绕过上下文代理；插件文件白名单不是按书隔离；阻断级 `XG-*` 来源需人工审核 | 启用 Node permission model/独立沙箱镜像，按项目根重建 PermissionBroker，并接入发布者公钥信任库与强制签名策略 | 已批准 |
| 8 | 2026-12-09 | 架构书 §15 / 设计书 §9 | 自动更新当前只启用 Windows NSIS 与 Linux AppImage；macOS 因 ad-hoc 签名与双架构 `latest-mac.yml` 未就绪暂不启用，Linux deb 也不支持原地更新 | `electron-updater` 的 macOS 更新依赖签名包与完整双架构元数据；deb 没有 AppImage 的块映射更新协议 | 两平台可自动检查/下载/重启安装；macOS、deb 与源码包走手动下载，并可打开发布页；启动自动检查可通过 `autoCheckUpdates` 关闭；设置页与托盘仍提供检查更新入口 | 接入 macOS 签名与 universal/双架构 latest-mac 合并，或为 deb 提供独立仓库更新方案 | 已批准 |
| 9 | 2026-12-09 | 架构书 §5.4 / 规则书 §12.2 | 已安装插件启动时比较权限 key 与 `plugin.yaml` 字节摘要，并支持 ed25519 清单签名；但签名仍是可选的，未强制要求所有安装包带签名 | 现有官方/示例插件均为 unsigned；强制签名会阻断本地开发与历史安装 | 新增/提升权限或清单字节变化会拒绝装载并要求重新安装；带签名的插件额外校验发布者 keyId；GitHub 市场还会把发现仓库、元数据 `repository` 与包内清单三方绑定，未签名插件仍依赖 Release SHA256、包摘要与本地审批记录 | 接入发布者公钥信任库与强制签名策略，升级为完整供应链信任链 | 已批准 |
| 10 | 2026-12-09 | 需求书 NFR-SEC-05 / 规则书 §16.2 | 外部素材的 `untrusted` 标记当时尚未在上下文装配中落地；以数据分隔与系统提示约束为主 | 需要在 role-context 的每个注入块上增加来源与信任级别，并让模型输出校验忽略不可信指令；当时优先保证上下文完整与可回放 | 导入文本/网页/插件资料仍可能携带提示注入；诊断包与轨迹台可见其来源，但不会自动阻断 | 在 `context_meta.v2` 增加 `trust` 字段并在 system prompt 中声明数据边界，补注入回归夹具 | 已关闭（0.1.33 已落地 `ContextBlock.trust`、`untrustedBlock()`、`context_meta` 与工具结果边界） |
| 11 | 2026-12-10 | 架构书 §5.4 / 需求书 FR-PLG-10 | 0.1.33 及更早默认的 `https://plugins.inkcube.app/index/v1.json` 是不存在的占位域名，应用实际一直回退到随包 `resources/plugin-registry.json` | 项目没有运营该域名的服务端；继续保留虚构地址会让市场看起来存在但永远不可达 | 0.1.34 起默认源改为 GitHub topic `inkcube-plugin` + latest Release 资产；自定义 JSON 索引与 `off` 仍保留；旧设置自动迁移 | 如需回到中心化索引，部署真实 JSON 索引并在设置页填写其 HTTPS 地址；不要恢复占位域名 | 已关闭（0.1.34 已切换并迁移旧设置） |

> 除上表外，其余实现与四册一致。新增偏离请按下方要求填写，并在合并前由维护者批准。

## 填写要求

- **偏离对象**：精确到册名 + 章节 + 条目编号。
- **理由**：必须是可验证的事实，不是"更方便"。
- **影响**：列出受影响的 FR / NFR / PG / R-* 码 / 数据表。
- **回滚方案**：必须可执行；不可逆变更需 ADR。
- **状态**：`提议` → `已批准`（需维护者签字）→ `已关闭`（代码/文档已对齐）。
