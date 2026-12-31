# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [0.1.73] - 2026-12-31

### Added

- **全链路审查回归**：新增 `tests/providers/hardening.spec.ts`、`tests/rules/hardening.spec.ts`、`tests/engine/hardening.spec.ts`，并扩充 `tests/sdk/sdk.spec.ts`、`tests/agent/agent.spec.ts`、`tests/kernel/permissions.spec.ts`、`tests/engine/{chapter-stages,model-json,nightrun-pipeline,scoring}.spec.ts`、`tests/domain/{anchor,text}.spec.ts`、`tests/store/store.spec.ts`、`tests/export/docx-epub.spec.ts` 与 `tests/gates/gates.spec.ts`，覆盖 Provider 流式终态/HTTP 分类/目录缓存价、规则误报与规则包词表/正则安全、引擎阶段入口/轮次清理/质量报告/令牌估算、SDK 运行时导出、Agent 预算与工具错误、真实路径权限、迁移完整性与 EPUB/段落计数等回归。
- **脚本与 CI 加固**：`scripts/check-provider-matrix.ts` 支持合法 `--json` 汇总输出、请求延迟与重试；`scripts/check-prompt-cache.ts` 默认 3 轮并逐轮要求第 2 章跨章缓存命中；`scripts/check-scale.ts` 使用 600 章真实 P4 负载并断言查询命中 200 行；`scripts/check-release.ts` 校验版本/CHANGELOG/README/发布说明结构与占位词；E2E 全局 setup 固定端口、检测残留服务并保证子进程失败清理，`scripts/serve-renderer.ts` 对畸形 URL 返回 400；Electron 真实 spec 按 provider 解析 Key 并在启动失败时关闭 app。
- **真实模型探针断言**：风格/精修/开书/人味/伏笔/夜航/QA 探针统一 `defaultResourcesDir()`、CNY 价格与缓存成本；开书断言素材数/严格模式/标签/卷数/报告计数/章卡 5 拍/G-B 待确认；人味要求 `status=done` 归档；伏笔按 FS 编号边界分别检查 summary/handoff 点名；夜航要求摘要 ≥11 字段与交接 4 字段；QA 严格区分真实质量门控挂起与流水线异常。

### Changed

- **Provider / SDK / Agent / 导出**：流式缺少 `[DONE]`/`finish_reason`/`message_stop`/`response.completed` 且已有正文时抛 `INK_LLM_UNAVAILABLE`，2xx 非 JSON 响应包装为 `InkError`；`400/413/422` 上下文超限映射 `INK_LLM_CONTEXT_OVERFLOW`、`401/403` 映射 `INK_LLM_AUTH_FAILED`；流式请求收到非 SSE JSON 时回退解析；Anthropic 目录翻页保留原始查询参数并更新 `after_id`；目录缺缓存价回退本地价格、`effort.supported=false` 不推断支持思考、`mergeModelCatalog` 字段级补缓存价；SDK 运行时入口公开导出 `toolArgsPass`；`AgentRuntime` 执行 `maxCallsPerChapter` 上限、共享预算取 `min(shared, agent.maxTokens)`、dispatch 失败中止兄弟并发、保留业务 `InkError` 并将非 InkError 映射为 `INK_PLUGIN_CRASHED`；EPUB `dcterms:modified` 去除毫秒。
- **引擎流水线与持久化**：人工阶段入口 `suggest/review/worldPlan/semantic/finalize/syncLedger/check/humanPolish` 在模型调用前统一做 G-C/G-B 预检，蓝图生成前检查 G-C；`ChapterStageService` 构造支持 `contextTokens`，`scoreMachine` 补齐 `platform`/`genre`/`stylePack`/`styleTargets`；`submitStage` 拒绝已归档章与非法回退；P4 评审只在 P4 阶段重算机检并保存 review；`clearRevisionRounds` 同步删除 `.bak`，手工 `saveDraft` 清空轮次而 `revise` 保留累计，`restore`/`transition` 同步清理；`qualityReport` 逾期按 `nextChapterNo`；`archive` 恢复路径 upsert `archive_digest`；`nightrun` 循环入口与跳过 done 分支补 `shouldPause`/预算检查；`import` 标题截断 200、最多 2000 章、单章 5M 字符上限；`estimateTokens` 对 CJK 标点/全角符号按保守 token 计；store 迁移要求 v1..`SCHEMA_VERSION` 文件齐全且最终 `user_version` 达标；`anchor` 跨段重复引文按段距与原偏移就近重定位；`model-json` 空 `handoff` 进入结构化修复；`trace` 请求快照统一 canonical 序列化 hash；`countParagraphs` 剥离标题行，`scoreMachine` 消费规则包 `avgSentenceLen`/`repeatNgram`/`paragraphMax`；PG-03 长段使用规则包 `paragraphMax`，PG-07 回退 `runtime.thresholds.minScore`。
- **规则、风格与主题口径**：`R-C-11` 动作+说道说话人识别；`R-C-03` 相反眼直接属性/状态绑定与年龄连接词扩展；`R-C-04` 同名能力按 owner 绑定；`R-C-06` 夜间跨午夜不误报倒退；`R-C-10` 禁忌关键词触发并抑制规则复述；`R-X-03` 排除水果苹果并补品牌上下文/名人列表；`R-X-06` 同句共现并排除保护法语境；`R-F-02` 补数字/十六进制实体；`R-F-10` 补书名号/尖括号/引号括号与中英括号混用；`R-F-12` 扩展不可见控制符；`R-L-12` 移除“做作”并加混淆对模式；标题后无空行首段在规则/风格/人味统计中不再丢失；共享修辞标记排除“好像/画像/偶像”等假比喻；`lintText` 共享括号/段落/扩展 HTML/控制符检查；规则包空词表显式禁用、扩展词表追加合并去重与 `wordLists` 标记、空词表不回退、`hasUnsafeRegexPattern` 覆盖嵌套量词/花括号量词/反向引用；`exemptions.allow` 与 `codes.exempt` 统一消费。
- **桌面主进程、CLI 与渲染层**：打包态移除 `cwd` 的模型配置/内置市场/插件路径/SDK 源码候选并优先资源目录；插件归档校验声明大小并按条目流式累计上限（200MB）；`createKernel` 使用真实 `SecretService`；项目创建/复制/示例/恢复拒绝目标落入插件安装目录；插件下载手动处理重定向（最多 3 跳，每跳校验 HTTPS 或本地白名单地址）；插件安装串行化，权限审批移至 staging 校验之后并失败恢复旧 approvals；`closePluginRuntime` 异步等待 dispose（8s 兜底），`before-quit` 阻止一次并清理后再退出，devMode 切换等待旧内核关闭；轨迹回放超预算检查前移到成功记账之前；`PathGuard.resolve` 对真实祖先/目标路径再次执行 glob 权限校验；`llmSave` 连续持久化让 `.bak` 同步当前 Key 并清理跨 Provider 旧 Key；CLI import 做正则安全校验与 20MB 大小限制；`SettingsView` 切项目重置加载状态/`loadedProjectId`、加载前/切换中禁保存并校验 token，`App.vue` 全局快捷键尊重 IME/keyCode 229/可编辑元素/模态框，`ManuscriptView` 快捷键与阶段按钮守卫/切章重置/路由 token/卸载防护/轮询泄漏修复，`QualityView` 移除硬编码简介并补加载/错误/重试与键盘无障碍，`WorldbookView`/`CommandView`/`TraceView` 操作 token 与 busy/finally 隔离，`PipelineBoard` 本地时间，`PluginsView` 加载/错误/重试与 `[::1]` 校验，`ProseRadarView` 改文清旧分析，`GateStrip`/`ModelActivity`/`ShelfView` 补键盘入口/focus/计时与 `aria-live`。
- **CI 与文档**：CI 安装包 artifact 缺失即失败、Release 收集校验重名与必需资产集合、缺发布说明不再回退 CHANGELOG；四册文档与 `docs/provider-compatibility.md`、`docs/README.md`、README、CHANGELOG 同步 0.1.73；规则书修正签名载荷口径（仅排除 `trust.signature`），架构书修正 `models.yaml` 价格字段名。

### Fixed

- **Provider 半截响应与错误分类**：流式连接提前结束不再把半截正文当成功；2xx 非 JSON 不再泄漏 `SyntaxError`；上下文超限/鉴权失败映射到契约错误码；目录缓存价缺失不再被覆盖为 0，`effort.supported=false` 不再误判支持思考。
- **规则误报/漏报与规则包边界**：修正 `R-C-03/04/06/10/11`、`R-X-03/06`、`R-F-02/10/12`、`R-L-12` 等误判与漏报；标题后无空行首段不再从统计中丢失；空词表不再回退内置词表，扩展词表正确追加合并去重；嵌套量词/花括号/反向引用正则被拒绝；`codes.exempt` 与 `exemptions.allow` 生效。
- **流水线与桌面竞态**：人工阶段入口与蓝图生成在模型调用前拒绝挂起的 G-C/G-B；`submitStage` 不能重开已归档章或非法回退；P4 评审不再被 P6 提交覆盖；修订 `.bak` 随轮次清理；恢复归档补齐 `archive_digest`；跨项目异步响应不再覆盖当前项目或章节，快捷键在输入法/可编辑/模态框内不再误触发，质量台不再显示硬编码《雾港档案》简介。
- **桌面供应链与密钥备份**：插件安装/下载/解压/退出清理边界收紧；keychain `.bak` 不再残留旧 Provider 密钥导致主文件损坏时误发凭据；轨迹回放超预算不再先记账。

### Tests

- Vitest **1171 个测试 / 114 个文件**全部通过；覆盖率语句 **95.17%**（10268/10789）/ 分支 **89.21%**（8454/9476）/ 函数 **97.4%**（1841/1890）/ 行 **96.46%**（9318/9659），per-file ≥85%。
- Chromium E2E、Electron 本地与真实模型 opt-in、Provider 矩阵、专项探针、QA 矩阵与成本明细见 `docs/release/v0.1.73.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；不改变判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- 公开 IPC/契约字段不变；`llmSave` 同步滚动 keychain `.bak` 并清理跨 Provider 旧 legacy 密钥。

## [0.1.72] - 2026-12-27

### Added

- **全面审查回归**：新增/扩充 `tests/kernel/{permissions,secrets,manifest,sandbox-context}.spec.ts`、`tests/providers/{sse,compatible}.spec.ts`、`tests/tools/registry.spec.ts`、`tests/agent/agent.spec.ts`、`tests/export/docx-epub.spec.ts`、`tests/domain/anchor.spec.ts`、`tests/rules/{detectors,lint,rulepack-runtime,style-metrics}.spec.ts`、`tests/engine/{materials,trace,model-json,human-polish,context,scoring,diagnostic,blueprint,bundle,archive,nightrun,nightrun-pipeline,workspace-branches,chapter-stages}.spec.ts`、`tests/plugins/builtins.spec.ts`、`tests/desktop/{navigation,import-paths}.spec.ts` 与 `tests/system/cli.spec.ts`，覆盖本轮修复的安全、流水线、规则、Provider、导出与渲染层边界。

### Changed

- **安全与内核边界收紧**：`permissions.ts` 写保护拒绝 `!` 否定/extglob、首段通配/花括号拆段，`PathGuard.resolve` 对真实路径再次封锁 `chapters`/`ledger`；`manifest.ts` 入口 containment 按真实路径校验并拒绝符号链接入口/`plugin.yaml`；`secrets.ts` 持久化前验证主文件可解密、`.bak` 仅健康时滚动、`set/delete` 失败回滚并与内存一致；沙箱超时/卸载 `SIGKILL` 强杀、runner 强制退出；`tools`/`agent`/kernel runtime/沙箱工具参数校验统一严格 `=== true`（SDK 新增 `toolArgsPass`）；`PermissionBroker` 失败路径取消响应体；桌面 `navigation.ts` 精确比较 `file:` URL 协议/host/路径，`import-paths.ts` 对不存在目标逐段 realpath 防符号链接逃逸；主进程备份目录允许列表与重启授权、下载流式上限/总超时、回放失败 usage 记账/输入成本预算/取消接线/`maxChapter`、`limitForModel` 应用 `modelOverrides`、`llmSave` 回滚 `.bak`、导入正则防 ReDoS；CLI `lint` 初始化规则包并传递 reviewer 独立价格；`ink-gatepack-webnovel` 附加词按转义长度截断并重新 `plugin:seal`。
- **流水线与事务一致性加固**：`materials.ts` 全量替换先校验后原子 staging 换位、DOCX 边流式解压边限长（32M 字符 / 128M 字节）；`archive.ts` 备份原子 staging、rollback 仅用完整备份、untouched recover 同步回退 chapter/pipeline/gate/machine、拒绝 `files` 覆盖正文；`workspace.ts` `restoreRevision` 清理基线与修订轮次、`transitionStage` 事务清理门控/机检、P4 复审清理旧 P5 门控；`chapter-stages.ts` 模型调用前拒绝已归档/非法阶段；`blueprint.ts` P2 全成功后才落盘；`nightrun.ts` `maxChapter` 上限与跳过分支 `shouldPause`/预算检查、`nightrun-pipeline.ts` 陈旧 delta 按当前 `subjectHash` 重写；`trace.ts` 请求事件按 `kind=request` 定位并保留空内容重建；`model-json.ts` 多起点对象优先、尾逗号与孤立反斜杠解析；`context.ts` 不可信标题转义支持缩进/Tab；`human-polish.ts` 受保护专名边界相交校验；`scoring.ts` R-W-10 分子排除标题；`diagnostic.ts` 插件 `lastError`/`permissions` 全路径脱敏；`bundle.ts` zip 条目/总量上限、`github-market.ts` 流式字节上限。
- **规则、领域、Provider 与导出口径修正**：`R-C-11` 排除旁白“他低声说道”并支持四字姓名；`R-C-07` 分句局部否定并去掉裸 `无/没/空`；`R-C-03` 仅属性/状态断言判相反眼漂移；`R-C-04` 等级单位/邻近绑定；`R-F-07` CRLF 连续空行；`R-L-11` 场景分隔重置且需多个第三人称主语；`R-P-10` 情绪强度归一化方差；`R-P-11` 跳过视角描述词与句占比校验；`style-metrics`/`human-texture` 排除场景分隔符；`rulepack-runtime` 扩展 `exemptions`/`mutex` 校验与合并；`anchor.ts` 段落 diff 保留 CRLF/尾随空格并支持部分接受；共享 `AI_PHRASES`/`SUMMARY_PHRASES`；Provider SSE 支持混合 CRLF/LF/CR 与跨 chunk 正确分帧，OpenAI Responses 累积多个 `output_text.done`/`reasoning done`；EPUB 过滤 XML 非法控制字符并统一 OPF/NCX `bookId`。
- **渲染层加载守卫与异步令牌**：`ManuscriptView` 增加 `ready` 与上下文编辑/保存守卫；`SettingsView` + `ModelSettingsPanel` 加载完成前禁保存、表单即时预览同步全局 store，设置 store 增加独立持久化基线避免标题栏主题切换把未保存预览落盘；`NightRunPanel` 跨项目旧报告/抽查响应令牌与 `reportProjectId` 隔离；`PipelineBoard` 动作上下文快照/token、切换重置、执行中禁改章；`App.vue`/`CommandPalette`/`ProjectSwitcher` 增加 IME、可编辑元素与模态框快捷键保护；`ShelfView` 导入快照与失败重试复用已创建项目；`TraceView` verify/poll 令牌不覆盖用户已选 run；`CommandView` `dataReady` 加载守卫；`QualityView` 切项目重置投稿表单/令牌；`PluginsView` 列表/日志令牌；`ProseRadarView` 读章失效旧分析。
- **文档口径**：架构书 §8/§12.2、设计书 §7.4、规则书附录 C 同步 0.1.72 变更说明；需求书契约计数不变。`docs/README.md`、README、CHANGELOG 与 `docs/provider-compatibility.md` 同步 0.1.72；规则包 `1.1.1`、67 码 / 26 blocking / 41 advisory、15 门控、15 维 150 分不变。

### Fixed

- **边界绕过与提权风险**：真实路径符号链接不再绕过写保护/插件入口限制；否定/extglob/首段通配 glob 不再绕过章节与账本写保护；`file://` 不同 host 同名路径不再被当成应用内部页面；导入目录树中的符号链接不能再把新子路径带到树外；沙箱超时/卸载不再残留子进程；密钥写入失败不再留下内存/磁盘不一致或覆盖健康备份；工具参数 `1`/`"true"` 不再被当作 `true`。
- **流水线与事务状态错误**：素材替换失败不再留下混合目录，DOCX 压缩炸弹在解压阶段失败；归档回滚不再使用不完整备份，untouched 恢复完整回退状态；修订恢复与阶段回退不再残留旧基线/轮次/门控/机检；蓝图不再在 P2 部分失败时落盘；夜航跳过分支不再绕过硬停止/预算且陈旧 delta 不能通过 P7；已归档/非法阶段不再先花模型成本再报错。
- **规则误报/漏报与解析错误**：修正 `R-C-03/04/07/11`、`R-F-07`、`R-L-11`、`R-P-10/11` 与规则包 `exemptions`/`mutex` 合并；锚点 diff 保真 CRLF/尾随空格；混合换行 SSE 与 Responses 多 done 累积正确；EPUB 不再输出非法 XML 控制字符。
- **渲染层竞态与加载错误**：设置/模型设置在加载完成前不能保存且不污染持久化基线；夜航/流水线/轨迹/质量台/插件视图/书架导入/文风雷达旧响应不再覆盖当前项目或章节；快捷键在输入法组合/可编辑元素/模态框中不再误触发；稿件台编辑/保存在未就绪时不再落盘。

### Tests

- Vitest **1133 个 / 111 个文件**全部通过；覆盖率语句 **95.3%** / 分支 **89.62%** / 函数 **97.25%** / 行 **96.59%**（per-file ≥85%）。
- Chromium E2E **110 通过**（73 交互 + 15 验收 + 5 更新中心 + 17 视觉基线，2.1 分钟）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（1.7 分钟）；真实模型矩阵、专项探针与真实 Electron opt-in 结果见 `docs/release/v0.1.72.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；不改变任何判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- 新增/调整均为内部边界与界面修正，公开 IPC/契约字段不变；`ink-gatepack-webnovel` 摘要因附加词表截断重新 seal，升级时随内置插件包一起分发。

## [0.1.71] - 2026-12-27

### Added

- **全面审查回归**：新增/扩充 `tests/rules/detectors.spec.ts`、`rulepack-runtime.spec.ts`、`lint.spec.ts`、`tests/domain/anchor.spec.ts`、`tests/agent/agent.spec.ts`、`tests/tools/tools.spec.ts`、`tests/kernel/secrets.spec.ts`、`sandbox-context.spec.ts`、`permissions.spec.ts`、`manifest.spec.ts`、`tests/desktop/import-paths.spec.ts`、`tests/engine/blueprint.spec.ts`、`project.spec.ts`、`project-export.spec.ts`、`ledger-delta.spec.ts`、`submission.spec.ts`、`workspace.spec.ts`、`workspace-branches.spec.ts` 与 `tests/renderer/time-format.spec.ts`，覆盖本轮修复的安全、流水线、持久化与渲染层边界。
- **本地时间展示工具**：新增 `apps/desktop/src/renderer/src/utils/time-format.ts`，统一按本地时区展示评审、修订、轨迹、插件日志与更新中心时间，非法值回退原文。
- **E2E 回归**：新增非法章号深链重定向到第 1 章与 `nightrun` query 消费断言。

### Changed

- **插件/安全边界收紧**：`PathGuard` 缺少显式 `pluginRoot` 时拒绝 `$plugin` 路径；`fs.write` 拒绝否定 glob 与首段可匹配 `chapters`/`ledger` 的模式（含字符类/花括号/大小写变体）；清单签名载荷仅排除 `trust.signature`，将 `checksum`/`packageChecksum`/`publicKey`/`keyId` 纳入签名；`scripts/plugin.ts` 的 `seal` 可直接重算旧摘要、`sign` 先把 `publicKey`/`keyId` 写入签名清单；渲染进程工具桥 `isTrustedToolOwner` 要求内置插件或安装记录 `verifiedOfficial: true` 且仓库匹配；加密文件 keychain 支持 `.bak` 回退与原子持久化；导入路径白名单新增 `allowTree` 并校验项目创建/复制/恢复/示例、导出与 bundle；沙箱先构造 `PermissionBroker` 再 fork、启动失败立即 kill、日志按 level 分发、init 下发可用密钥列表；`importPluginModule` 支持 cache-bust 重载；`ToolRegistry` 执行 validate、disposer 身份安全与 `listFor('*')`。
- **流水线与持久化加固**：`NightChapterPipeline` 拒绝已归档章；`NightRunService` 跳过中间已归档章、skip 后检查 `shouldPause`、结算后复核预算；预算耗尽/取消/人工闸门等硬停止错误不被修复 catch 或 `onError=skip` 吞掉；P6 豁免/复核通过后 `assertP6Passed` 以最新 P6 `gate_result` 为准；`transitionStage` 回退清空旧分数/门控/机检覆盖；`archive` 幂等分支校验章节 `done` 与全部归档文件一致，否则走完整事务并 upsert digest；`ProjectLock` 陈旧锁认领改为原子改名并核对内容；`copyProject` 保留 `minScore`；`importChapters` 跳过蓝图预建空白规划章；`submission` SC-03 取投稿包前三章；`readProjectExport` 跳过空正文；`ledger-delta` 拒绝空 foreshadow 状态及新伏笔直接终态；`blueprint` 修复失败累计成本并重抛致命错误；`repairJson` 尾逗号处理字符串感知；摘要缺失字段进入一次定向修复；`wrapUntrustedText`/Agent 工具结果转义伪造边界与标题标记。
- **规则/领域/Provider 口径修正**：`R-W-14` 在 `lintText`/`evaluateTextGates` 为 blocking；`R-F-01` 容忍标题前空行；`R-X-06` 收窄到具体性/暴力词组；`R-C-03` 修复左右眼/年龄误判；`R-C-04` 按技能名所在句邻近匹配并解析中文/阿拉伯数字等级；`R-C-06` 同章内跳过且支持 `HH:MM` 与日期；`R-C-07` 覆盖 destroyed/transferred/missing 并做状态否定匹配；规则包运行时合并扩展词表/阈值并在 `detectAll`/`lintText` 执行 `exemptions`/`mutex`；`resolveAnchor` 使用 offset 优先与重复引文就近匹配；`splitParagraphTexts` 支持 CRLF/空白空行；Provider 非流式响应体总超时；OpenAI `mode=off` 始终发送 temperature。
- **桌面、CLI 与渲染层**：`llmSave` 先更新/回滚密钥再写配置；`createStageModel` 的 `modelOverride` 同时作用于 drafter/reviewer；回放纳入项目操作锁与写通道并按预算裁剪；更新检查在下载/已下载/待安装阶段返回忙碌且 UI 禁用；macOS 退出在 `will-quit` 清理；修复 IPv6 `[::1]` 本地 URL；IPC `exact()` 写回 zod 解析值；headless 统一 `defaultResourcesDir()`、OpenCode 价格、调用级预算守卫与失败成本累计；`ManuscriptView` 保存/加载/刷新/切章/卸载均带上下文 token 并防重复提交；插件视图、质量台、轨迹台、设定集、导入预览、模型设置、夜航面板、更新中心、设置页修复切项目/异步竞态与本地时间展示；非法章号路由重定向；`nightrun`/`import` query 消费；插件更新按同仓库匹配。
- **文档口径**：需求书 `FR-PLG-03/05`、`FR-AGT-05/06`，设计书 §7.4/§7.5，架构书 §8.4/§12.1/§12.2，规则书 §6.4/附录 C，`docs/plugin-publishing.md` 签名载荷与 seal 流程，`docs/README.md`、README、CHANGELOG 与 `docs/provider-compatibility.md` 同步 0.1.71；规则包 `1.1.1`、67 码 / 26 blocking / 41 advisory、15 门控、15 维 150 分不变。

### Fixed

- **插件提权与供应链风险**：缺失插件根时不再把 `$plugin` 指向项目；否定/字符类 glob 无法绕过章节与账本写保护；签名覆盖入口/整包摘要与公钥指纹；仅清单自报官方仓库的安装升级版不再获得渲染进程工具桥信任；损坏密钥文件不会覆盖健康 `.bak`。
- **夜航与持久化状态错误**：已归档章可直接被夜航重跑覆盖；结算后超预算仍继续；预算/取消/人工闸门被 `onError=skip` 吞掉继续空转；P6 合法豁免仍被原始 check 永久拦截；归档幂等分支跳过缺失/损坏文件检查；陈旧锁恢复可能误删新锁；空白规划章把导入推到错误章号；复制项目丢失自定义评分门槛；回退后残留旧分数与门控记录。
- **规则误报/漏报与锚点错位**：修正 R-C-03/04/06/07、R-X-06、R-F-01、R-W-14 与规则包扩展/互斥口径；同段重复引文高亮不再总跳到第一处；CRLF 段落切分正确。
- **渲染层串书与时间错误**：切项目/切章后旧请求不再覆盖新数据；稿件保存/刷新/自动保存不覆盖新章或已保存草稿；导入预览参数变化立即失效；设置页开关即时作用于稿件台；夜航剩余章数使用实际报告章数；时间不再按 UTC 截取显示。

### Tests

- Vitest **1087 个 / 111 个文件**全部通过；覆盖率语句 **95.48%** / 分支 **89.72%** / 函数 **97.59%** / 行 **96.66%**（per-file ≥85%）。
- Chromium E2E **110 通过**（73 交互 + 15 验收 + 5 更新中心 + 17 视觉基线）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**（2.2 分钟；4/4 真实 opt-in 通过）；真实模型矩阵、专项探针与真实 Electron opt-in 结果见 `docs/release/v0.1.71.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；不改变任何判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- 旧版签名（未覆盖 `checksum`/`packageChecksum`/`publicKey`/`keyId`）需重新 `seal` + `sign`；未签名插件与既有安装记录兼容。

## [0.1.70] - 2026-12-18

### Added

- **G-C 归档抽查共享弹框**：新增 `apps/desktop/src/renderer/src/components/CheckpointSampleModal.vue` 与 `json-display.ts`（`formatJson` / `formatInlineValue` / `isStructuredValue`），指挥台、单章流水线与夜航控制台共用；摘要卡字段化逐行展示（原始数组渲染为列表、嵌套对象用 2 空格缩进 JSON），交接卡同时展示字段化内容与“交接 JSON（格式化）”代码块（等宽字体、可滚动、一键复制），彻底移除两处重复弹框与单行 `JSON.stringify` 原文展示。
- **夜航挂起原因契约**：`NightRunReport` / `HeadlessGenerateReport` 新增可选 `pauseReason`（`checkpoint` / `blueprint` / `quality` / `budget` / `cancelled` / `external` / `error`）；桌面与 headless 夜航注入 G-C 原因回调。
- **夜航 G-C 人工闸门续跑**：`NightRunPanel` 打开时刷新 G-C 状态，待确认时禁用开始并给出明确提示；因 G-C 挂起后显示“G-C 待确认”、待确认章节与剩余章数，提供“查看抽查 / 通过 G-C 并继续夜航”，通过后按本次请求剩余章数自动续跑；先查看抽查再手动通过时提供“继续夜航（剩余 N 章）”。
- **真实模型夜航闸门探针**：新增 `scripts/check-nightrun-checkpoint.ts` 与 `pnpm check:nightrun-gate`，验证 G-C 触发挂起、未通过前零成本零轨迹阻断、人工通过后从第 2 章续跑归档并再次触发 G-C；兼容真实模型正文触发质量门控（记录为 `quality` 挂起）。
- **回归测试**：新增 `tests/renderer/json-display.spec.ts`（4 项）、夜航 `pauseReason` 与 `onError=skip` 硬停止测试、夜航 G-C 挂起/续跑集成测试、P7 大写归一测试、审稿报告逾期结论测试、E2E 弹框格式化 JSON 与夜航 G-C 继续流程测试。

### Changed

- **夜航整轮硬停止条件**：`NightRunService` 对人工闸门 `INK_GATE_BLOCKED`（G-C/G-B）、预算耗尽 `INK_COST_BUDGET_EXCEEDED`、取消 `INK_RUN_CANCELLED` / `AbortError` 一律立即挂起并写 `pauseReason`，即使异常策略为 `skip` 也不再遍历剩余章节空转；普通章节异常仍遵循 `skip`。
- **夜航控制台状态文案**：日报状态在 G-C 挂起时显示“G-C 待确认”，进度文案区分 G-C、质量/门控、预算耗尽、中止与普通异常。
- **伏笔编号边界**：`missingForeshadowSummaryCodes()` 改为独立 token 边界匹配（`FS-1` 不再被 `FS-10`/`FS-11` 冒充），并兼容“伏笔动作”为数组/对象；`collectForeshadowFocus()` 将非正章号规范到 ≥1；`role-context.ts` 焦点说明同步为“到期/逾期只统计 planted/advanced 未回收项，另列出本章已回收 paid 项”。
- **P7 编号归一**：`applyLedgerDelta` 的 `foreshadow.upsert` 将 `code` 统一 `trim().toUpperCase()`，大小写混合不再新建重复伏笔行。
- **审稿报告结论**：`buildQualityReport()` 存在逾期伏笔时明确输出“仍有 N 条逾期伏笔待回收、推进或明确放弃”，不再误称全部通过。
- **文档口径**：需求书 FR-AGT-08、设计书 §6.3/6.4/7.2/7.4、架构书 §8.4、规则书 §14.1/§14.2/PG-13/附录 C、`docs/README.md`、README、CHANGELOG 与 `docs/provider-compatibility.md` 同步 0.1.70；规则包 `1.1.1`、67 码 / 26 blocking / 41 advisory、15 门控、15 维 150 分不变。

### Fixed

- **归档交接弹框 JSON 丑陋**：handoff 与嵌套摘要不再显示单行原始 JSON / `[object Object]`，改为结构化字段与 2 空格缩进格式化代码块，并可复制 JSON。
- **夜航人工闸门无法识别与续跑**：G-C 挂起不再被误报为“预算或质量触发挂起”；面板明确显示待确认章节与剩余章数，通过 G-C 后可直接继续剩余章数。
- **`onError=skip` 下取消/预算/闸门空转**：取消、预算耗尽、G-C/G-B 阻断不再被记成 skipped 并继续请求剩余章节，均立即挂起并保留断点。
- **P8 伏笔编号子串误判**：`FS-1` 不再被文本中的 `FS-10` 误判为已点名；模型输出数组/对象形态“伏笔动作”也能正确处理。
- **账本重复伏笔与逾期结论遗漏**：P7 小写/混合大小写伏笔编号命中同一行；审稿报告不再在存在逾期伏笔时宣称全部通过。

### Tests

- Vitest **1044 个 / 110 个文件**全部通过；覆盖率语句 **95.48%** / 分支 **89.34%** / 函数 **97.55%** / 行 **96.76%**（per-file ≥85%）。
- Chromium E2E **109 通过**（73 交互 + 14 验收 + 5 更新中心 + 17 视觉基线）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**；真实模型矩阵、专项探针、新增 `check:nightrun-gate` 与真实 Electron opt-in 结果见 `docs/release/v0.1.70.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；不改变任何判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- `NightRunReport.pauseReason` 为新增可选字段；`CheckpointSampleModal` 仅影响渲染层；旧项目含小写伏笔编号在后续 P7 同步时归一到同一大写编号。

## [0.1.69] - 2026-12-17

### Added

- **伏笔到期/逾期统一 helper**：新增 `packages/domain/src/foreshadow.ts`（`DEFAULT_FORESHADOW_PAYOFF_WINDOW`、`foreshadowDueChapter`、`isActiveForeshadowState`、`isForeshadowDueOnChapter`、`isForeshadowOverdue`、`collectForeshadowFocus`、`missingForeshadowSummaryCodes`）；`plannedPayoff` 统一为绝对计划回收章（缺省按埋设章 + 30 章窗口），`planted/advanced` 未回收且到期章小于当前章即逾期；机检 `R-P-12`、指挥台、App 活跃线索、连续性审计、审稿报告与提示词共用同一口径。
- **显式伏笔焦点上下文**：`role-context.ts` 对 `outliner`、`drafter`、`reviewer`、`continuity`、`archivist`（ledger 与 summary 两种模式）注入 required 的 `foreshadow_focus` 上下文块，明确列出“本章到期 / 已逾期未回收 / 本章已回收”三个清单及每类角色的动作要求；各角色 system 提示词（P2 章卡、P3/P5 执笔、P4 评审、P6 连续性、P7 账本、P8 摘要）同步更新。
- **P8 摘要/交接伏笔硬约束**：`ChapterStageService.finalize` 与 `NightChapterPipeline` 在摘要卡解析期调用 `missingForeshadowSummaryCodes`，到期/逾期/本章已回收伏笔的 FS 编号必须出现在 `summary.伏笔动作` 或 handoff 中；缺失触发 `parseWithRepair` 一次定向修复，二次仍缺失直接拒绝且不落盘；`PG-13` 在 P8/P9 再次校验并阻断。`WorkspaceService.ledgerSnapshot()` 增加 `paidChapter` 供摘要焦点识别“本章已回收”。
- **新增真实模型伏笔焦点探针**：`scripts/check-foreshadow-focus.ts` 与 `pnpm check:foreshadow`，第 1 章归档后种下 1 条逾期伏笔（FS-001）与 1 条本章到期伏笔（FS-002），第 2 章真实生成后校验摘要/交接必须按编号点名；同时新增 `tests/domain/foreshadow.spec.ts` 与 P8 解析修复/门控回归。

### Changed

- **R-P-12 口径修正**：`detectPlot` 使用 `isForeshadowOverdue`，修复旧实现只检查 `planted`、忽略 `advanced`、把绝对 `plannedPayoff` 当相对窗口且边界差一章的问题；规则标题/guidance 与文档同步，严重度仍为 advisory。
- **界面/报告逾期口径**：`CommandView`、`App.vue` 活跃线索、`ContinuityAuditView` 与 `qualityReport` 统一按“下一待写章（已归档 + 1）”计算逾期，包含 `planted/advanced` 与缺省 30 章窗口；默认窗口与边界不再与机检不一致。
- **提示词契约**：`summarySystemContract`、`ledgerSystemContract`、`roleSystemPrompt` 要求模型在 P7 只依据正文明确变化输出 `foreshadow.upsert`、不得凭逾期/计划把状态改为 paid，并在 P8 摘要/交接口径名具体 FS 编号。
- **文档口径**：需求书 FR-WB-06/FR-SRH-04、设计书 §7.4、架构书 §8.4、规则书 §2.2 N-36/§14.2/PG-13/附录 C、`docs/README.md`、README、CHANGELOG 与 `docs/provider-compatibility.md` 同步 0.1.69 口径；规则包 `1.1.1`、67 码 / 26 blocking / 41 advisory、15 门控、15 维 150 分不变。

### Fixed

- **逾期伏笔模型“看得到数据但没被明确告知”**：过去模型仅拿到原始账本，需要自己比较 `plannedPayoff` 与章号；现在 P2–P8 显式注入 `foreshadow_focus`，列出本章到期/已逾期/本章已回收伏笔与阶段动作要求。
- **逾期伏笔一直无人回收/无阶段兜底**：P8 摘要卡与 handoff 现在必须点名到期/逾期/本章已回收的 FS 编号，缺失先触发一次带明确错误的定向修复，二次仍缺失阻断 P8/P9，不再静默放行。
- **口径漂移**：统一 `plannedPayoff` 绝对章号与默认 30 章窗口、`planted/advanced` 活跃状态与“到期章 < 当前章”判断，修复指挥台显示逾期但 P4/P6 `R-P-12` 不提示、以及界面边界差一章的问题。

### Tests

- Vitest **1034 个 / 109 个文件**全部通过；覆盖率语句 **95.52%** / 分支 **89.26%** / 函数 **97.55%** / 行 **96.79%**（per-file ≥85%）。
- 新增/更新回归：`tests/domain/foreshadow.spec.ts`（5 项：绝对到期/默认窗口/活跃状态/焦点三清单/P8 点名与循环 handoff 边界）、`tests/rules/detectors.spec.ts`（R-P-12 advanced/边界/默认窗口）、`tests/engine/role-context.spec.ts`（foreshadow_focus 各角色注入与动作要求）、`tests/gates/gates.spec.ts`（PG-13 具体要求 FS 编号）、`tests/engine/chapter-stages.spec.ts` / `tests/engine/nightrun-pipeline.spec.ts`（P8 摘要缺失一次修复成功、二次缺失不落盘）。
- Chromium E2E **108 通过**；Electron **9 通过 + 4 个真实模型 opt-in 跳过**；真实模型矩阵、专项探针、新增伏笔焦点探针与真实 Electron opt-in 结果见 `docs/release/v0.1.69.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；`R-P-12` 仍为 advisory，不改变门控阻断集合。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- `foreshadow_focus` 为上下文新增块，`UpdateReleaseInfo` 等既有契约不变；旧项目缺少 `plannedPayoff` 的伏笔现在按埋设章 + 30 章默认窗口计算，属于口径统一。

## [0.1.68] - 2026-12-17

### Added

- **Release Notes HTML 安全渲染器**：新增 `apps/desktop/src/renderer/src/utils/release-notes-html.ts`（`renderReleaseHtmlNotes` / `looksLikeHtmlReleaseNotes` / `releaseHtmlExcerpt` / `escapeReleaseHtml`），使用无 DOM 依赖的字符串解析器将 GitHub Atom 与 `electron-updater` 回退返回的 HTML 正文归一化为受控 HTML：支持标题、段落、引用、有序/无序/嵌套/任务列表、表格与对齐、代码块（语言栏）、行内代码、粗体/斜体/删除线、链接、图片说明、复选框与分隔线；`script/style/iframe/object/embed/noscript/template/svg/math/textarea/title/head/meta/link/base` 等危险标签连同内容丢弃，事件/未知属性忽略，命名与数字实体安全解码后统一转义，链接只允许 `http(s)`/`mailto`/相对路径，图片仅渲染为文字提示且不发起远端请求。
- **双模式 Release Notes 渲染**：`renderReleaseNotes()` 自动识别 GitHub 渲染 HTML（含前置注释）与 Markdown；Markdown 继续走原有受控解析，HTML 交给白名单解析器。`releaseNotesExcerpt()` 从 HTML 提取纯文本摘要；更新中心标签改为“Markdown / HTML · 安全渲染”，空态说明同步调整。
- **更新元数据 HTML 兜底**：`parseReleasePayload()` 在缺少 `body` 时兼容 `body_html`；`releaseFromUpdateInfo()` / `notesFromUpdateInfo()` 保留 `electron-updater` 的 HTML `releaseNotes`，`fullChangelog` 数组场景以 `<h3>` 拼接版本标题，不把 HTML 误拼到 Markdown 标题后。

### Changed

- **相关文档口径**：需求书 FR-SET-08、设计书 §7.9/§9、架构书 §15、`docs/README.md`、README、CHANGELOG、`docs/provider-compatibility.md` 与发布说明同步 0.1.68 的 Markdown/HTML 双模式与白名单纯净化口径；规则包与门控阈值不变。

### Fixed

- **GitHub API 限流/不可达时发布说明无格式**：此前 `api.github.com` 被限流后回退到 `electron-updater`，其从 `releases.atom` 取的 `<content type="html">` 是 GitHub 渲染后的 HTML（`<h1>`、`<blockquote>`、`<table>`、`<code>` 等），旧渲染器按 Markdown 处理会把整段 HTML 转义成无格式纯文本；现在同类 HTML 也能渲染标题、引用、表格、列表、代码块与安全链接。
- **设置页摘要把 HTML 标签原样显示**：`releaseNotesExcerpt()` 新增 HTML 纯文本提取，设置页“应用更新”卡片不再出现 `<h1>` 等原始标签。
- **HTML 发布说明 XSS/外链风险**：`script`、事件属性、`javascript:`/`data:` 链接、远程图片与危险嵌入标签全部被丢弃或忽略；实体编码的 HTML 也会再次转义，不执行远端脚本。

### Tests

- Vitest **1023 个 / 108 个文件**全部通过；覆盖率语句 **95.47%** / 分支 **89.13%** / 函数 **97.47%** / 行 **96.75%**（per-file ≥85%）。
- 新增/更新回归：`tests/renderer/release-notes.spec.ts`（HTML 标题/引用/列表/任务项/表格对齐/代码块/链接/图片/实体、XSS 与危险协议过滤、HTML 摘要、Markdown 兼容）；`tests/desktop/updater.spec.ts`（HTML `releaseNotes` 单字符串/数组保留、`body_html` 兜底与 Markdown 优先）；`tests/e2e/update.spec.ts`（HTML 发布说明完整渲染、XSS 不执行、外链不加载、链接拦截与设置摘要）；`tests/electron/update.spec.ts`（真实 Electron 本地 feed 返回 GitHub HTML 发布说明）。
- Chromium E2E **108 通过**（72 交互 + 14 验收 + 5 更新中心 + 17 视觉基线）；Electron **9 通过 + 4 个真实模型 opt-in 跳过**；真实模型矩阵、专项探针与真实 Electron opt-in 结果见 `docs/release/v0.1.68.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- `UpdateReleaseInfo.notes` 仍为纯字符串，调用方无需迁移；旧 Markdown 发布说明与自定义 JSON feed 兼容；HTML 仅作为新增输入格式经白名单渲染。

## [0.1.67] - 2026-12-17

### Added

- **共享账本 delta 解析与校验**：新增 `packages/engine/src/ledger-delta.ts`，导出 `parseLedgerDeltaPayload()` / `validateLedgerDeltaOperations()` / `normalizeLedgerItemState()`；在模型返回解析阶段即校验七类 op（`entity.upsert` / `item.upsert` / `foreshadow.upsert` / `timeline.add` / `faction.upsert` / `power.upsert` / `address.upsert`）的必填字段与枚举，支持 `story_time -> storyTime` 别名，`timeline.add` 必须含非空 `storyTime`/`summary`，未知 op 拒绝；物品状态统一归一化 `holding/destroyed/transferred/missing` 与常见别名（`held/lost/持有/遗失/转交` 等）。
- **阶段推进统一守卫**：`WorkspaceService` 新增/强化 `assertReviewFreshAndPassing()`、`assertP7Passed()`、`assertP8Finalized()` 与 `assertStageAdvanceAllowed()`；`transitionStage()` 进入 P6/P7/P8/P9 强制校验当前正文绑定的 P4 评审/P4+P5 门控、P6 检查、P7 delta 与 P7 门控、P8 final 与 P8 门控；`submitStage(P6+)`、`ChapterStageService.check/semanticCheck/syncLedger/finalize` 与 `archiveChapter` 复用同一守卫链。
- **新增回归测试**：`tests/engine/ledger-delta.spec.ts`（七类合法 op、`story_time` 别名、缺字段/枚举/未知 op/超限拒绝、物品状态归一化）；`tests/engine/nightrun-pipeline.spec.ts` 与 `tests/engine/chapter-stages.spec.ts` 新增 P7 账本 delta 一次修复后成功、二次仍缺字段不写账本、P5 修订后跳级拒绝、缺失评审快照/P6 校验/P7 delta/P8 final 拒绝、P5 回归门控覆盖顺序等回归；`tests/renderer/next-step.spec.ts` 增加 P5 下一步文案断言。

### Changed

- **账本提示词契约**：账本整理员 system 契约列出七类 op 必填字段与枚举，明确 `timeline.add` 必须输出非空 `storyTime` 与 `summary`，补充示例并禁止未知 op / 合并 op。
- **阶段推进与旧评审收紧**：缺少 `subjectHash` 的 P4 评审不再被快照守卫跳过；P5 修订/去 AI 味精修后正文变化，必须先重新评审 P4；存在当前正文修订基线时，比最新 P4 通过记录更新的 P5 回归门控失败也会阻止进入 P6+（人工复审合并入 P4 门控后可覆盖旧失败）。
- **稿件台与指挥台阶段引导**：`ManuscriptView` 读取流水线阶段并提示下一步；接受 P5 修订或应用去 AI 味精修后高亮“评审 P4”，显示“P5 修订后正文已变化：请先重新评审 P4，再运行 P6/P7”；P6 按钮仅 P4/P6 可用、P7 仅 P6/P7、P8 仅 P7/P8，其余阶段禁用并带 title 提示；`PipelineBoard` 增加 P4/P5 的“运行 P4 评审”与 P4/P6 的“运行 P6 机检”，隐藏“转到 P6/P7/P8/P9/done”绕过按钮并显示 P5 回归提示；`buildNextStep()` 的 P5 文案明确先重新评审 P4。
- **文档口径**：需求书 FR-PIPE-02/07、FR-WB-04，设计书 §7.2/7.3，架构书 §8.2/8.4/8.5，规则书 §2.1/§14.1/PG-12 与附录 C 同步 0.1.67 守卫与账本解析契约；规则包 `1.1.1` 与既有门控阈值不变。

### Fixed

- **P7 `timeline.add` 缺字段绕过修复**：旧解析器只检查 `delta` 数组与 `op`，缺 `summary/storyTime` 的 `timeline.add` 会绕过 `parseWithRepair()`，直到 `applyLedgerDelta()` 才抛错；现在解析期统一调用 `parseLedgerDeltaPayload()`，缺字段会带明确校验错误触发一次定向修复，修复后继续归档；二次仍非法直接拒绝且不写账本/delta、不推进 P7。
- **P5 修订后未重新评审 P4 即可进入 P6/P7**：引擎在 `transitionStage`、`submitStage`、`check/semanticCheck`、`syncLedger`、`finalize`、`archiveChapter` 强制 review 快照与门控校验，并对缺失 `subjectHash`、旧快照、P4/P5 门控失败给出明确中文提示；手动阶段迁移不能再绕过 P4 复审、P6 校验、P7 账本或 P8 定稿。
- **手动点 P7/P6 前置提示混乱**：稿件台/指挥台按钮按当前阶段禁用或提供正确动作，P5 阶段明确提示先重新评审 P4，避免点 P7/P6 才收到笼统的“先完成 P6 校验”。

### Tests

- Vitest **1019 个 / 108 个文件**全部通过；覆盖率语句 **95.47%** / 分支 **89.13%** / 函数 **97.47%** / 行 **96.75%**（per-file ≥85%）。
- Chromium E2E **107 通过**（新增/扩展稿件台 P5 禁用与重新评审引导、指挥台 P5 提示与隐藏绕过按钮断言，全量 2.1 分钟）。
- Electron **8 通过 + 4 个真实模型 opt-in 跳过**；真实模型、专项探针与矩阵结果见 `docs/release/v0.1.67.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- 新增解析器与守卫为增量 API；历史项目中缺少 `subjectHash` 的旧 P4 评审需重新评审 P4 才能进入 P6+，这是修复绕过漏洞的有意收紧。

## [0.1.66] - 2026-12-16

### Added

- **应用内更新中心**：新增宽幅 `UpdateCenterModal` 与设置页“应用更新”卡片（`AppUpdatePanel`）；展示当前/最新版本轨道、状态徽标、Release 名称/标签/发布时间/资产清单、平台支持说明、下载进度条与速度、错误提示和安装操作；彻底移除更新流程中的原生 `dialog.showMessageBox` 弹框（检查/下载/安装/失败/平台说明全部在应用内呈现）。
- **Release 描述样式与安全渲染**：新增 `apps/desktop/src/renderer/src/utils/release-notes.ts`（`renderReleaseNotes` / `releaseNotesExcerpt` / `escapeReleaseHtml`）与 `update-format.ts`；支持标题、段落、引用块（含内部 Markdown）、有序/无序/嵌套/任务列表、表格与对齐、围栏代码块（语言栏）、行内代码、粗体/斜体/删除线、链接与分隔线；原始 HTML 一律转义，危险协议拒绝，远端图片不加载，链接点击统一打开发布页；配套完整暗/亮主题排版样式与两张视觉基线。
- **GitHub Release 元数据与状态机**：主进程新增 `UpdateState` 单一状态源（`idle/checking/available/not-available/unsupported/downloading/downloaded/scheduled/error`）、`UpdateStateEvent { state, open }` 与事件推送；`updater.ts` 新增 `parseReleasePayload` / `releaseFromUpdateInfo` / `resolveUpdateFeedUrl` / `isAllowedUpdateFeedUrl` / `updateAssetKind`；请求 GitHub Releases API（6s 超时、768KB 上限、仅官方端点附带 `INKCUBE_GITHUB_TOKEN`），回退 electron-updater `UpdateInfo`；`INKCUBE_UPDATE_FEED_URL` 仅允许 HTTPS 或本机 HTTP 且拒绝带凭据 URL。
- **新增 IPC / preload**：`ink:app:update-state`、`ink:app:update-state-changed`、`ink:app:update-download`、`ink:app:update-install`（`now` / `quit`，zod 白名单）；`InkBridge.app` 新增 `updateState` / `downloadUpdate` / `installUpdate` / `onUpdateState`；`UpdateCheckResult` 扩展可选 `release` / `canAutoUpdate` / `supportMessage` / `checkedAt` / `source`。
- **下载与安装体验**：实时 `download-progress` 写入百分比/已传/总量/速度并更新任务栏进度；下载完成进入 `downloaded`；支持“立即重启安装 / 退出时安装”；有生成或夜航任务运行时 UI 禁用立即安装且主进程二次校验拒绝，避免中断写作事务。

### Changed

- **检查入口统一**：设置页“检查更新”、托盘“检查更新…”（先显示主窗口再打开更新中心）与启动 15s 自动检查共享同一套更新状态与更新中心；自动检查仅首次发现新版本弹窗，手动/托盘始终打开；开发态/macOS/deb 手动检查仍读取 Release 说明与资产并以 `canAutoUpdate: false` 引导手动下载；自动/冒烟/`INKCUBE_DISABLE_AUTO_UPDATE=1` 不联网。
- **设置页“数据与诊断”**：新增独立应用更新面板（墨印光晕、三格版本信息、Release 摘要、自动检查开关、支持矩阵），原诊断面板中的更新开关/按钮/状态迁移到更新面板；窄设置栏自动折成单列。
- **文档口径**：需求书 FR-SET-08、设计书 §7.8/§7.9/§9、架构书 §15、README、docs 导航与 CHANGELOG 同步 0.1.66 更新中心与 Release Notes 安全渲染口径。

### Fixed

- **更新原生弹框样式割裂**：更新检查/可用/下载失败/下载完成/不支持平台等不再弹 Electron 原生 MessageBox，统一在应用内更新中心展示并可继续操作。
- **Release 描述从不展示**：更新中心完整展示 GitHub Release 正文并带 Markdown 样式；旧 `UpdateCheckResult` 只带版本号的问题修复；API 不可用时回退 `UpdateInfo` 的 releaseNotes/files。
- **非自动更新平台信息缺失**：macOS、deb、源码环境与开发态手动检查可读取完整 Release 说明、日期、标签与资产列表（即使无法应用内安装），不再只有一句“不支持自动更新”。
- **安装安全**：忙碌任务运行时“立即重启安装”在 UI 与主进程双重拒绝；下载/检查错误均有更新中心内可行动错误与重试/发布页入口。

### Tests

- Vitest **1006 个 / 107 个文件**全部通过；覆盖率语句 **95.39%** / 分支 **89.06%** / 函数 **97.45%** / 行 **96.67%**（per-file ≥85%）。
- 新增/更新回归：`tests/desktop/updater.spec.ts`（+5）、`tests/renderer/release-notes.spec.ts`（5）、`tests/contract/ipc-validation.spec.ts`（新通道/安装模式校验）、`tests/e2e/update.spec.ts`（4 项更新中心交互）、`tests/e2e/visual.spec.ts`（更新中心与设置更新面板 2 张视觉基线）、`tests/e2e/acceptance.spec.ts`（设置检查更新打开更新中心并关闭）、`tests/electron/update.spec.ts`（真实 Electron 本地 Release feed、Markdown 渲染/HTML 转义、0 次原生弹框、1024 布局与非法 IPC 校验）。
- Chromium E2E **107 通过**；Electron **8 通过 + 4 个真实模型 opt-in 跳过**。真实模型、专项探针与矩阵结果见 `docs/release/v0.1.66.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；更新中心不改变任何判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- `UpdateCheckResult` 与 `InkBridge.app` 仅新增可选/新增方法；旧调用方与旧项目无需迁移；不触发更新检查时不产生额外网络请求。

## [0.1.65] - 2026-12-16

### Added

- **定点精修确定性事实/格式守卫**：`validateHumanPolishEdits()` / `applyHumanPolishEdits()` 新增 `HumanPolishValidateOptions.protectedTokens`；拒绝删除仅在修改范围内出现的数字/编号、拒绝编辑凭空新增数字、拒绝删除账本实体名/别称/物品名与章卡 POV/hook 专名；拒绝替换文本与相邻原文重复，拒绝引入标题/Markdown/HTML/零宽字符。`ChapterStageService.polishProtectedTokens()` 从账本与章卡收集保护 token，`suggestHumanPolish()` 与 `applyHumanPolish()` 双重校验。
- **人味摘要扩展**：`HumanPolishAuditSummary` 与 `summarizeHumanTextureAudit()` 新增弱化副词计数、上帝视角、三连排比、最长连续短句、段长变异系数、单句成段占比；稿件台“去 AI 味”弹框与 CLI `polish` 输出同步展示；`pnpm check:human` 的 severe 阈值补齐上帝视角、三连排比、弱化副词密度与电报体短句。
- **CLI `polish` 预算硬闸**：新增 `--budget <yuan>`（缺省为项目剩余预算），校验运行预算 ≥1 分并用 `CostService` 预占项目/运行/全局预算，调用结束或异常在 `finally` 结算/释放；项目预算耗尽、非法预算、缺 Key 均不发起模型调用。
- **真实探针与 IPC 主链回归**：`pnpm check:polish` 扩至 5 场景（`stream/on/low`、`non-stream/on/high`、`stream/on/max`、`stream/off`、`non-stream/off`），预置账本人物/别称/物品并输出 `rejectedReasons`；新增 Electron 本地兼容模型“去 AI 味精修生成、选择性应用与 stale 校验”测试与 E2E 弹框宽度/新指标断言。

### Changed

- **提示词与规则口径**：humanizer/执笔/评审/修订提示词新增数字、编号、日期、金额与专有名词逐字保留、不得新增原文没有的数字、不得引入 Markdown/HTML/零宽字符；规则书 §5.7、N-37/N-38、需求书 FR-PIPE-10/FR-MS-05 与设计/架构/文档导航同步 0.1.65 口径。
- **精修校验细节**：修改理由超过 500 字时截断为 501 字内（含省略号），避免单条 `rejected`/`edits` 携带超长理由。

### Fixed

- **重叠匹配漏检重复定位**：之前 `body.indexOf(before, start + before.length)` 会漏掉重叠出现（如 `"哈哈哈"` 在 `"哈哈哈哈"` 中），导致非唯一 `before` 被误应用；改为从 `start + 1` 复查并拒绝。
- **标题章号掩护正文事实被删**：标题行（`#`/多级标题、可带前导空格）中的章号/标题不再计入“别处出现过”的豁免，正文唯一的 `1 号柜` 等数字不会因标题含 `1` 而被误删豁免。
- **事实与格式注入假绿**：模型提出删除 `0713` 等唯一编号、删除 `沈砚` 等账本专名、新增 `1999`、复制相邻原句或引入 Markdown/HTML/零宽字符时，现进入 `rejected` 且不写入正文；不再依赖模型自觉。
- **`check:polish` 场景覆盖与 CLI 输出**：补齐流式/非流式、思考开/关、low/high/max 共 5 个配置并校验账本专名保护；E2E 验证 1024 宽度下弹框不溢出。

### Tests

- Vitest **996 个 / 106 个文件**全部通过；覆盖率语句 **95.39%** / 分支 **89.06%** / 函数 **97.45%** / 行 **96.67%**（per-file ≥85%）。
- 新增/更新回归：重叠匹配、数字/专名/相邻重复/格式注入拒绝、标题章号不豁免、新增数字拒绝、理由截断、账本别称/物品与无章卡保护、humanizer 提示词数字/格式约束；CLI polish 预算耗尽与非法 `--budget`；Electron IPC 去 AI 味精修生成/选择性应用/stale 校验；E2E 新指标与弹框布局。
- Chromium E2E **101 通过**；Electron **7 通过 + 4 个真实模型 opt-in 跳过**。真实模型、Provider 矩阵、人味体检/定点精修/开书/QA 矩阵结果见 `docs/release/v0.1.65.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；人味体检、定点精修与新增守卫不改变任何判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个（humanizer 为提示角色）。
- `HumanPolishAuditSummary` 只新增字段；`HumanPolishValidateOptions` 为新可选参数，旧调用方与旧项目无需迁移。

## [0.1.64] - 2026-12-16

### Added

- **去 AI 味调研与落地口径**：新增 `docs/de-ai-writing-research.md`，梳理 2026 中文网文改稿/英文 humanize 实践，确定 preservation-first、删除测试、故事→用笔→表达三层顺序、短句是工具不是默认、风格声口优先等口径，并映射到人味指南、P5 修订边界与 N-37/N-38。
- **人味体检 2.0**：扩展 `auditHumanTexture()`——新增弱化副词（微微/淡淡/缓缓/轻轻）密度与命中、上帝视角/预告（殊不知/多年以后/他不知道的是/预示着等）、三连排比/递进堆叠命中；新增叙述层短句（≤8 字）占比/最长连续短句、单句成段占比与段长变异系数；`formatHumanTextureAudit()` 分组展示并强调“不机械删除、不编造原文没有的道具/经历/数据”。仍只作参考，不是门控。
- **定点去 AI 味精修（Human Polish）**：新增 `packages/engine/src/human-polish.ts`（`parseHumanPolishPayload` / `validateHumanPolishEdits` / `applyHumanPolishEdits` / `summarizeHumanTextureAudit`）、独立 `humanizer` 提示角色（`PromptRole`，消费执笔规则子集与 14 条叙事规则）与 `ChapterStageService.suggestHumanPolish()` / `applyHumanPolish()`；单次最多 12 条逐字 search/replace 修改对，校验唯一逐字定位、前后非空且不同、长度上限、不重叠、不改/不增章节标题，失效条目返回 `rejected` 不写正文；应用选中条目走既有 `applyRevision` 写 revision 并推进 P5，不自动归档。
- **稿件台“去 AI 味”入口**：操作栏新增按钮与逐条确认弹框，显示修改前后人味体检摘要、问题类别、中文理由与红删绿增对比，支持逐条勾选/取消、取消关闭；沿用已归档只读、空正文与运行中写锁禁用规则。
- **CLI 与真实探针**：新增 `inkcube polish <projectRoot>`（默认 dry-run 输出修改对，`--apply` 落盘；复用 generate 的 Provider/流式/思考/effort/上下文参数与成本轨迹），新增 `pnpm check:polish` 真实模型探针与 `pnpm check:human` 的 thinking off 场景。
- **IPC 与契约**：新增 `HUMAN_POLISH_CATEGORIES`、`HumanPolishEdit` / `HumanPolishRejected` / `HumanPolishAuditSummary` / `ChapterHumanPolishReport` / `ChapterHumanPolishApplyReport`、`chapterHumanPolish` / `chapterApplyHumanPolish` 通道与 preload 绑定；IPC zod 校验限制最多 50 条、类别枚举、before/after ≤4000 字。

### Changed

- **执笔/评审/humanizer 提示词**：增补“短句是工具不是默认（常态逗号长句约 20–30 字，短句留关键重拍，防电报体）”“先保事实再谈人味，不得编造原文没有的道具/手续/经历/数据”“删除测试与三层顺序”“风格声口优先”等硬约束；评审 AI 味 issue 口径与 `humanTextureGuidance` 同步。
- **P5 修订边界**：自动修订与人工修订的人味 block 增加 preservation-first、删除测试、防电报体与风格声口优先约束，仍然只改 blocker 涉及段落。
- **模型 plumbing**：`polish` purpose 映射 P5 / drafter agent / `humanizer` 缓存角色 / JSON 模式 / 动态输出预算；不引入新模型角色 YAML 或新依赖，智能体仍为 8 个、内置插件仍为 12 个。

### Fixed

- **人味体检与修订二次盲区**：P5 人味修订此前只有“不得新增未发生事件”一句，缺少“不得为显得人味编造道具/经历”“不要改成电报体”“风格声口优先”；现已写入执笔、评审、humanizer、自动修订边界与 N-37/N-38 规则说明。
- **体检节奏盲区**：此前句长变异/短对白只能发现“太均匀/太完整”，无法提示通篇短句电报体与单句成段过碎；人味体检 2.0 补齐短句占比、连续短句、单句成段比例与段长 CV 参考信号。
- **对话口吻豁免**：叙述层新增的弱化副词/上帝视角/三连排比体检与既有对比句/破折号一样先剥离引号内容，不误伤角色台词。

### Tests

- Vitest **991 个 / 106 个文件**全部通过；覆盖率语句 **95.37%** / 分支 **88.99%** / 函数 **97.50%** / 行 **96.66%**（per-file ≥ 85%）。
- 新增/更新回归：人味体检 2.0 新信号与对话豁免、humanizer system/prompt/缓存稳定、逐字校验全部拒绝分支（空/过短/无变化/未找到/重复/标题/重叠/超长/超限）、JSON 修复成本累加、应用写 revision 与 P5、归档/空章保护、IPC 校验、CLI polish dry-run/apply/缺 Key、E2E 逐条勾选只应用所选条目。
- Chromium E2E **101 通过**；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。真实模型、Provider 矩阵、人味体检/定点精修探针与 QA 矩阵结果见 `docs/release/v0.1.64.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；人味体检与定点精修不改变任何判定阈值。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个，智能体 YAML 仍为 8 个。
- `InkBridge` 仅新增 `chapter.humanPolish` / `chapter.applyHumanPolish`，旧调用方与旧项目无需迁移；已归档章、旧导出包与旧 `.inkproject` 不受影响。

## [0.1.63] - 2026-12-15

### Added

- **规则包编译期断言补齐**：`loadRulepackRuntime()` 执行规则书 §9.2 第 2–7 条——未知规则码拒绝、每码 owner 唯一与扩展 owner 冲突拒绝、`exemptions.allow`/`mutex` 引用完整性、阈值区间与 `avgSentenceLen.min ≤ max`、正则编译/嵌套量词检查与 1000 字符压测 < 5ms、词表唯一条目/≤64 字/无零宽/无前后空白/UTF-8 NFC、severity 只升不降（降级必须显式 `downgrade: true`）。`check:contract` 同步调用运行时 loader 验证内置规则包。
- **结构化账本对账差异**：`LedgerConflict` 新增可选 `diff` 字段，`reconcileLedger()` 输出 `missing_in_ledger`（正文出现未登记说话人）、`missing_in_text`（账本首次登记实体未在本章正文出现）与 `locked_drift`（锁定字段漂移，附 entity/field/expected）；设定集对账面板显示差异类型，仍只报告不自动改稿。
- **投稿包 `sensitiveFlags` 透传**：`SubmissionRequest`、IPC 参数校验、主进程投稿包导出与 CLI 新增 `--sensitive <a,b>` 均支持显式敏感标记；自动检测 `R-X-06` 语义保持不变。

### Fixed

- **投稿包 SC-09 漏检 HTML 实体**：`evaluateSubmission` 改用与门控相同的 `detectAll` 检查全部 R-F blocker，`&nbsp;` 等 HTML 实体不再被判通过；`lintText` 同步补齐 HTML 实体、R-F-06 段首空格与 R-F-11 数字/单位混排，避免与 `detectAll` 结论不一致。
- **轨迹回放/分叉绕过预算硬闸**：`replayTraceRun` 调用前检查项目余额、单章预算与全局日预算（含 in-flight 预占），调用期间经 `GlobalCostPool` 预占、结束后释放；拒绝时抛出 `INK_COST_BUDGET_EXCEEDED`，不再绕过预算或让成本账本失真。
- **项目导出与生成写入竞态**：`exportProject` 纳入项目级写锁与变更通道，运行中的章节/阶段/蓝图/夜航任务会阻止同项目导出，避免读取半套产物。
- **`INV-TX` 跳过四位数章号**：不变量校验的文件名正则从固定三位改为 `\d{3,}`，`chapter-1000.md` 及后续章号归档文件的篡改能被正确检出。
- **账本带 id 局部纠正重置省略字段**：`saveLedgerEntry` 在更新已有行时保留未提供的章号、时间、摘要、地点、cast、势力关系/证据、能力字段、物品状态/归属/证据、称谓上下文与禁忌处罚等旧值，显式空值仍按校验规则处理。
- **豁免缺少 journal 审计**：`saveExemption` 在写 `state/exemptions.yaml` 后追加 `gate.exemption` journal 记录（含豁免 id、章号、规则码与理由）。
- **自动修订第二轮丢失思考设置**：主进程单章生成第二次及之后的自动修订调用补齐 `thinking` 透传，与首轮保持一致。

### Tests

- Vitest **974 个 / 105 个文件**全部通过；覆盖率语句 **95.27%** / 分支 **88.84%** / 函数 **97.38%** / 行 **96.57%**。
- 新增/更新回归：规则包编译断言逐项拒绝、词表卫生、真实规则包运行时校验；结构化对账三类差异（含 UI 显示）；SC-09 HTML 实体与 `lintText` 一致性；回放预算硬闸与全局预占分支；四位数章号 `INV-TX` 篡改检测；账本局部纠正字段保留；豁免 journal 审计；IPC `sensitiveFlags` 校验。
- Chromium E2E **100 通过**；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。真实模型、Provider 矩阵与回归探针结果见 `docs/release/v0.1.63.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变；编译断言不改变判定结果。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- `SubmissionRequest` 与 `LedgerConflict` 仅新增可选字段，旧调用方与旧项目无需迁移。
- 已归档章、旧导出包与旧 `.inkproject` 不受影响。

## [0.1.62] - 2026-12-15

### Changed

- **书架导出弹框重设计**：不再使用会被 `.n-modal.n-card { overflow: hidden }` 裁切、无法滚动的 `n-select` 下拉框，改为直接展示全部 5 种格式的选择卡（Markdown / 纯文本 / DOCX / EPUB 3 / `.inkproject` 整包），附格式说明、当前项目信息与导出结果路径；目录开关仅在 MD/DOCX 显示，整包卡片通栏并说明排除项与恢复方式。
- **导出弹框可访问性**：格式卡使用 `role="radiogroup"` / `role="radio"` + `aria-checked`，支持键盘焦点与窄屏单列布局；切换格式会清空旧导出结果，避免误认路径。

### Fixed

- **投稿包 SC-06/SC-07 假绿**：`evaluateSubmission` 只用调用方传入的 `sensitiveFlags` / `forbiddenWords`，未传时即使正文含未成年保护违规或平台禁词也显示通过。现在自动运行 `R-X-06`（阻断 SC-06）与 `R-X-02`（SC-06 提示供编辑复核）；SC-07 自动提示 `R-X-01`，显式 `forbiddenWords` 仍判失败。`PlatformComplianceView` 文案与规则书 §9.4、附录 B（R-X blocking 2 / 合计 26）同步修正。
- **OpenCode 接口族与 Base URL 脱节**：设置页切换 OpenCode 接口族时官方 Go Base URL 不更新，用户容易把 Anthropic 请求发到 OpenAI 端点；现在在官方端点之间联动（OpenAI Chat / Responses ↔ Anthropic Messages），保留自定义网关与非 Go 路径；OpenCode Chat 也展示“Chat 输出上限字段”控件。
- **OpenCode `maxTokensField` 未透传**：`createLlmProvider` 的 `opencode` 分支现在把 `maxTokensField` 传给 Provider；`auto` 继续使用 OpenCode 的 `max_tokens` 默认。
- **设定集保存清空省略字段**：`saveEntity` 在未传 `locked` / `firstChapter` / `status` 时保留原值，不再无端清空锁定字段或触发 G-D 误报；显式修改锁定字段仍必须填写 reason。人工账本纠错物品状态支持 `missing`，与模型 delta 和 P7 账本一致。
- **跳过归档事务直接 done**：`WorkspaceService.transitionStage` 与 `PipelineEngine.transition` 拒绝直接迁移到 `done`，归档必须走七步事务与 P9 门控；复制项目继承源项目严格风格设置。
- **修订标题错章号/重复标题**：新增共享 `normalizeChapterMarkdown`，P3 初稿、字数修复稿与 P5 修订稿统一校正为章卡标题，清理模型输出的错误章号或重复标题行，同时保留“第二天”等正常正文开头。
- **整包把旧导出套进新包**：`.inkproject` 排除 `exports/`（整包默认就输出在那里，重复导出会套娃膨胀）；用户 `snapshots/` 仍随整包保留。
- **诊断日志漏脱敏 OpenCode Key**：`oc_sk_...` 格式密钥此前不会被 `sk-...` 规则抹去；诊断包日志与插件错误/权限值现在都脱敏 `oc_sk_`、`sk-` 与 Bearer 令牌。
- **结构化修复二次失败成本丢失**：`parseWithRepair` 在二次校验失败的 details 中记录累计 `costCents`；`nightrun-pipeline` 连续截断错误详情同步 2000–4999 字目标修复轮次为 6（而非 4）。
- **稿件台快速切章竞态**：`refreshAncillary` 结果写回前同时校验 `chapterNo`，旧章节辅助数据不会落入新章。

### Tests

- Vitest **965 个 / 104 个文件**全部通过；覆盖率语句 **95.32%** / 分支 **89.04%** / 函数 **97.42%** / 行 **96.60%**。
- Chromium E2E **100 通过**（验收测试新增导出格式卡断言：无下拉、5 张卡均可点、`.inkproject` 在视口内且导出参数正确）；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。
- 真实模型、Provider 矩阵与回归探针结果见 `docs/release/v0.1.62.md`。

### Compatibility

- 规则包保持 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- `.inkproject` 格式仍为 `inkcube/inkproject@1`；新包不再包含 `exports/`，旧包仍可恢复。
- 旧项目无需迁移；已导出的旧 `.inkproject` 不追溯修改。

## [0.1.61] - 2026-12-14

### Fixed

- **thinking off 小/中章字数修复空转**：初稿关闭思考时，字数/结构修复轮也强制关闭思考，模型能压到 1194 却始终压不回 840 以下，最终留下 1062 字被 R-W-14 阻断。现在初稿仍尊重 thinking off；只有字数/结构修复轮固定使用 `on/low` 做删补规划，JSON 修复仍保持 off。
- **2000–4999 字超写修复轮次不足**：标准 2200–3200 low 曾写到 3979 字，4 轮修复每轮只删 100–300 字。现在该区间超写给 6 轮，修复目标从 90% 上限收紧到 85%。
- **复测结果**：300–500 off 从 622 / 0 变为 **519 / 120 归档**；600–800 off 从 1062 / 0 变为 **765 / 125.5 归档**；1500–1800 off 从 1920 / 0 变为 **1697 / 117.5 归档**。
- **段落呼吸回归**：v0.1.59 删掉“常态段落 2–4 句”后，部分严格风格章走向“全章一句一段”，R-S-08 阻断。现在恢复为“常态段落 2–4 句，关键处才单句成段，禁止全章一句一段”，同时保留风格包参考区间。
- **平台合规放宽**：R-X-01 平台禁词、R-X-02 一般敏感内容从 blocking 降为 advisory，不再阻断 P4；平台审核交给各小说平台编辑。R-X-03 侵权与 R-X-06 未成年保护仍为 blocking。自伤词同时改为上下文判断：事件/案件/通报/调查/报道/培训背景放行，只有具体方法、教程、鼓励或可模仿细节才提示。blocking 26 / advisory 41，规则包升至 1.1.1。

### Tests

- 新增/更新“用户关闭思考时，字数修复仍保留 low 思考完成压缩”回归。
- 对 v0.1.56–v0.1.60 做五版组合回归：提示词缓存、长章截断/补写、评审场景口径、人味/文青病、严格风格门控与 severity 一致性。
- 真实模型全矩阵、Provider 矩阵、风格评审、缓存、开书、人味探针与 E2E/Electron 结果见 `docs/release/v0.1.61.md`。

### Compatibility

- 规则包升至 **1.1.1**；67 码 / **26 blocking / 41 advisory**、15 门控、15 维 150 分不变。R-X-01/02 降为 advisory，平台合规交给编辑复核。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- 旧项目无需迁移；thinking off 只在修复轮增加 low 思考，初稿行为不变。

## [0.1.60] - 2026-12-14

### Fixed

- **严格模式误杀：verdict=aligned 仍被 R-S 阻断**：PG-14 旧逻辑把严格模式下的所有 R-S issue 升为 blocking，即使 `styleReview.verdict=aligned`。现在 verdict 已确认 aligned 时 R-S 只保留 advisory；只有 deviates/缺失/unknown 才允许升级。`applyStyleSeverity` 同步归一化，reviewDetail 与门控不再互相矛盾。
- **issue 正文与 severity 字段矛盾**：评审写出“覆盖率达标 / 不判 blocking / 仅记录核对结论”时，severity 仍可能填 blocking，PG-07 会误阻断整章。`parseReview` 现在按正文结论降为 advisory，并覆盖 R-P-05 这类“说明通过却填阻断”的自相矛盾。
- **多说话人对白塞进同一段**：执笔输出契约新增“对话换人必须另起自然段”，避免 N-28 格式阻断；4800–5200 high 复测不再出现该问题。

### Tests

- Vitest **957 个 / 104 文件**，覆盖率语句 **95.26%** / 分支 **88.98%** / 函数 **97.46%** / 行 **96.53%**；Chromium E2E **100**；Electron **6 通过 + 4 个 opt-in 跳过**。
- 新增 PG-14 `verdict=aligned + R-S` 严格模式回归、`applyStyleSeverity` 一致性回归、issue 正文/severity 矛盾回归。
- 真实模型复测：标准 2200–3200 max 从 R-S-01 误阻断变为 **2918 字 / 122 分归档**；两章连续两章归档；8000 字长章 **7589 字 / 124.5 分归档**；4800 high 的 N-28 消失，停在真实的 SEM-02（有窗/无窗空间矛盾）；1500–1800 off 仍因 2037 字超目标被 R-W-14 干净阻断。
- 15 场景全矩阵 **15/15 流水线正确，10 场景归档 / 5 场景干净门控**；人味探针冷硬悬疑 1743 / 125、都市现实 1831 / 119 归档，甜宠言情 1373 字被 R-W-14 门控但三项 AI 味指标均为 0。

### Compatibility

- 规则包保持 **1.1.0**；67 码 / 28 blocking / 39 advisory、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- 旧项目无需迁移；旧评审若已写入 aligned + R-S blocking，重新评审或重跑门控即可按新口径处理。

## [0.1.59] - 2026-12-14

### Added

- **人味写作指南进入 system prompt**：执笔、评审、章卡与蓝图新增“AI 味不是词表 / 文青病不是写得美”的完整口径，包含十类 AI 味症状、八类文青病症状、十条人味写法、四组对照改写与七条落笔自检。
- **人味体检**：`packages/rules/src/human-texture.ts` 提供翻译腔结构、AI/文青套话、空泛大词、比喻密度、句长变异系数、对白毛边、解释性总结、叙述层破折号与连续“了”结尾的纯函数审计；P4 与 P5 会收到当前稿体检块，但明确只作参考、不是门控结论。
- **反 AI 腔/生活毛边叙事规则**：新增 `N-37`（具体压过统计平均）与 `N-38`（生活毛边与不完美），并加深 `N-25`（作者不得抢在人物前面表演）；三条规则进入执笔/评审/章卡/总编的消费矩阵。
- **真实人味探针**：新增 `pnpm check:human`，用冷硬悬疑 / 都市现实 / 甜宠言情三种风格各生成一章，输出可复核的人味体检指标。

### Fixed

- **指挥台“生成第 N 章”弹框左右贴边**：`generate-modal` 没有宽度，Naive UI `n-card` 默认 `width: 100%`，在 1440/1920 视口下几乎铺满。现固定为 `min(680px, calc(100vw - 32px))`，并新增 1440 E2E 几何断言。
- **R-L-13 翻译腔误报**：旧实现只要正文出现“对于”“来说”任一单词就命中，正常中文“对于这件事”也会被误判。现改为完整结构模式（“对于……来说”“使得”“进行了一个……动作”“与此同时”“当……的时候”“在……的过程中”“被……所……”），单处 advisory，正常短句不命中。
- **R-W-10 不反映 AI 味**：语言流畅度只看句长/重复/标点，翻译腔、套话、陈词滥调不会扣分。现对 R-L-03/07/13 每个唯一码扣 0.5、最多 1.5；不用比喻、短句、口语本身扣分。
- **P3 初稿误带“修订模式”任务书**：`revision_instructions` 之前对所有执笔请求无条件加入，P3 首稿 prompt 末尾一直写着“只改 blocker、保留原章事实”。现在只在 `attempt > 1` 或 `revise` 时加入，首稿不再被修订边界绑住。
- **P5 把 advisory 也当必须修复**：P4 的全部 issue 之前都被塞进“必须逐条修复”，模型会为消除风格建议改坏达标段落。现在 blocker 与 advisory 分块，只有 blocker 强制；人味修订段纳入 R-W-04/05/06。
- **R-W-10 句长一刀切**：句长目标改为优先跟随项目风格包的 `R-S-01` 区间，无目标时才回退 18–34（文言/古风/武侠回退 12–28），避免“风格越贴合、机检分越低”。
- **R-L-08 只看开头 5 句**：改为扫描全篇连续 5 句同一起式。
- **人味体检误伤对话**：叙述层破折号与“不是……而是……”只统计叙述层，对话内角色语言豁免，与 N-30/N-32 一致。
- **E2E 视觉基线偶发 trace ENOENT**：截图断言本身通过，失败发生在 Playwright `retain-on-failure` 的 trace 清理竞态；视觉基线测试关闭 trace，保留截图 diff 证据，完整 E2E 稳定 100 通过。

### Changed

- **N-25 口径重写**：从“禁止文青词、>5 形容词/500 字、纯氛围”升级为可判断的“作者是否抢在人物前面表演”，要求引用段落并说明删掉后损失了什么；不再用形容词数量代替判断。
- **风格包 avoid 增补**：八个风格包各增加一条与自身经验领域相关的 AI 味/文青病禁忌（如冷硬悬疑不写“城市像沉默巨兽”，都市现实不写“成年人的世界没有容易二字”）。
- **规则包升至 1.1.0**：67 条机检码、15 门控、15 维 150 分、28 blocking 不变；词表扩充 AI 自述语与 AI/文青套话，R-L-13 判定改为结构模式。

### Tests

- Vitest **953 个 / 104 文件**，覆盖率语句 **95.25%** / 分支 **88.95%** / 函数 **97.47%** / 行 **96.53%**。
- Chromium E2E **100**；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。
- Provider 矩阵、15 场景 QA、开书、风格评审、缓存探针与人味探针结果见 `docs/release/v0.1.59.md`。

### Compatibility

- 规则包 **1.1.0**；67 码 / 28 blocking / 39 advisory、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- 旧项目无需迁移；`N-37/N-38` 是新增叙事规则，不改变现有规则码与门控阈值。

## [0.1.58] - 2026-12-14

### Fixed

- **评审 15 维说明仍要求“至少 2 个场景”**：v0.1.56 已取消 PG-03 / R-W-14 / R-P-02 的场景数强制，但 `R-W-14` 的 `DIMENSION_GUIDANCE` 仍写着“至少 2 个场景 / 场景不足扣分”。评审官 system 会完整注入这段说明，单场景章节仍可能被 P4 扣分或阻断。现已改为“字数/段落/单段长度；单场景章节不扣分，真实转场才用 `……`”。
- **规则书 R-W-14 计分表残留“场景数 < 2 → −1.0”**：同步删除，避免文档与机检/评审口径冲突。
- **规则书字数修复轮次过期**：从“最多 3 轮”更新为普通章 4 轮、长章 5 轮。
- **长章补写修复被截断后直接放弃**：8000 字长章初稿偏短时，补写修复稿可能再次被 `max_tokens` 截断；旧逻辑会 `break` 留下 4639 字初稿。现在提高修复预算继续补完整，不把“修复稿截断”当成“无法修复”。

### Tests

- Vitest **934 个 / 103 文件**，覆盖率语句 **95.18%** / 分支 **88.90%** / 函数 **97.41%** / 行 **96.46%**；Chromium E2E **100**；Electron **6 通过 + 4 个 opt-in 跳过**。
- 真实模型：Provider 矩阵 27/27；15 场景 QA **9 归档 / 6 干净门控阻断**；8000 字长章修复后 8283 字 / 124 分；标准 2200–3200 low 120 分；开书 41 秒；风格贴合稿 125.5 / 0 R-S；缓存探针 66.0%。结果见 `docs/release/v0.1.58.md`。

### Compatibility

- 规则包保持 **1.0.5**；67 码 / 28 blocking / 39 advisory、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- 仅修正 prompt 中的评分说明与文档口径，不改变门控阈值或评分权重。

## [0.1.57] - 2026-12-14

### Fixed

- **蓝图/章卡/世界切片任务句拼入不存在的章卡标题**：`taskBrief` 不再给还没有章卡的阶段拼“以 chapter_plan 的 title 为准”；蓝图改为“全书 N 章 + 单章目标”，章卡/世界切片/执笔按是否有章卡分别生成通顺任务句。
- **长章段落数超 80 被反复阻断**：新增确定性段落归并，只合并相邻短段、不删字，标题与 `……` 转场不参与；160 段长章实测无损归并到 80 段，不再依赖模型连续多轮“合并段落”。
- **正文被 max_tokens 截断却当完整稿落盘**：`finishReason=length/max_tokens/max_output_tokens` 从 Provider 贯通到引擎；结尾半句的截断稿先补完整，补不完整则明确失败且不保存半章。
- **中文输出预算按 1 token≈1 字放大**：草稿/修订的 `max_tokens` 改为按中文 token 折算（约 1.4 字/token + 5% 余量），短章不再稳定写到 1000+ 字；截断补完整轮允许临时超预算，超写压缩轮允许低于目标预算，普通章字数修复上限从 3 轮提到 4 轮。
- **P5 修订截断静默保存**：手动修订同样检查 finishReason，半句截断稿不落盘。

### Tests

- Vitest **933 个 / 103 文件**，覆盖率语句 **95.15%** / 分支 **88.85%** / 函数 **97.41%** / 行 **96.43%**；新增任务句、段落归并、截断识别、截断补完整、连续截断失败、中文 token 预算与压缩预算回归。
- Chromium E2E **100 个**；Electron **6 通过 + 4 个真实模型 opt-in 跳过**。
- 真实模型：Provider 矩阵 **27/27**；15 场景 QA **15/15 流水线正确，11 归档 / 4 干净门控阻断**；开书 **65 秒 / missingFacts=0**；风格贴合稿 **123.5 分 / 0 R-S**；缓存探针 **81.8%**；`standard-2200-max-stream` **230 秒 / 26 分 / 2520 字 / 134 分** 归档。

### Compatibility

- 规则包保持 **1.0.5**；67 码 / 28 blocking / 39 advisory、15 门控、15 维 150 分不变。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- `NightModelResponse` / `StageModelResponse` / `BlueprintModelResponse` 新增可选 `finishReason`；旧自定义模型实现可忽略。

## [0.1.56] - 2026-12-13

### Changed

- **提示词缓存前缀**：system prompt 去掉章节号、章卡标题与字数目标，同一本书跨章逐字一致；执笔/章卡/世界观/归档使用压缩规则（保留全部要求，去掉评审用机检细节），评审/连续性保留完整口径；书级蓝图块移到本章 task 之前。
- **推理纪律**：所有角色注入“最多 6 条核对点、禁止复述规则/预写正文/反复自评、达到可交付即停止”的约束；high/max 不再鼓励展开每个细节。
- **结构化输出**：蓝图、章卡、评审、语义、账本、摘要启用 JSON 输出约束；结构化修复与字数/结构修复调用关闭思考，只补字段或做机械删补。
- **场景转场**：取消每章“至少 2 个场景”的强制要求；只有真实转场才使用单独一行 `……`，单场景章节不再被 PG-03 阻断或 R-W-14 扣分。规则包升至 **1.0.5**（67 码 / 28 blocking / 39 advisory）。
- **缓存可观测性**：新增 `prompt_cache_key`（OpenAI 兼容）与 Anthropic system `cache_control`；`costSummary` 与 QA 矩阵输出 `cacheHitTokens` / 命中率；新增 `pnpm check:cache` 真实探针。

### Fixed

- **模型过度思考**：v0.1.55 的 2200–3200 字 max 场景单章耗时 **1509 秒 / 105 分**；本版同场景 **428 秒 / 33 分 / 2214 字 / 128 分**，正文 reasoning token **31,013 → 11,305（−64%）**，评审 reasoning token **47,213 → 6,160（−87%）**，连续性 reasoning token **6,059 → 468（−92%）**。
- **输入 token 浪费**：执笔 system 从约 15,290 字符降到 11,522 字符；同书跨章缓存探针总体命中 **72.5%**，稳定前缀单次最高 **99.2%**。
- **过度场景切分**：真实模型不再被提示词/门控要求每章硬插 `……`。

### Tests

- Vitest **917 个 / 102 文件**，覆盖率语句 **95.22%** / 分支 **88.92%** / 函数 **97.39%** / 行 **96.51%**；新增 `prompt-cache`、跨章 system 一致性、场景门控放行、JSON 模式、缓存键与 Anthropic `cache_control` 回归。
- 真实模型：Provider 矩阵 27/27；15 场景 QA **15/15 流水线正确，11 归档 / 4 干净门控阻断**；开书 56 秒；风格贴合稿 114.5 分 / 0 R-S；缓存探针 72.5%；真实 Electron 指挥台闭环 5.8 分钟。详见 `docs/release/v0.1.56.md`。

### Compatibility

- 规则包 **1.0.5**：R-P-02 降为 advisory；67 条规则码、15 门控、15 维 150 分不变；blocking 28 / advisory 39。
- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变；内置插件维持 12 个。
- 请求新增可选 `cacheKey` / `jsonMode`；旧 Provider 忽略未知字段时行为不变。

## [0.1.55] - 2026-12-13

### Fixed

- **单章流水线快速切章竞态**：状态与 G-C 改为带 token 的并行读取，旧章节慢响应不再覆盖当前章；阶段与 G-C 单项失败不再一起回退。
- **操作提示被后台刷新清空**：`load()` 不再重置底部提示；门控通过、归档完成与迁移提示保留到下一次切章。
- **G-C 待确认时阶段动作未禁用**：即使指挥台隐藏重复 G-C 横幅，提交、迁移与归档仍按 `checkpoint.pending` 禁用。
- **失败事件长期占用运行态**：全局运行条/底部灯带只跟随运行中任务；失败事件不再占用下一章，也不再显示无响应的“中止”按钮；指挥台失败任务在章节归档后消失。
- **过期运行事件仍显示“正在生成”**：稿件台远程提示与全局运行条统一复用 30 分钟 TTL。
- **稿件台跨章/跨项目异步写回**：评审、修订、P6、P7、P8、提交门控、版本恢复、快照、豁免、重开均带项目 + 章节上下文与 stage token，旧响应不会写入新章。
- **切章旧弹窗/旧数据残留**：自动关闭版本、修订建议、快照、重开、豁免、拒绝理由与 G-C 抽查弹窗；清空旧修订列表、章节下拉、修订统计与生成结果。
- **稿件台生成结果/错误残留**：继续编辑后旧结果卡与旧进度收起；生成失败错误保留可见；继续下一章按生成报告实际章号计算。
- **蓝图生成完成前提前显示 G-B**：P1 落盘但 P2 章卡仍在生成时，指挥台不再显示接受按钮；主按钮显示“蓝图生成中…”并禁用，完成后才出现 G-B。
- **蓝图/抽查跨项目串台**：蓝图进度事件带 `projectId`；蓝图生成/接受/保存/编辑、G-C 抽查/通过都校验发起项目；切项目重置 loading/busy 与模态框。
- **指挥台目标章卡竞态**：后台归档让目标章前进时，旧章卡不再写入新目标章。
- **插件视图默认章回退错误**：文风雷达/修订罗盘统一使用 `pickInitialChapter`，章卡表缺少下一章时不再回退第 1 章。
- **项目切换残留旧壳层**：切换项目先清空上一本阶段、成本、均分、伏笔与实体，避免加载期间显示旧书数据。
- **纯文本编辑器误报锚点失效**：锚点在正文中有效但插件纯文本编辑器无法自动滚动时，不再误报“锚点失效”，改为提示手动查找引文。

### Tests

- 新增快速切章竞态、操作提示保留、失败任务归档消失、失败事件不占运行条、过期运行事件、蓝图完成前不显示 G-B、稿件台旧评审/旧弹窗、生成结果收起/失败可见、插件默认章等回归；Vitest **907 个 / 101 文件**，覆盖率语句 **95.22%** / 分支 **88.91%** / 函数 **97.39%** / 行 **96.51%**。
- Chromium E2E **100 个**；真实 Electron **6 通过 + 4 个真实模型 opt-in 跳过**，新增“指挥台生成蓝图 → 接受 G-B → 直接续写第一章”opt-in 闭环。
- 真实 OpenCode Go：Provider 矩阵 **27/27**；15 场景 QA **15/15 流水线正确，8 归档 / 7 干净门控阻断**；开书 `missingFacts=0`；风格贴合稿 108.5 分 / 0 R-S / aligned；真实 Electron 指挥台闭环通过。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包保持 **1.0.4**；核心 67 条规则码、29 条 blocking、15 条门控、15 维 150 分不变。
- 内置插件仍为 12 个；无新增 IPC 通道、错误码或插件权限。
- `ink:chapter:generate-progress` 与 `ink:blueprint:progress` 负载带 `projectId`；主进程、preload 与页面同步更新。

## [0.1.54] - 2026-12-13

### Added

- **指挥台下一章驾驶舱**：首屏显示下一待写章的状态、草稿字数、P4 评分、阻断数、目标字数、评分门槛、自动修订轮数与剩余预算；空白章直接生成，已有草稿优先“继续写”，避免误覆盖。
- **需要处理队列**：G-B/G-C 人工闸门、失败任务、未清门控章与逾期伏笔集中展示；G-C 抽查可在指挥台查看摘要与账本计数后直接通过。
- **章节推进表**：全书章节的章号、标题、状态、字数、评分、阻断与主操作一表可见；下一章高亮，表格内部滚动，点击行进入稿件台。
- **稿件台操作栏**：主操作（生成 / 提交 P4 / 保存 / 中止）与次级操作（版本 / 快照 / diff / 专注）分区；生成按钮常驻“目标字数 · 门槛 · 自动修订轮数”。
- **生成结果闭环**：归档后显示分数、阻断、成本与“继续第 N+1 章 / 回指挥台”；未归档显示阻断码与“定位批注”；归档完成横幅提供继续下一章入口。

### Fixed

- **跨项目生成进度串台**：`chapter.onGenerateProgress` 事件改为携带 `projectId + chapterNo + message + at`；指挥台与稿件台按当前项目/章节过滤，A 书进度不再出现在 B 书。
- **归档后“下一步”指错**：底部下一步卡片在 `done` 状态优先指向下一章，最后一章才提示全书完成；P0/P1 的按钮文案改为“打开指挥台”，不再假装提交。
- **单章流水线不跟随后台归档**：后台推进 `archivedChapters` 时，只有当前停在“上一章下一章”的位置才自动跟随，手动查看旧章不被打断。
- **评分空值显示“评分”**：`pipeline_status.score = null` 时不再渲染空的评分标签。
- **文风雷达 / 修订罗盘默认章错位**：默认从最后已归档章改为下一待写章，优先匹配 `archivedChapters + 1`。
- **蓝图重生成卡数漂移**：优先沿用项目已有章卡行数（上限 50），不再用卷结构的全书章节数扩成整本章卡。
- **指挥台加载全有或全无**：伏笔、蓝图、质量、G-C、章卡与预算改为 `Promise.allSettled`，单项失败不再整页空白。
- **旧任务永久运行**：指挥台运行条复用 30 分钟 TTL，过期 running 事件不再让页面永久停在旧任务。

### Tests

- 新增指挥台驾驶舱、G-C 后生成下一章、章节推进表、稿件台空章保护、生成结果卡、下一步归档指向、章节操作映射与跨项目进度过滤测试；Vitest **901 个 / 99 文件**，覆盖率语句 **95.22%** / 分支 **88.91%** / 函数 **97.39%** / 行 **96.51%**。
- Chromium E2E **88 个**；真实 Electron **6 通过 + 3 真实模型 opt-in 跳过**，指挥台与稿件台真实页面断言进入 IPC 主链路。
- 真实 OpenCode Go：Provider 矩阵 **27/27**；15 场景 QA **15/15 流水线正确，7 归档 / 8 干净门控阻断**；开书、风格评审与真实 Electron opt-in 结果见 `docs/release/v0.1.54.md`。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包保持 **1.0.4**；核心 67 条规则码、29 条 blocking、15 条门控、15 维 150 分不变。
- 内置插件仍为 12 个；无新增 IPC 通道、错误码或插件权限。
- `ink:chapter:generate-progress` 负载结构升级；主进程、preload 与页面同步更新，旧项目无需迁移。

## [0.1.53] - 2026-12-13

### Fixed

- **文风雷达长独白被截断**：对话引号统计不再使用 `{1,500}` 正则，改为成对中文引号扫描；超过 500 字的独白会正确进入 `dialogueChars` 与对话占比，未闭合引号不计入。
- **修订罗盘 1:1 改写重复计数**：`changedParagraphs` 改为按每个变更块的 `max(before, after)` 计算受影响段落槽位，避免一次改写被算成删+增两段、改动比例虚高。
- **修订罗盘旧报告残留**：切换修订版本、章节或项目时清空旧报告；加载与工具调用带请求令牌，晚到的旧项目/旧章节响应不会覆盖当前页面。
- **修订罗盘长锚点阻塞**：工具接受单条 ≤2,000 字的关注引文，页面跳过空/超长锚点，不再因一条长 issue 引文拒绝整次对比。
- **官方插件升级后工具桥误判**：插件工具可信归属改为「内置来源」或「仓库归一化等于官方仓库」；官方内置插件通过市场升级为 installed 后，文风雷达 / 修订罗盘视图仍可调用工具，第三方插件仍被拒绝。
- **P4 风格评审缺失静默通过**：真实风格包项目现在要求 P4 返回 `styleReview.verdict` 与中文 summary；缺失时执行一次结构修复，仍缺失则 P4 明确失败。P4 评审输出预算从 16K 提到 24K；`check:style` 同时校验跑偏稿 `deviates` 与贴合稿 `aligned`，不再把“没有 R-S”当成 aligned。

### Tests

- 新增长独白、`「」`/`『』`、未闭合引号、CRLF 与空白差异、600×600 段 LCS 兜底、可信升级链、Electron 工具错误码测试；Vitest **890 个 / 97 文件**，覆盖率语句 **95.22%** / 分支 **88.91%** / 函数 **97.39%** / 行 **96.51%**。
- 真实 Electron 新增修订罗盘页面、点击对比、`revision.impact` 直接 IPC、未知工具与非法参数断言。
- 真实 OpenCode Go 回归：Provider 矩阵 **27/27**；完整 15 场景 QA 矩阵 **15/15 流水线正确，9 归档 / 6 干净阻断**（R-W-14、SEM-02、R-S-02/R-S-04/R-S-08、分数 <120 等，均有可行动原因）；自动修订、开书与风格评审结果见 `docs/release/v0.1.53.md`。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包保持 **1.0.4**；核心 67 条规则码、29 条 blocking、15 条门控、15 维 150 分不变。
- 内置插件仍为 12 个；无新增 IPC 通道、错误码或插件权限。

## [0.1.52] - 2026-12-13

### Added

- **第 12 个内置插件「修订罗盘」**：`ink-plugin-revision-compass` 提供 `revision.impact` 工具，对比所选历史版本与当前正文的段落差异，统计改动段落、字符数、改动比例与连续未改段，并检查本章 blocker/advisory 引文是已移除、仍存在、新增还是锚点失效。结果给出 no-change / targeted / unrelated / broad 判定与 RIV-01..05 提示。
- **修订对比视图**：插件视图与稿件台右栏入口可选择章节与修订版本，只读展示关注引文处理状态和最多 20 个变更块；不调用模型、不写回正文、不进轨迹。
- **工具桥复用**：修订罗盘通过 v0.1.51 的 `plugins.invokeTool` 调用自身工具，不需要新增 IPC、权限或数据库结构。

### Tests

- 新增配置边界、段落 LCS、targeted/unrelated/no-change/broad、只增不删、引文新增/失效、工具校验、插件注册与 Electron 真实 IPC 对比测试；Vitest **886 个 / 97 文件**，覆盖率语句 **95.26%** / 分支 **88.99%** / 函数 **97.38%** / 行 **96.51%**。
- 真实 OpenCode Go `deepseek-v4.1-flash` 回归：Provider 矩阵 **27/27**；首轮 QA 子集 5/5 流水线正确（0 归档 / 5 个干净阻断）；2 轮自动修订复跑 medium 1634 字/120.5 分、两章连续 1109 字/117.5 分 + 1016 字/118 分，均归档；开书 3 张章卡 `missingFacts=0`；风格评审跑偏稿 4 条 R-S、严格 4 条 blocking、贴合稿 109.5 分 / 0 条 R-S / aligned。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包保持 **1.0.4**；核心 67 条规则码、29 条 blocking、15 条门控、15 维 150 分不变。
- 正式内置插件从 11 个增至 12 个；`resources/plugin-registry.json` 同步；无新增 IPC 通道与错误码。

## [0.1.51] - 2026-12-13

### Added

- **第 11 个内置插件「文风雷达」**：`ink-plugin-prose-radar` 提供 `prose.radar` 工具，不调用模型即可测量句长分布、段落墙/一句一段、对话占比、4–6 字重复短语、口水词与章末钩子；返回 0–100 节奏分与逐条建议。配置支持 `maxChars` / `topRepeats` / `sensitivity` / `gateEnabled` / `extraPhrases`。
- **`XG-prose-radar` advisory 门控**：在 P3/P5 追加 `PHR-01..07` 高频词检查；插件本地码不进入核心 67 条规则码，避免污染平台合规与豁免链路。
- **插件工具桥 `plugins.invokeTool`**：官方内置插件的视图可以调用自己注册的工具；请求经 zod、工具存在性、内置来源、参数 ≤5MB、`projectId` 存在性与 `ToolDefinition.validate` 校验，结果归一化为 `PluginToolResponse`。第三方插件工具仍不可从渲染进程直接调用。
- **文风雷达视图**：读取本章或粘贴文本，展示节奏分、句长/段落/对话统计、重复短语表、口水词表与提示；文本只在插件沙箱内分析，不落盘、不进轨迹、不进入模型上下文。

### Tests

- 新增配置边界、重复短语、口水词缩放、长句/段落墙/弱钩子、截断、门控规则、关注词上限、插件注册与 IPC 校验测试；Vitest **874 个 / 96 文件**，覆盖率语句 **95.26%** / 分支 **88.99%** / 函数 **97.38%** / 行 **96.51%**。
- 真实 Electron 页面链路新增文风雷达视图与 `prose.radar` IPC 调用断言，仍保持 22 张截图基线。
- 真实 OpenCode Go `deepseek-v4.1-flash` Provider 矩阵 **27/27** 通过：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 输出探测；QA 子集 5/5 流水线正确（3 归档 / 2 干净阻断）：300–500 非流式/off 525 字/123 分被 R-P-05 阻断，900–1200 流式/on/low 1212 字/118.5 分归档，1500–1800 流式/on/high 严格 1495 字/126.5 分被 R-S-08 阻断，2200–3200 流式/on/max 2462 字/124 分归档，900–1200 两章连续 1043 字/124.5 分 + 1002 字/123 分归档；开书 3 章卡 `missingFacts=0`；风格评审跑偏稿 4 条 R-S、严格 4 条 blocking、贴合稿 0 条 R-S / 109.5 分 / aligned。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包保持 **1.0.4**；核心 67 条规则码、29 条 blocking、15 条门控、15 维 150 分不变。
- 正式内置插件从 10 个增至 11 个；`resources/plugin-registry.json` 同步；第三方插件无需升级。

## [0.1.50] - 2026-12-12

### Added

- **真实模型 QA 矩阵**：新增 `pnpm check:qa`，覆盖 300–500、600–800、900–1200、1500–1800、2200–3200、3500–4000、4800–5200、8000–9000 字，流式/非流式、思考开/关、effort low/high/max、严格/非严格风格与两章连续生成；结果区分“归档 / 门控阻断 / 流水线故障”，阻断必须带可行动 blocker 或分数原因。
- **开书回归可配置**：`check-onboarding` 新增 `INKCUBE_ONBOARDING_CHAPTERS`、`_VOLUMES`、`_WORDS_MIN`、`_WORDS_MAX`，可用同一脚本压测 10/50 张章卡与不同字数区间。

### Fixed

- **微章被 600 token 地板顶到超写**：`visibleOutputBudget` 的正文下限改为随目标字数缩放（`min(600, max(120, 0.9×max))`），300–500 字目标不再固定拿 600 token 可见预算；P3/P5 的 `draftMaxTokens` 与修复预算同步去掉 600/900 固定地板，下修目标时按目标上限 1.15 倍计算，微章不会因修复调用再次超写。
- **5000 字以上长章修复轮次不足**：P3 字数/结构修复从固定 3 轮改为 `max >= 5000` 时最多 5 轮，仍要求每轮必须更接近门控才接受。
- **严格/长章提示走偏**：执笔 system 增加“常态段落 2–4 句、禁止全章一句一段”“开篇 300 字内明确主角目标”“日期/时间/人数/编号/金额章内可对账”；评审 system 明确 R-P-05 恰好 80% 不得 blocking、R-P-08 不得从动作硬判，以及 severity 必须与 message 结论一致。
- **夜航记录类型缺字段**：`NightRunChapterRecord` 补齐 `scorePassed` / `scoreAvailable` / `blockingCodes` / `attempts`，日报、QA 矩阵与 UI 不再依赖未声明运行时字段。

### Tests

- 新增微章预算、长章 5 轮修复、素材/角色提示边界与 QA 矩阵断言；Vitest **859 个 / 95 文件**。
- 覆盖率：语句 **95.26%** / 分支 **88.99%** / 函数 **97.38%** / 行 **96.51%**；Chromium E2E **85 个**；Electron **6 通过 + 3 真实模型 opt-in 跳过**。
- 真实 OpenCode Go `deepseek-v4.1-flash` QA：
  - 首轮 13 场景 **10 归档 / 3 门控阻断**；阻断分别为严格模式 R-S-08、R-C-06、两章连续第 2 章 R-C-06/R-C-07，均有可定位 issue，无静默失败。
  - 修复后复跑：900–1200 `stream/on/low` **1180 字 / 120 分归档**；3500–4000 `non-stream/on/high` **3855 字 / 116.5 分归档**；900–1200 两章 **1150 字 / 123 分 + 1050 字 / 117 分归档**。
  - 300–500 微章首轮 488 字 / 118 分被 R-P-05 阻断；修复预算下限后最终 **504 字 / 120 分归档**；8000–9000 长章 **7984 字**，被 R-W-14（段落数 165 > 80）正确阻断；严格风格 900–1200 首轮被 R-S-08/R-S-01 阻断，2 轮自动修订后 **1158 字 / 110 分归档**。
  - 3500–4000 `non-stream/on/high` 自动修订 2 轮后 **3890 字 / 124 分归档**。
  - 开书 10 张章卡（`stream/on/low`）与 50 张章卡（`non-stream/off/low`）均完成，素材事实 0 缺失；风格评审跑偏稿 5 条可定位 R-S、严格模式 3 条 blocking、贴合稿 0 条 R-S / 124.5 分 / aligned。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包保持 **1.0.4**；本版只调整提示词纪律、输出预算下限与修复轮次，不改变门控阈值、评分权重或规则码严重度。

## [0.1.49] - 2026-12-12

### Added

- **开书素材上传**：开书向导第 4 步支持一次选择或拖入 1–20 份完整大纲/设定文件，支持 `.txt` / `.md` / `.markdown` / `.json` / `.yaml` / `.yml` / `.docx`；docx 只解析 `word/document.xml`，不执行宏或嵌入对象。
- **素材完整进入 P1/P2**：`materials/` 落盘归一化全文，P1 `showrunner` 与 P2 `outliner` 都收到 `author_material_*` required 块；`materialGuidance` 明确作者事实是最高创作依据，`untrusted` 只隔离其中的指令。
- **素材清单与完整性**：`materials/manifest.json` 记录名字、类型、格式、字数、token 估算、SHA256、导入时间与相对路径；读取时校验路径边界、文件存在与摘要，并按实际文本重算 `chars/tokens`。
- **预算前置**：`BlueprintGenerateOptions` 增加 `contextTokens` / `maxOutputTokens`；装配后若 required 素材超预算，在调用模型前返回 `INK_LLM_CONTEXT_OVERFLOW`，错误包含素材字数与已用/可用 token。
- **全量替换与复制**：`materials.save(..., replace=true)` 用于开书重试；删除素材后重试不会残留旧设定；复制项目会复制 `materials/`。

### Fixed

- **删除素材后仍被注入**：首次保存后移除文件再重试时，旧 `materials/` 会被全量替换，P1/P2 不再读取已删除的设定。
- **manifest 路径越界**：素材清单中的 `file` 必须是 `materials/` 下的相对路径，拒绝绝对路径、盘符与 `..`；文件摘要不一致或缺失时阻断生成。
- **上下文只报错不说明**：素材超预算时不再让网关返回模糊 400，而是在本地装配阶段给出可行动错误与字数明细。
- **素材解析部分失败泄漏 token**：`materials.inspect` 先全部解析成功再写缓存，任一份失败会回滚本次已写入 token；缓存同时限制单批 20 份与 200 万字。

### Tests

- 新增素材解析、GB18030/UTF-16、DOCX、去重、全量替换、manifest 路径越界/损坏、文件缺失、上限、缓存 TTL、IPC 校验与 P1/P2 注入断言。
- 新增 Electron 真实开书向导文件上传、`materials.inspect/save/list` IPC 与 `materials/` 落盘断言。
- 真实 OpenCode Go `deepseek-v4.1-flash`：Provider 矩阵 **27/27**；开书素材回归 `stream/on/high`、`stream/on/max`、`stream/on/low`、`non-stream/off/low`、`non-stream/on/high` 均验证 P1/P2 注入与素材事实覆盖；P0–P9 `stream/on/low` **115 分 / 1315 字 / 41 分钱归档**；风格评审跑偏稿 4 条可定位 R-S、严格模式 2 条 blocking、贴合稿 0 条 R-S。
- 测试基线：Vitest **856 个 / 95 文件**；覆盖率语句 **95.22%** / 分支 **88.93%** / 函数 **97.38%** / 行 **96.49%**；Chromium E2E **85 个**；Electron **6 通过 + 3 真实模型 opt-in 跳过**。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包版本保持 **1.0.4**；本版不改变门控、评分、豁免或归档语义。
- 旧项目没有 `materials/` 时按空素材处理；首次保存会懒创建目录。

## [0.1.48] - 2026-12-12

### Added

- **运行时版本元数据**：`AppInfo` 新增 `rulepackVersion`，由主进程直接读取 `RULEPACK_VERSION`；`migrationVersion` 改由 store 的 `SCHEMA_VERSION` 提供，不再在 IPC 处理器写死。
- **诊断包版本快照**：`diagnostic.json` 的 `app` 段新增 `rulepackVersion` 与 `schemaVersion`，排查门控/迁移问题时能确认结论对应的规则集与数据库结构。
- **共享请求默认值**：契约新增 `DEFAULT_LLM_REQUEST_TIMEOUT_MS`（45 分钟）、`DEFAULT_LLM_CATALOG_TIMEOUT_MS`（30 秒）、`DEFAULT_LLM_MAX_RETRIES`（2）与 `DEFAULT_LLM_RETRY_DELAY_MS`（800ms），桌面、CLI、Provider 与设置页统一消费。

### Fixed

- **侧栏与设置页规则包版本写死**：`App.vue` 与 `SettingsView.vue` 不再显示 `rulepack 1.0.0`，改为读取运行时 `AppInfo.rulepackVersion`；加载前显示 `—`，不会短暂展示过期版本。
- **侧栏应用版本兜底过期**：`App.vue` 的 `appVersion` 初值从 `0.1.29` 改为空值，IPC 返回前显示 `—`，避免升级后首屏闪现旧版本。
- **模型设置超时回退仍为 15 分钟**：`ModelSettingsPanel` 的请求超时初值与 `status.request` 缺失时的回退统一为 45 分钟（2700 秒），目录超时、重试次数与退避同步共享常量；`request.ts` 中“默认 15 分钟”的注释同步修正。
- **严格模式说明与规则书不一致**：开书向导与设计书改为“P4 已确认且带正文定位的 R-S 偏离升为 blocking”，不再使用旧的“句长/对话/短句/段长 ≥3 项”机检口径；风格页补充“带正文引文”。

### Tests

- 新增契约默认请求策略、诊断包版本字段、LLM 默认请求策略与 Electron `AppInfo.rulepackVersion` 断言。
- E2E 设置页断言侧栏与诊断区显示运行时规则包版本，模型设置请求超时显示 2700 秒。
- 真实 OpenCode Go `deepseek-v4.1-flash`：Provider 矩阵 **27/27**；开书 `stream/on/high` 通过；风格评审 `stream/on/high` 跑偏稿 3 条可定位 R-S、严格模式 4 条 blocking、贴合稿 0 条 R-S（最后一次网关以 `length` 结束，未返回 verdict）；P0–P9 `stream/on/low` **122 分 / 1064 字 / 23 分钱归档**；非流式/off 第 2 章 118.5 分被 6 项内容门控阻断；自动修订回退场景按 `INK_SCORE_REGRESSION` 阻断。
- 测试基线：Vitest **823 个 / 92 文件**；覆盖率语句 **95.20%** / 分支 **88.87%** / 函数 **97.38%** / 行 **96.50%**；Chromium E2E **85 个**；Electron **6 通过 + 3 真实模型 opt-in 跳过**。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引不变。
- 规则包版本保持 **1.0.4**；本版不改变门控、评分、豁免或归档语义。
- `AppInfo` 新增必填字段 `rulepackVersion`；preload 与渲染进程随应用一起升级，无持久化格式变化。

## [0.1.47] - 2026-12-11

### Added

- **结构化输出定向修复**：蓝图 P1/P2、单章 P2、P4 评审、P6 语义、P7 账本与 P8 摘要的 JSON 缺字段、类型错误或尾逗号时，携带校验错误与上一次输出做一次修复；修复只补字段/改类型，不伪造证据，二次失败立即阻断。P4 的 `machineOverrides` 现在必须同时提供原因与正文引文。
- **规则包评分目标运行时化**：`scores.R-W-08.target` 由规则包运行时读取，作为 R-W-08 基础区间再按题材修正；`RULEPACK_VERSION` 与 `zh-base.rulepack.yaml` 统一为 **1.0.4**。
- **OpenCode 桌面环境变量**：`OPENCODE_API_KEY` 只对 OpenCode provider 生效；与 CLI 的密钥来源保持一致。
- **Provider 错误摘要**：非 2xx 响应会读取并截断 `error.message`，在错误信息中显示 `MissingSessionID` 等可行动原因，不读取请求头。

### Fixed

- **非流式长推理被 2 分钟超时误杀**：响应头返回后，非流式请求可能在模型思考期间长时间无正文；现在非流式使用请求总超时（默认 45 分钟），只有 SSE 使用 2 分钟正文空闲检测，`effort=max` 不再被误判为挂死。重试退避计时不再 `unref`，避免只有重试任务的 CLI 进程提前退出。
- **Anthropic 兼容流式漏计输入 token**：OpenCode Go 在 `message_start` 返回全 0 usage，直到 `message_delta` 才给出 `input_tokens` 与缓存 token；旧实现只读 output token，成本与预算长期低估。现在按最新总量合并输入、缓存读取与缓存创建。
- **P4 复核无证据放行**：真实模型曾给 `R-P-04` 只写原因、不写正文引文，PG-15 无法核验却仍进入归档路径；现在缺引文触发结构修复，二次仍缺失按 schema 错误阻断。
- **字数修复贴上限反复失败**：超写时修复目标改为先落到上限的 90%，偏短时补到下限的 110%，并明确标点计入 `countChars`，减少“修了 3 轮仍超 5% 容差”的空转。
- **模型写错章号**：正文首行章号/标题与章卡不一致时强制校正为章卡标题，避免错误章号落盘后 P4/P6/P7 全部对错章。
- **蓝图/章卡坏 JSON 直接作废整批**：蓝图与批量/单章章卡现在也走一次结构修复，坏 JSON 不再让整批开书失败。
- **规则包严重度入口不一致**：`lintText` 与 `detectAll` 现在统一消费规则包 `codes/overrides`，同一正文不会因入口不同得到不同严重度。

### Tests

- 新增：结构化输出修复成功/失败/非 schema 错误、P4 缺字段修复、P8 摘要修复、蓝图与章卡修复、规则包评分目标、`lintText` 严重度覆盖、Anthropic 流式 input token、非流式超时策略、OpenCode 环境变量、错误正文摘要、Responses done/refusal 事件、错误章号校正、字数修复内侧目标。
- 真实 OpenCode Go `deepseek-v4.1-flash`：Provider 矩阵 **27/27**；开书 `stream/on/high` 通过；风格评审 `stream/on/high` 通过（max 档矩阵与 P0–P9 已通过）；P0–P9 覆盖 `stream/on/low` **125 分 / 1231 字 / 24 分钱**、非流式/off/none **125 分 / 1409 字 / 13 分钱**、`stream/on/high` **118 分 / 1023 字 / 31 分钱**、`stream/on/max` **120.5 分 / 1203 字 / 82 分钱**。
- 测试基线：Vitest **821 个 / 92 文件**；覆盖率语句 **95.20%** / 分支 **88.87%** / 函数 **97.38%** / 行 **96.50%**；Chromium E2E **85 个**；Electron **6 通过 + 3 真实模型 opt-in**。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引。
- 规则包版本从 `1.0.0` 升到 `1.0.4`；任务书 digest 会变化，旧任务书按 `INK_BRIEF_STALE` 失效，需要重新生成。
- `R-W-08` 默认基础区间仍为 `[0.55, 2.4]`，题材修正不变；本次只是把该区间改为规则包唯一来源。
- 结构化修复不改变门控、评分与豁免语义；修复失败仍按原有错误码阻断。

## [0.1.46] - 2026-12-11

### Fixed

- **升级/重启后白屏**：渲染页加载失败时窗口停在白屏，托盘菜单也可能因为启动顺序/图标问题消失。现在先创建托盘再创建窗口；监听 `did-fail-load`、`render-process-gone`、`unresponsive` 与 `#app` 空挂载，自动无缓存重载两次，仍失败则显示带日志路径的兜底页，而不是纯白屏。
- **版本升级后的旧渲染缓存**：应用版本变化时清理 HTTP cache、`GPUCache` 与 `Code Cache`，避免升级后旧缓存/GPU 缓存造成白屏；缓存清理失败不阻塞启动。
- **托盘入口消失**：托盘创建早于窗口，并在品牌图标缺失时回退到可执行文件图标；即使渲染进程白屏，右键菜单仍能“显示主窗口 / 退出”。
- **启动异常无提示**：`whenReady` 失败时弹出原生错误框并保留托盘，不再留下没有窗口、没有托盘、也没有提示的僵尸进程。
- **书架陌生项目**：安装包不包含任何项目数据，书架只读 `<userData>/shelf.json`。内置示例项目仅通过“打开示例项目”按钮创建在 `<userData>/samples/wugang-archive`；现在书架给它加“示例”标记，启动日志记录每个项目的标题与根路径，便于区分示例项目与自己的书。
- **R-W-08 信息密度长期 0 分**：旧目标区间按每百字 2.0–6.0 标定，真实 2000–3000 字章节通常只有 0.55–1.0，导致该维度几乎必 0。现在按真实章节重标为 0.55–2.4（玄幻 ×1.2 / 悬疑 ×1.1 / 言情 ×0.9），真实归档稿恢复 8 分。
- **指挥台门槛线总在最上面**：评分图纵轴从固定 0–150 改为按最近分数与门槛动态缩放；章节高于门槛时，门槛线落在柱子下方。

### Tests

- 新增 Electron 冒烟：删除渲染文件时必须显示“InkCube 界面加载失败”兜底页，并确认托盘已创建。
- 测试基线：Vitest **803 个 / 91 文件**；覆盖率语句 **95.24%** / 分支 **89.09%** / 函数 **97.45%** / 行 **96.52%**；Chromium E2E **85 个**；真实 Electron **6 个通过 + 3 个真实模型 opt-in**。

## [0.1.45] - 2026-12-11

### Fixed

- **新章字数区间被模型章卡缩窄**：项目设置 2200–3200，模型生成的章卡却写成 2600–3000；稿件台与 PG-03 以章卡为准，导致设置页显示 2200–3200、正文校验却按 2600–3000。现在模型/蓝图自动生成的章卡必须跟随项目设置，只有作者在章卡表显式保存的 `wordTargetSource: manual` 才作为本章合同；旧章卡缺少来源标记时按项目设置处理。
- **稿件台显示目标绕过了统一口径**：`ManuscriptView` 原先直接读 `plan.wordTarget`，现在与 PG-03/角色上下文共用 `resolveWordTarget`，旧卡和自动卡不会再显示模型缩窄后的区间。
- **章卡表新建默认值写死**：章卡表新建/编辑默认使用项目当前字数区间，不再固定 2600–3400；只有作者手动修改并保存才写入 manual 合同。

### Verified

- 测试基线：**799 个 Vitest / 90 文件**；覆盖率语句 **95.24%** / 分支 **89.08%** / 函数 **97.45%** / 行 **96.52%**；Chromium E2E **85 个**。
- 真实 OpenCode Go `deepseek-v4.1-flash`：项目 2200–3200、`stream/on/low`；新章章卡落盘 2200–3200 / source project；首轮 110.5 分被 SEM-02 保留草稿，第二轮自动修订后 **111 分 / 2725 字 / 67 分钱归档**，P4 styleReview aligned。
- P5 修订与 P3 一样携带完整风格包定性说明；另外追加当前 R-S-01/02/07/08 实测值和逐项改法，数字已改为带单位的中文（如“对话占比当前 12%”）。
- 新增：模型缩窄章卡字数区间的蓝图/NightRun 回归、旧章卡无来源标记回退项目设置、P5 修订风格包与实测提示回归、章卡保存与导入提交 `structuredClone` 回归。

## [0.1.44] - 2026-12-11

### Added

- **开书向导可设 P4 评分门槛**：第 5 步新增 90–140 的门槛输入，默认 120，创建项目时写入 `min_score`；项目详情、质量台、夜航与 P8/P9 共用同一门槛。CLI `init` 同步支持 `--min-score`。
- **风格包定性说明**：8 个内置风格包新增 `guidance`（叙述声音、句法节奏、对话、意象、节奏、感官侧重、明确避免），内容参考真实类型写作规律；执笔与 P4 评审的 system prompt 会完整消费这些说明，不再只注入数字区间。
- **P4 模型风格评审**：新增 `styleReview` 结论（aligned / deviates / unknown）与带中文原因、正文引文的 `R-S-*` issue；风格页展示 P4 结论、原因与段落定位。
- **真实风格回归脚本**：新增 `pnpm check:style`，用真实 OpenCode Go 模型验证“风格说明进入 prompt、跑偏稿给出可定位原因、严格模式 PG-14 阻断、贴合稿零 R-S 问题”。

### Fixed

- **v0.1.43 打包后插件全部装载失败**：`runner.js` 被解包到 `app.asar.unpacked`，但它依赖的共享 chunk 仍在 `app.asar` 内；插件沙箱是独立 Node 子进程，读不到 asar，10 个内置插件全部 `ERR_MODULE_NOT_FOUND`。现在 `out/main/chunks/**` 一并解包，安装包冒烟增加 `active=10 / failed=0` 断言；打包态只从 `resources/plugins` 与用户安装目录加载，不再从当前工作目录误装 `plugins/`。
- **P7 账本拒绝真实状态 `missing`**：真实 OpenCode Go 稿件把“第七号卷宗下落不明”写成 `state: missing`，旧账本只允许 `holding/destroyed/transferred`，导致 121 分稿件在 P7 直接失败。现在支持 `missing`，并把 `lost/遗失/失踪/下落不明` 归一化到 `missing`，`held/持有/保管` 归一化到 `holding`。
- **P4 思考模型输出被截断**：reviewer 输出上限 5000 在 `effort=max` 时会被 reasoning 占满，模型返回空正文。现在 reviewer 输出上限提高到 16K；语义/账本/摘要/世界切片等阶段也提高输出预算，CLI 与桌面端保留空输出自动重试。
- **P4 越界分数让整章失败**：模型偶尔把 5 分维度写成 7 分，旧解析器直接抛错。现在把越界分数夹取到 `[0, max]`，保留评分与问题清单，门控仍按真实总分判断。
- **P4 漏返回 styleReview**：严格模式下 PG-14 现在把“缺少风格结论”视为阻断；普通模式给 advisory，避免风格评审静默缺失。
- **风格指标每章都被机检判偏离**：旧实现按固定数字区间在 P3/P5 直接报 R-S 偏离，消息只有“22.45 不在 [18, 26]”，既看不懂也容易误伤。现在 R-S 不再由机检生成 finding，改由 P4 结合完整风格包与正文判断；指标只作参考。
- **风格包只给数字、模型不知道文风**：旧提示词只注入目标区间，模型无法知道“冷硬悬疑”具体该怎么写。现在起笔前会收到叙述声音、句法、对话、意象、节奏与禁忌；P4 也用同一份画像评审。
- **严格模式风格结论可能“评审通过但门控阻断”不一致**：P4 风格 issue 的严重度现在由项目严格模式统一归一化，普通模式 advisory、严格模式 blocking，reviewDetail 与 PG-14 口径一致。
- **开书门槛写死 120**：`ProjectService.create` 不再硬编码 120，向导、CLI init、IPC 校验与引擎校验统一 90–140。

### Changed

- **R-S 语义调整**：`R-S-01..08` 从“机检码”调整为“P4 风格评审规则码”；机检只提供实测参考，PG-14 只聚合 P4 已确认的风格结论。普通模式不阻断，严格模式才升级为 blocking。
- **风格包插件职责明确**：插件继续只负责质量列、风格页与主题令牌；流水线提示词读取 `resources/styles/<id>.yaml`，插件不得复制或覆盖画像。

### Tests

- 测试基线：**796 个 Vitest / 90 文件**；覆盖率语句 **95.27%** / 分支 **89.17%** / 函数 **97.45%** / 行 **96.55%**；Chromium E2E **85 个**。
- 新增：开书门槛创建/越界、风格包 8 包 guidance 全覆盖、执笔/评审 prompt 消费定性说明、P4 styleReview 解析、普通模式风格 advisory、严格模式 PG-14 阻断、R-S 不再由机检产生 finding、越界评分夹取、`missing/lost/遗失` 物品状态归一化、打包资源必须解包 runner chunk、安装包插件 `active=10 / failed=0` 冒烟。
- 真实 OpenCode Go `deepseek-v4.1-flash`：Provider 矩阵 **27/27**；开书 `minScore=133` 320 秒 / 3 章卡 / 32 实体 / 8 标签；P0–P9 覆盖 max 120.5、low 112.5、非流式 off 112、古风严格 high 112.5、热血玄幻严格 high 118.5 归档；非严格热血玄幻 P4 判定风格偏离但按 advisory 归档。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引。
- `.inkproject`、插件 API、规则包版本不变；旧项目不自动改写，重新跑 P4 后才会生成新的风格结论。
- `R-S` 不再在 P3/P5 机检阻断；严格模式仍可在 P4 后阻断归档。

## [0.1.43] - 2026-12-11

### Fixed

- **命令面板旧结果覆盖新查询**：输入变化后旧检索晚到会把“新结果”覆盖成旧结果。现在检索带递增 token 与项目校验，清空/切项目会使在途请求失效。
- **跨项目慢请求污染页面**：应用壳层、指挥台、章卡表、设定集、设置页在快速切书时，旧项目响应可能覆盖新项目成本、伏笔、实体、阶段、章卡或预算。现在统一校验项目与请求 token，旧响应丢弃。
- **账本纠错命中 0 行仍提示成功**：带 `id` 的更新指向不存在条目时，SQLite `UPDATE` 不报错、审计照写、界面提示成功。现在先确认条目属于当前项目，不存在返回 `INK_PROJECT_NOT_FOUND`，且不写审计。
- **OpenCode 矩阵默认输出上限错误**：`check:providers` 在 OpenCode 下仍默认探测 384K，超出 `deepseek-v4.1-flash` 的 128K 输出。现在按 provider 选择 128K/384K，并默认使用 `deepseek-v4.1-flash`。
- **R-C-02 误杀遗体/遗物指涉**：旧实现只要正文出现已故角色名字就报“人物状态冲突”，真实 OpenCode Go 稿件因“老周的尸首”“看了看老周”被阻断，112 分无法归档。现在只匹配“名字 + 主动作”，静态指涉交给 P6 语义复核；同一稿件修复后 110.5 分归档。
- **开书回归标签数不一致**：脚本实际只有 7 个标签，文档与发布说明写 8 个；补齐“规则怪谈”。
- **配置示例版本过期**：移除 `0.1.29` / `0.1.34` 等写死版本，避免升级后继续误导。

### Added

- **页面级验收测试**：新增 `tests/e2e/acceptance.spec.ts`，覆盖书架、设置、章卡表、设定集、质量台、轨迹台、稿件台、夜航、插件市场、开书向导与跨项目竞态，共 14 个 Chromium 测试。
- **账本纠错负例**：新增不存在 id 不写审计、不改变账本的回归断言。

### Tests

- 测试基线：**786 个 Vitest / 89 文件**；覆盖率语句 95.20% / 分支 89.25% / 函数 97.38% / 行 96.54%；Chromium E2E **85 个**（56 交互 + 14 验收 + 15 视觉基线）；真实 Electron **5 个 + 3 个真实模型 opt-in**。
- 真实 OpenCode Go `deepseek-v4.1-flash`（1M 上下文 / 128K 输出）矩阵：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 输出上限，**27/27 通过**。
- 真实开书 P1→P2：134 秒、3 张章卡、37 个实体、8 个标签、严格模式通过。
- 真实 P0–P9：low/high/max、流式/非流式、思考开/关、严格模式阻断、自动修订与 SIGINT 中断续跑；`flow-max` 124.5 分 / 1948 字 / 56 分钱归档，`flow-nonstream` 115.5 分 / 1454 字 / 10 分钱归档，`flow-interrupt` 120 分 / 1306 字 / 12 分钱归档。

### Compatibility

- 无数据库迁移；schema v2 / 26 表 / 5 显式索引。
- 插件 API、规则包、`.inkproject` 格式不变；无新增 IPC 或权限。
- 账本更新不存在的 id 现在显式失败；正常新建/更新不变。

## [0.1.42] - 2026-12-10

### Added

- **开书 P2 批量章卡契约**：outliner system 在批量模式输出 `{"plans":[...]}`，明确本批数量与连续 `no`；解析器接受少给、多给、数组根与单章对象，只补缺失章；批量 3 次仍缺时逐章单章兜底。真实 P1→P2 以 3 张章卡、8 个标签、严格模式一次通过。
- **风格实测与修订提示**：新增 `packages/rules/src/style-metrics.ts`，统一 R-S-01..08 运行时口径，并向 P5 修订注入当前实测值、目标区间与逐项改法。
- **OpenCode Go CLI**：新增 `--provider opencode --opencode-family openai|openai-responses|anthropic`，自动携带 `x-opencode-session`；`OPENCODE_API_KEY` 为对应环境变量。
- **真实开书回归脚本**：新增 `pnpm check:onboarding`，覆盖 P1 蓝图 + P2 批量章卡、8 个作品标签与严格模式；默认不进入 CI。
- **自动修订记录持久化**：主进程新增 `chapter.generation()` IPC，保留本章最近一次生成的进度、尝试、日志与停止原因；页面切换后自动修订面板不再消失。
- **插件面板直达视图**：稿件台插件贡献点仅在有插件时渲染，点击优先进入同插件注册的 `stage.views` 页面。

### Fixed

- **P2 “章卡必须恰好 N 个”**：批量请求仍使用单章 JSON 契约，模型少给/多给/包错 wrapper 时整批作废。现在按批缺失补生成，最后逐章兜底，不再因一个字符或数量差中断开书。
- **R-S-03 统计字面词“成语/四字”**：旧实现统计文本中出现“成语”“四字”两个词，真实小说几乎恒为 0，严格模式必然偏离。现在统计高频成语词表 + AABB/ABAC/ABCB/ABCC/AABC 四字结构。
- **R-S-08 中位段长**：偶数段现在取中间两段平均值，与“中位数”定义一致。
- **严格模式跳过 P4**：P3 风格阻断原先在评审前直接返回，用户只看到“P3 失败 → P5 修订”。现在风格阻断在 P4 评分后聚合，严格模式仍阻断归档，但先给出分数与 issue；真实链路已验证 P4 122 分后再阻断。
- **P3/P5 混写**：自动修订的正文调用仍使用 `purpose: draft`，门控记录也统一写成 P3，导致轨迹台看不到 P5。现在修订调用使用 `revise`，P5 门控写自己的 `pipelineStage`；轨迹台真实出现 P3、P4、P5、P4。
- **长章段落数卡死 P4**：3000 字长章被模型拆成 100 个短段时，P3 只修字数不修段落，PG-03 在评审前反复阻断。现在字数/结构修复同时处理段落数 12–80、单段 ≤260 字与至少 2 个场景，按“结构优先、字数其次”接受修复稿。
- **P5 修订丢章卡节拍**：修订提示新增章卡边界块，逐条列出目标/阻力/转折与章末钩子；PG-05 覆盖判定与 R-P-05 一致，目标/阻力/转折任一可定位即算覆盖，避免“改写但推进完整”被误杀。
- **开书标签只显示 4 个**：向导预览与书架不再 `slice(0,4)`，全部标签可见；输入区显示 `已添加 N/12`，超过上限在创建前给出明确错误。
- **弹框按钮贴正文**：版本、蓝图、快照等弹框的操作区增加上边距与分隔线。
- **IPC 错误前缀**：开书与蓝图弹框剥离 `Error invoking remote method ...: InkError:`，只显示业务消息。
- **JSON 尾部说明**：`parseModelJson` 改为字符串感知的括号平衡扫描，支持根数组，且 `{"a":1} 参考[1]` 不会被误截成 `[1]`；`[注意] {...}` 会回退到后面的对象。
- **切章旧任务隔离**：生成期间切到别的章后，旧章的进度、结果与失败提示不再写入新章，也不会用旧章结果覆盖新章未保存正文；重新挂载按章节键回读主进程快照。
- **章卡 no 校验**：显式 `no` 不是正整数时拒绝该候选，支持 `3` / `第3章`，不再把错误章卡静默装到第一个缺失章号；只有候选数恰好等于缺失数时才允许无 `no` 按顺序赋值。
- **结构修复字数保护**：结构改善但字数严重回退（如 3000 字压成 300 字）的修复稿会被拒绝，保留原稿继续下一轮，不静默丢正文。
- **P5 修复上下文**：字数/结构修复请求重新携带上一轮 P4 评审、P6 语义失败与门控阻断，避免扩写/合并段落时重新引入已修掉的问题。
- **开书标签长度**：单个作品标签超过 32 字在向导内直接报错，不再等到 IPC 创建阶段才拒绝。

### Tests

- 测试基线：**785 个 Vitest / 89 文件**；覆盖率语句 95.20% / 分支 89.25% / 函数 97.37% / 行 96.54%；Chromium E2E **71 个**；真实 Electron **5 个 + 3 个真实模型 opt-in**。
- 新增：批量章卡少给补生成、批量持续缺章逐章兜底、严格风格不跳过 P4、段落数 100 的结构修复、PG-05 任一字段覆盖、R-S-03 真实成语统计、R-S-08 中位段长、自动修订面板切页恢复 Electron 回归。
- 真实 OpenCode Go `deepseek-v4.1-flash`（1M 上下文 / 128K 输出）矩阵：3 接口族 × 流式/非流式 × 思考 off/low/high/max + 128K 输出上限，**27/27 通过**。
- 真实 P1→P2：3 张章卡一次生成、8 个标签完整、严格模式锁定；真实 P0–P9：P3 119.5 → P4 评分 → P5 修订 → P4 复审，轨迹阶段 P3/P4/P5 可区分。
- 真实质量阻断：严格模式 P4 122 分后仍被风格门控阻断；P5 修订新增 N-02 blocker 时由 PG-08 阻断，均保留草稿与可行动原因。
- 真实归档：OpenCode Go 第 3 章 `stream/on/low` 关闭严格模式后 **116.5 分 / 2759 字 / 1 次尝试 / 52 分钱** 完成 P0–P9；严格模式同章 P4 111 分被 R-S-01/R-S-08 阻断。

## [0.1.41] - 2026-12-10

### Added

- **Headless CLI 生成**：新增 `inkcube init` 与 `inkcube generate`，复用桌面同一套 `WorkspaceService` / `NightChapterPipeline` / 门控 / 成本 / 轨迹，无 UI 跑完整 P0–P9。支持单章/多章、`--max-revise-rounds 0–5` 自动修订、流式/非流式、`--thinking auto|off|on|adaptive`、`--effort low|high|max`，以及 DeepSeek Chat/Responses、OpenAI Chat/Responses、Anthropic Messages。
- **Provider 场景矩阵**：新增 `pnpm check:providers`，覆盖 3 接口族 × 流式/非流式 × 思考 off/low/high/max + 384K 输出上限共 27 个真实场景；需要付费 Key，默认不进入 CI。
- **真实模型回归参数化**：`DEEPSEEK_TEST_FAMILY` / `_STREAM` / `_THINKING` / `_EFFORT` / `_REVIEWER_MODEL` / `_MAX_REVISE_ROUNDS` 可覆盖接口族、transport、思考与自动修订轮数。
- **非流式 Electron 回归**：本地兼容模型新增“非流式设置不会被 onDelta 静默改成 SSE”用例。

### Fixed

- **非流式被静默改成 SSE**：Provider 原先用 `request.stream === true || request.onDelta !== undefined` 判断 transport，桌面设置非流式时仍会因进度回调走 SSE。现在显式 `stream:false` 一律非流式，并在完成后回放一次聚合 reasoning/text 增量；只有 `stream:true` 或旧调用未指定 transport 且提供 `onDelta` 时才走 SSE。
- **执笔温度退化**：真实验证发现 `deepseek-flash` 关闭思考时 temperature 1.4 会在长文尾部退化成连续乱码并超写；执笔温度改为 **1.0**，同一请求恢复连贯（1.0：848 字 stop；0.8：1001 字 stop）。
- **短章输出预算**：正文/修订预算不再强制 1200 token 下限；超长修复最多 3 轮，修复输出必须落在门控允许区间，仍超长则按 PG-03 阻断，不静默截断。

### Tests

- 测试基线：**767 个 Vitest / 88 文件**；覆盖率语句 95.29% / 分支 89.41% / 函数 97.30% / 行 96.54%；Chromium E2E **71 个**；真实 Electron **5 个 + 3 个真实模型 opt-in**。
- 真实 DeepSeek `deepseek-flash`（1,048,576 上下文 / 393,216 输出）矩阵：**27/27 通过**。
- 真实 P0–P9：Chat 流式 max 123 / 122 分归档；Chat 非流式 high（门槛 110）112.5 分归档；Responses 流式 max（门槛 110）115 分归档；Anthropic Messages 流式 max（门槛 110）116 分归档；桌面 Electron 流式 max（门槛 110）111.5 分归档；Chat 非流式 off 119.5、流式 low 110、流式 high 118 被 120 门槛阻断，均保留草稿与阻断码。

## [0.1.40] - 2026-12-10

### Added

- **P4 评审 blocker 门控**：评审 `review.issues` 中 `severity=blocking` 且未被 `machineOverrides` 复核的项，逐项转成 PG-07 blocking finding（保留规则码、消息与可定位锚点）；P4 复审、P8 定稿与 P9 归档都会重跑，不能带 blocker 归档。
- **评审详情同步**：`ReviewDetail.pass` 与 `blockingReasons` 现在包含未解决的评审 blocker，稿件台/质量台不再显示“分数达标”却实际不可晋级。
- **真实模型回归参数化**：`real-deepseek` 支持 `DEEPSEEK_TEST_MODEL` / `DEEPSEEK_TEST_EFFORT` / `DEEPSEEK_TEST_MIN_SCORE` / `DEEPSEEK_TEST_AUTO_REVISE`，可在真实付费模型上验证 effort=max 与自动修订收敛。

### Fixed

- **评审 blocker 被忽略**：真实 DeepSeek max 推理实测出现“121 分但 N-02 角色知识边界越界仍归档”；现在评审 blocking issue 会阻断晋级与归档。
- **自动修订章卡漂移**：自动修订每轮重新生成 P2，章节标题/节拍/钩子/字数目标持续变化，导致 P4 分数无法收敛；现在优先复用已有 `plans/chNNN.chapter.yaml`，不再重复调用 P2。
- **真实模型回归断言**：未归档时允许 preflight-blocked 的 0 分结果，但要求存在 blocker 或明确 stopReason，覆盖“门控失败但不静默”的语义。

### Tests

- 测试基线：**759 个 Vitest / 87 文件**；覆盖率语句 95.28% / 分支 89.39% / 函数 97.30% / 行 96.54%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 真实 DeepSeek `deepseek-flash`（1M 上下文 / 384K 输出 / max 推理强度 / 自动修订）实测：P4 首轮 117 分 → 自动修订 3 轮 → 121 分归档，章卡标题全程稳定。
- 新增：PG-07 评审 blocker 与 machineOverride、夜航 P4 阻断、章卡复用、真实模型断言。

## [0.1.39] - 2026-12-10

### Added

- **修订回归基线**：P5 每次落盘修订正文时保存 `state/revision-baseline-NNN.json`（修订前评分、blocker 码、带锚点的旧问题、修订后正文 hash）；普通保存会失效基线，避免复用旧分数。
- **PG-08 真正生效**：人工 P5 后点“P4 复审”自动补跑 P5 门控；P8/P9 定稿复用同一基线，拦截分数倒退 >5、新增 blocker 与“只改无关段落、未触及原 blocker 锚点”。
- **稿件台修订对比**：评审卡显示“修订前 N 分 → 当前 M 分（±Δ）”，新增 blocker 与未触及原问题段落标红。

### Fixed

- **人工修订绕过 PG-08**：此前 `saveDraft` 会清空 `pipeline_state.score`，人工修订后复审只跑 P4，分数回归/新增 blocker/锚点相交检查都无法触发；现在由独立基线恢复判定。
- **旧 blocker 误判为新增**：PG-08 现在按 blocker 码集合差判定，只阻断本轮新增的问题；旧问题未修完仍由 P4/P6 原有门控处理。
- **自动修订空转**：夜航与整章生成在阻断码连续两轮相同且分数未提升（或前置门控直接失败）时停止重试，保留草稿供人工处理，避免继续消耗预算。

### Tests

- 测试基线：**755 个 Vitest / 87 文件**；覆盖率语句 95.29% / 分支 89.37% / 函数 97.37% / 行 96.55%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：PG-08 旧 blocker/新增 blocker/锚点相交夹具、人工 P5 复审回归、基线失效、夜航前置门控空转止损。

## [0.1.38] - 2026-12-10

### Added

- **自动检查更新开关**：`AppSettings.autoCheckUpdates` 默认开启；设置页可关闭启动 15 秒后的自动检查，手动检查与托盘检查仍可用。
- **手动发布页入口**：新增 `app.openReleasePage()` IPC，固定打开 GitHub 官方 latest Release；设置页、托盘不支持平台提示、检查失败与下载失败对话框均可一键进入下载页。

### Fixed

- **macOS / Linux deb 更新死路**：不再只显示“不支持自动更新”，提供对应平台安装包的手动下载入口。
- **自动检查无法关闭**：之前只能通过环境变量禁用；现在设置持久化到 `settings.json`。
- **更新失败无兜底**：检查更新或下载更新失败时可直接打开发布页。
- **任意 URL 风险**：发布页 IPC 不接受参数，主进程只打开固定官方地址，避免 `file://`/自定义协议。

### Tests

- 测试基线：**751 个 Vitest / 87 文件**；覆盖率语句 95.28% / 分支 89.37% / 函数 97.40% / 行 96.52%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：`autoCheckUpdates` 设置持久化、IPC 参数校验、手动发布页入口。

## [0.1.37] - 2026-12-10

### Added

- **网络请求选项**：`ctx.net.fetchText/fetchJson` 支持 `method` / `headers` / `body` / `secretRef` / `secretHeader` / `secretPrefix`；请求体上限 1MB、请求头最多 20 个。
- **宿主密钥代填**：`secretRef` 由宿主从密钥库读取并填入请求头，插件只拿到响应；密钥读取单独写 `secrets:read` 审计。
- **`ctx.secrets.has(ref)`**：沙箱与非沙箱统一检查“已授权且密钥存在”，只返回布尔值。

### Fixed

- **需要认证的插件 API 不可用**：之前 `ctx.net.fetchText` 只能 GET 且不能附加头；现在支持 POST/PUT/PATCH/DELETE/HEAD、请求头与请求体。
- **沙箱密钥存在性不可查**：`ctx.secrets.get` 只做 scope 检查；新增 `has` 与宿主 `hasSecret` RPC，避免插件误判密钥可用。
- **请求头注入面**：宿主校验方法、头名称、CRLF、头数量、请求体大小与 secret 前缀，非法请求在发出前拒绝。

### Tests

- 测试基线：**748 个 Vitest / 87 文件**；覆盖率语句 95.28% / 分支 89.37% / 函数 97.40% / 行 96.52%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：网络方法/头/体、密钥代填、`secrets.has`、请求头注入拒绝、沙箱 `hasSecret`/`fetchText` 选项。

## [0.1.36] - 2026-12-10

### Added

- **文件 API**：`ctx.fs.exists()` / `readJson()` / `writeJson()`；`exists` 走 `fs.read` 权限与 PathGuard，沙箱新增 `exists` 权限 RPC；JSON helper 沿用原子写与白名单。
- **网络 API**：`ctx.net.fetchJson<T>()`，复用域名白名单、15s 超时、4MB 上限与禁止自动重定向。
- **泛型配置**：`PluginContext<TConfig>` / `PluginDefinition<TConfig>` / `definePlugin<TConfig>` 支持类型化 `ctx.pluginConfig` 与 `apply` 配置参数。

### Fixed

- **沙箱文件能力不完整**：之前只能 `readFile` / `writeFile`；现在 `exists` 与 JSON 读写均可在沙箱内使用，并保持相同的权限审计。
- **JSON 处理重复代码**：插件作者不再需要手写 `JSON.parse`/`JSON.stringify`；`fetchJson` 与 `readJson` 统一解析行为。
- **配置类型丢失**：`ctx.pluginConfig` 从 `unknown` 提升为可选泛型，减少插件内重复类型断言。

### Tests

- 测试基线：**746 个 Vitest / 87 文件**；覆盖率语句 95.40% / 分支 89.45% / 函数 97.39% / 行 96.65%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：`fs.exists/readJson/writeJson`、沙箱 `exists` RPC、`net.fetchJson`、泛型配置类型断言。

## [0.1.35] - 2026-12-10

### Added

- **SDK 运行时校验**：新增 `packages/sdk/validation.js`，`definePlugin/Tool/Agent/Gate/Stage/Ui` 在模块加载时校验 id、版本、kind、handler、预算、规则与 UI data；TypeScript 与纯 JS 运行时共享同一套规则。
- **入口身份校验**：`definePlugin` 的 `id/name/version` 必须与 `plugin.yaml` 一致，沙箱与非沙箱装载都会拒绝不一致入口。
- **`ctx.warn()` / `ctx.error()`**：SDK 新增 warn/error 日志级别；`ctx.log` 继续作为 info。
- **跨插件 `ctx.invokeTool`**：沙箱插件通过宿主 RPC 调用其它已注册插件的工具，找不到时返回 `INK_TOOL_NOT_FOUND`。
- **`ToolDefinition.validate` 生效**：沙箱外部调用、插件内调用与非沙箱调用都会先校验参数，失败返回 `INK_SCHEMA_FIELD_MISSING`。

### Fixed

- **沙箱 `invokeTool` 只能调用本插件工具**：之前跨插件工具直接返回“不存在”，现在走宿主注册表。
- **`validate` 被沙箱丢弃**：工具声明了 `validate` 但宿主注册时只保留 handler；现在在子进程执行前校验。
- **重复工具静默覆盖**：同一插件重复注册同名工具会覆盖本地 handler，随后宿主注册失败；现在 `apply` 阶段立即报错。
- **重复 UI 贡献点晚失败**：同 slot 同 id 的 UI 贡献点现在注册时立即拒绝。
- **disposer 抛错中断清理**：一个 effect 清理抛错不再阻断后续 disposer 与工具表清空。
- **日志归属可伪造**：非沙箱 `ctx.log(..., { plugin: 'other' })` 不再覆盖宿主注入的插件 ID。
- **矛盾工具结果**：`{ ok: true, error }`、`{ ok: false }` 等结果统一归一化为 `INK_PLUGIN_CRASHED`。

### Security

- **`ctx.manifest` 深冻结**：清单经 `structuredClone` + 深冻结；插件不能修改 `kind` 绕过注册检查，也不能修改 `permissions` 扩大 PermissionBroker 白名单。沙箱 `ctx.permissions` 同样冻结。

### Tests

- 测试基线：**744 个 Vitest / 87 文件**；覆盖率语句 95.39% / 分支 89.44% / 函数 97.37% / 行 96.65%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：SDK 定义校验、入口身份不一致、工具 validate、跨插件 invokeTool、重复工具/UI、disposer 异常清理、日志归属、矛盾 ToolResult、冻结 manifest。

## [0.1.34] - 2026-12-10

### Added

- **GitHub topic 插件市场**：默认源改为 `github-topic:inkcube-plugin`，通过 GitHub Search API 发现公开仓库，读取 latest Release 的 `inkplugin.json`，安装同 Release 的 `<id>-<version>.inkpkg`；新增 `packages/engine/src/github-market.ts`。
- **发布工具**：新增 `pnpm plugin:release`，一条命令生成 `.inkpkg`、`inkplugin.json` 与 `SHA256SUMS.txt`；自动写入归档 SHA256、仓库、兼容范围与发布时间。
- **市场源设置**：支持 `github-topic:<topic>`、GitHub topic 页面 URL、自定义 JSON 索引与 `off`；新增 `INKCUBE_GITHUB_TOKEN` 提升 GitHub API 限额；市场刷新支持强制绕过 60 秒缓存。
- **插件文档重写**：`docs/plugin-publishing.md` 完整覆盖开发、清单、权限、签名、校验、打包、GitHub Release、发现、安装、升级、卸载、回滚、故障排查与发布检查清单。

### Changed

- **默认市场源**：删除从未解析的 `https://plugins.inkcube.app/index/v1.json` 占位地址；旧设置自动迁移到 GitHub topic。设置页标签改为「插件市场源」，并说明 `off` 与自定义索引。
- **市场来源标记**：`MarketPlugin.source` 增加 `github`；插件台显示 `GitHub 社区` / `自定义索引` / `内置目录`，不再把 GitHub 条目笼统标成“远端”。
- **IPC**：`plugins.market(refresh?: boolean)` 支持强制刷新；`pluginRegistryUrl` 校验收敛到 `parsePluginRegistrySource()`。
- **文档同步**：四册、README、SECURITY、docs 导航、偏离记录与 Release 说明对齐 0.1.34；README/架构书版本引用更新。

### Fixed

- **虚构插件市场 URL**：旧版本市场请求必然失败并静默回退内置目录；0.1.34 使用真实 GitHub 资源，失败时显式记录回退原因。
- **市场包身份不一致**：安装前校验包内清单 `id` / `version` / `repository` 与市场条目一致，堵住“同一 Release 上传另一个插件 id”的覆盖路径。
- **跨仓库同名 id 抢占升级**：GitHub 发现仓库、元数据 `repository` 与包内清单三方绑定；社区仓库同名 id 冲突时全部忽略，官方仓库优先。
- **旧设置残留**：历史占位 URL 自动迁移，不再让市场看起来可用但永远不可达。

### Tests

- 测试基线：**735 个 Vitest / 87 文件**；覆盖率语句 95.50% / 分支 89.57% / 函数 97.42% / 行 96.76%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：GitHub topic 发现、Release 元数据解析、仓库/版本/ID 绑定、超时与限额错误、旧设置迁移、`off` 与自定义索引、`plugin:release`。
- CI 稳定性：沙箱“ready 前正常退出”用例改为 `timeoutMs=10s`、耗时断言 `<5s`，避免满载 macOS runner 把 3.3s 的启动误判为未立即失败。
- 真实 GitHub API 冒烟：`topic:inkcube-plugin` 可命中当前公开仓库；无 `inkplugin.json` 的仓库按 404 跳过。

## [0.1.33] - 2026-12-09

### Added

- **规则包 YAML 运行时**：新增 `loadRulepackRuntime()`，把 `zh-base` + `platform-*.ext` 的词表、阈值与 `codes` severity 覆盖接入 `detectAll` / `lintText`；`WorkspaceService` 启动时配置资源根，按项目 platform 懒加载。
- **插件清单字节摘要**：安装成功记录 `plugin.yaml` 的 sha256；启动对比摘要，变化即拒绝装载并写 `plugin-audit.jsonl`。
- **插件清单 ed25519 签名链**：支持 `trust.publicKey` / `trust.signature` / `trust.keyId`；验签失败、公钥指纹不一致或签名密钥变更都会拒绝。新增 `pnpm plugin:sign`（PEM 或 PKCS8 DER base64 私钥），`plugin:validate` 会验签。
- **外部素材 untrusted**：`ContextBlock.trust='untrusted'`、`untrustedBlock()` 边界包装、`context_meta` 记录 trust；Agent 工具结果同样标记。

### Fixed

- **规则包词表未生效**：平台禁词、AI 套话、陈词滥调与段落阈值不再只使用硬编码常量。
- **插件清单可静默改权限/代码**：权限 key、清单摘要与签名 keyId 三层复核，旧安装首次启动自动 adopted 并审计。

### Tests

- 测试基线：**716 个 Vitest / 84 文件**；覆盖率语句 95.51% / 分支 89.59% / 函数 97.31% / 行 96.76%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：规则包运行时/非法词表/扩展冲突、仓库内置 fanqie 词表、ed25519 验签与篡改、清单摘要、untrusted 上下文与工具结果边界。
- CI：macOS 单测与构建矩阵固定 `macos-15-intel`，避免 arm64 共享 runner 排队取消；arm64 构建与 DMG 冒烟仍覆盖。

## [0.1.32] - 2026-12-09

### Added

- **插件权限启动复核**：已安装插件启动装载时对比 `plugin.yaml` 权限 key 与 `plugin-approvals.json`；新增/提升 `fs.write`、`net` 等权限会拒绝装载、写入 `plugin-audit.jsonl` 并提示重新安装授权，堵住本地改清单重启即生效的路径。
- **夜航豁免共享入口**：`WorkspaceService.applyGateExemptions()` 公开，夜航 P0–P9 与人工 `submitStage` 使用同一套单条豁免语义。
- **CI 超时稳定性**：Vitest `testTimeout` / `hookTimeout` 提升到 15s，避免 macOS/Windows 共享 runner 在并发构建时把 2–5s 的长事务/沙箱用例误判为超时。

### Fixed

- **夜航绕过单条豁免**：保存 `R-F-03` 等可豁免规则后，夜航不再重复阻断；不可豁免规则仍保持 blocking。
- **豁免审计**：夜航报告继续携带 `exemptions`，与人工提交一致。

### Tests

- 测试基线：**706 个 Vitest / 83 文件**；覆盖率语句 95.50% / 分支 89.55% / 函数 97.27% / 行 96.75%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：夜航应用 `R-F-03` 豁免后归档；人工/夜航豁免语义一致。

## [0.1.31] - 2026-12-09

### Added

- **真实 DeepSeek 回归**：`deepseek-flash` OpenAI Chat 单章 P0–P9 **111 分归档**（23 分成本）；连续 3 章夜航 **118 / 118 / 115.5**（76 分、56 次调用）；Anthropic Messages 端点 `deepseek-flash` 目录与补全成功。记录见 `docs/provider-compatibility.md` §6.1。

### Fixed

- **PG-05 短语误杀**：节拍覆盖率与 hook 复用 R-P-05 的“任意 4 字窗口 + 去停用词双字覆盖率”，`调出/调取` 等正常改写不再阻断。
- **PG-14 绕过 P5**：严格风格包现在同时检查 P3 与 P5 修订稿的 R-S 偏离。
- **导出空章**：蓝图/章卡预建但未写正文的占位章不再进入 Markdown/TXT/DOCX/EPUB 与投稿包。
- **投稿章号**：`SC-10` 改为卷内连续递增，11–13 章等后续卷不再被误判跳号。
- **成本预占泄漏**：`CostService.settle` 先校验实际成本再释放预占，非法结算不再吞掉 reservation。
- **P8 脏产物**：`finalize` 在写盘前拒绝空 `handoff`，门控失败不再留下 summary/final 文件。

### Tests

- 测试基线：**705 个 Vitest / 83 文件**；覆盖率语句 95.34% / 分支 89.47% / 函数 97.20% / 行 96.60%；Chromium E2E **71 个**；真实 Electron 4 个 + 3 个真实模型 opt-in。
- 新增：PG-05 模糊短语、PG-14 P5、空章导出过滤、SC-10 后续卷、成本失败结算、空 handoff 终审回归。

## [0.1.30] - 2026-12-09

### Added

- **质量台成本与修订可见性**：章节质量表新增“人工/自动修订轮次”和“本章真实成本”两列，均支持排序；表头汇总全书成本与修订总轮次；审稿报告同步输出逐章修订/成本与合计。
- **常驻运行日志**：主进程日志写入 `<userData>/logs/inkcube.log`（JSON Lines，单文件 2MB、保留 3 份轮转），覆盖启动、恢复、托盘、插件运行时、更新检查与 IPC 失败；日志级别设置保存后立即生效。
- **诊断包附带日志**：`logs.txt` 携带最近 500 行运行日志，打包前抹去 userData/项目绝对路径、API Key 与 Bearer 令牌；`diagnostic.json` 记录日志行数与字节数。
- **生产态 CSP**：构建期向渲染 HTML 注入 Content-Security-Policy，限制脚本、连接、对象与表单目标；开发态不注入以保留 Vite HMR。
- **夜航默认值对齐契约**：面板章数默认值改为 `DEFAULT_NIGHT_RUN_CHAPTERS`（5 章），预算默认值改为 `DEFAULT_NIGHT_RUN_BUDGET_CENTS`（8 元）。
- **夜航前置闸门**：单章夜航在模型调用前检查 G-C 归档抽查与 G-B 蓝图确认，未通过时不再跑完整章。
- **保存与切章保护**：自动保存旧响应不再回滚保存期间的新输入；切章/切项目改由 `onBeforeRouteUpdate` 先保存再放行；章节读取失败清空上一章快照。
- **插件权限根隔离**：`$plugin/**` 绑定当前插件目录，不再与 `$project/**` 跨根匹配；`PermissionSet.scopes` 冻结；`ctx.net.fetchText` 禁止自动重定向。
- **Provider 响应释放**：非 2xx 响应先取消 body 再抛错，避免悬挂连接。
- **发布一致性门禁**：新增 `pnpm check:release`，校验根/桌面版本一致、发布说明存在；tag CI 额外断言 tag 与 package version 一致。

### Fixed

- **夜航预算显示 NaN**：设置快照缺少 `nightBudgetCents` 时，面板不再用 `undefined / 100` 覆盖默认值，而是回退到契约默认 8 元。
- **质量台成本口径**：成本按 `run` 表汇总，包含失败与截断调用，不把失败请求记成 0。
- **质量报告列对齐**：新增成本/修订列后同步修正表头、逐章行与空态 colspan，避免插件列错位。
- **归档重评丢分**：同正文幂等归档现在更新标题/分数；`archiveChapter` 优先使用新鲜评审分，重评后质量台不再显示旧分。
- **账本部分更新清空字段**：P7 物品/势力/能力/称谓/时间线 upsert 未提供的字段保留旧值。
- **评分与语义越界**：评审分数必须在 0–维度满分；语义 `pass` 只接受布尔值或 `"true"/"false"`，不再把 `"false"` 当通过。
- **环境变量密钥串用**：`DEEPSEEK_API_KEY` 只在 DeepSeek provider 下使用，不再发给 OpenAI/Anthropic/OpenCode。

### Tests

- 测试基线：**702 个 Vitest / 83 文件**；覆盖率语句 95.33% / 分支 89.44% / 函数 97.20% / 行 96.61%；Chromium E2E **71 个**（56 交互 + 15 视觉基线）；真实 Electron 4 个 + 3 个真实模型 opt-in（无 key 跳过）。
- 新增：日志级别过滤/轮转/tail、CSP 与开发态头、质量台成本与修订、诊断日志脱敏、夜航契约默认值与前置闸门、归档重评元数据、账本部分更新、评分/语义边界、权限根隔离与 scope 冻结、重定向拒绝、Provider body 取消、环境密钥门控；Electron 工作流断言日志落盘与 `logs.txt`。
- 更新：质量台视觉基线（成本/修订标签与表格列）。

## [0.1.29] - 2026-12-09

### Added

- **底部栏可读性**：P0–P9 阶段标签从 9px 提升到 11px、状态条从 3px 提升到 4px；PG-01–PG-15 门控胶囊从 8px 提升到 10px，同步放大内边距、间距与字重；阶段节点补充 `title` / `aria-current`，悬停可看完整阶段名。
- **系统托盘常驻**：主窗口关闭默认隐藏到托盘，后台生成/夜航继续运行；托盘菜单提供“显示主窗口 / 检查更新 / 退出 InkCube”，双击托盘恢复；第二实例与 `activate` 都会唤回现有窗口。
- **GitHub Releases 自动更新**：`electron-updater` 接入 `electron-builder` 的 GitHub publish 配置；启动 15s 后自动检查，发现版本弹原生下载提示，下载完成再询问“立即重启 / 退出时安装”；托盘菜单与设置页“检查更新”可手动触发。Windows NSIS 与 Linux AppImage 启用，macOS / deb 暂走手动下载（`docs/deviations.md` #8）。
- **发布元数据**：CI 上传/发布 `latest.yml` / `latest-linux.yml` 与 blockmap；`SHA256SUMS.txt` 继续覆盖全部安装包。
- **亮色主题可读性**：亮色 `text-2 / text-3 / accent / ok / warn / danger` 全部在 `bg-0` / `bg-2` 上达到 ≥ 4.5:1；补齐 `--ink-muted` / `--ink-text` / `--ink-serif` 等语义别名，ModelActivity 与 ScoreRadar 改用主题令牌，不再写死暗色。

### Fixed

- **托盘不可用回退**：`Tray` 创建失败时退回普通关闭，避免窗口隐藏后无法唤回。
- **亮色硬编码**：模型活动卡、评分雷达、书架进度条改用 `--ink-ok` / `--ink-accent` 等令牌，修复亮色下低对比与暗色残留。
- **更新安装安全**：仍有生成/夜航任务时只允许“退出时安装”，避免中途重启破坏事务。

### Tests

- 测试基线：**687 个 Vitest / 81 文件**；覆盖率语句 95.33% / 分支 89.51% / 函数 97.25% / 行 96.60%；Chromium E2E **70 个**（55 交互 + 15 视觉基线）；真实 Electron 4 个 + 3 个真实模型 opt-in（无 key 跳过）。
- 新增：更新支持矩阵、`app.checkUpdate` IPC 校验、亮色令牌对比度、底部字号可读性、亮色书架视觉基线；Electron 全页面/工作流快照已更新。

## [0.1.28] - 2026-12-09

### Added

- **沙箱 IPC 协议校验**：`packages/kernel/src/sandbox/protocol.ts` 对子进程 `ready / invoked / permission / log / fatal` 消息做 zod schema 校验；工具、Agent、门控、阶段、UI 贡献点设置数量上限；非法消息立即按插件失败处理，不再可能以 `process.send(null)` 击穿主进程。
- **插件贡献点双重校验**：`SandboxContext` 与宿主侧都要求 `kind` 声明匹配；只有 `ui/theme` 插件可注册 UI 插槽，只有 `tool/agent/gate/stage` 可注册对应贡献点。
- **工具结果归一化**：沙箱返回的任意对象先过 `ToolResult` schema；非法返回统一为 `INK_PLUGIN_CRASHED`，不再把未知结构透传给 Agent/UI。
- **子进程失败收敛**：`fatal`、子进程 `error`、非法 IPC 都会标记 failed、回收贡献点、拒绝挂起调用并终止子进程；`dispose` 超时或 runtime 卸载失败时按 `pluginId` 兜底清理注册表。
- **网络边界**：`ctx.net.fetchText` 默认 15s 超时、单次响应 4MB 上限；流式读取阶段即拒绝超限响应，不能只靠 `Content-Length`。
- **正文 hash 完整性守卫**：新增 `WorkspaceService.verifyChapterHash()`；P4 评审、P5 修订、P6 检查、P7 账本同步、P8 定稿读取正文前校验磁盘 hash 与索引一致，外部改写正文会直接失败，不会把旧评审结论写进账本。
- **机检证据失效**：`saveDraft` / `restoreRevision` 在正文变化时同步删除 `machine_score`；摘要/交接绑定真实正文 hash。
- **文档对齐**：README、四册、配置说明、发布说明与 `docs/deviations.md` 同步 0.1.28 实现；进程拓扑、配置路径、插件权限边界、规则包断言覆盖范围、错误码总数（44）、迁移表/索引（26/5）与依赖版本矩阵继续与源码一致。

### Fixed

- **沙箱启动失败泄漏子进程**：`ready` 前收到 `fatal` 或 IPC 不可用时，宿主会主动 kill 子进程，不再留下带 interval/socket 的僵尸进程。
- **`idem_key` caller 不更新**：同一幂等键被不同章节/阶段复用时，冲突更新现在同步写入 `caller`，后续同章重放不会被误判为 stale。
- **`transitionStage(idle)` 投影不一致**：`pipeline_state` 进入 idle 时同步把 `chapter.status` 写成 idle，质量台与书架不再显示旧阶段。
- **P6 检查绑定过期 DB hash**：`assertP6Passed` 改为比较实际正文 hash，索引投影过期时也会正确阻断。
- **插件安装 Windows 文件占用**：升级安装先卸载旧运行时再删除旧版本目录，避免 Windows 上删除失败留下半套状态。
- **内置插件 kind 补齐**：`ink-gatepack-webnovel` 与 `ink-agent-continuity` 在清单、`definePlugin` 与市场索引中补上 `ui` kind，与其真实 UI 贡献点一致；校验和同步重算。
- **插件包自动识别**：解压后根目录自动探测跳过 `__MACOSX` 与隐藏目录。

### Tests

- 测试基线：**682 个 Vitest / 80 文件**；覆盖率语句 95.33% / 分支 89.51% / 函数 97.25% / 行 96.60%；Chromium E2E 68 个；真实 Electron 4 个 + 3 个真实模型 opt-in（无 key 跳过）。
- 新增沙箱非法 IPC、非法工具结果、`kind` 直连绕过、未授权 UI 直连、RPC 异常参数、网络超时/响应上限、`disposePlugin`、外部改写正文阻断、`idem_key` caller 更新、`machine_score` 清理与 idle 投影回归。

## [0.1.27] - 2026-12-09

### Added

- **安装态 bundle/restore 冒烟**：主进程新增 `INKCUBE_SMOKE_BUNDLE` / `INKCUBE_SMOKE_BUNDLE_RESULT` 钩子；CI 在 Linux AppImage/deb、macOS DMG、Windows NSIS 安装后真实创建项目、导出 `.inkproject`、用 unzipper 流式恢复并校验正文与 manifest。
- **真实 3 章中断夜航**：`deepseek-flash` 连续跑 3 章，第 3 章初稿时取消；前两章 114 / 108.5 分 done，第 3 章 paused 且已花 3 分被结算；再次启动 `nextChapterNo=3`，第 3 章 116 分 done，前两章正文不变，总成本 101 分。
- **真实 3 章连续夜航**：v0.1.26 回归 121.5 / 109 / 115.5 分、107 分、56 runs。

### Fixed

- **README 发行版描述滞后**：顶部“正式发行版”从 v0.1.22 更新为 v0.1.27。
- **README 测试与质量历史堆积**：移除 v0.1.19–v0.1.26 的重复版本块，只保留最新 v0.1.27。
- **安装态 unzipper 运行时**：通过打包后 AppImage / deb（本地额外验证 `electron-builder --dir`）真实 bundle/restore 冒烟，防止依赖未随安装包分发。

### Tests

- 测试基线：**670 个 Vitest / 80 文件**；覆盖率语句 95.45% / 分支 89.35% / 函数 97.37% / 行 96.76%；Chromium E2E 68 个；真实 Electron 4 个 + 3 个真实模型 opt-in（无 key 跳过）。
- 真实 3 章中断夜航：章 1 114 分、章 2 108.5 分、章 3 中断花 3 分后续跑 116 分，总成本 101 分。
- 真实 3 章连续夜航：121.5 / 109 / 115.5 分，107 分，56 runs。

## [0.1.26] - 2026-12-09

### Added

- **流式恢复**：`restoreProjectBundle` 改为 `unzipper.Open.file` 只读中央目录，逐 entry 流解压并同步计算 SHA256 / size；不再用 JSZip `loadAsync` 把整包读入内存。
- **真实 3 章夜航回归**：`real-nightrun.spec.ts` 连续跑 3 章，真实结果 121.5 / 109 / 115.5 分，107 分，56 次模型调用。
- **真实中断续跑回归**：第 2 章初稿阶段取消，报告 `completed=1 / paused=true`，第 2 章已花 4 分被结算；再次启动从未完成章 2 续跑，最终 111 分、`attempts=3`，第 1 章正文不变。
- **依赖**：`@inkcube/engine` 与桌面端直接依赖 `unzipper@0.12.5`；桌面构建外部化，避免 `@aws-sdk/client-s3` 被误打包。

### Fixed

- **恢复内存峰值**：不再整包 `readFileSync` / JSZip 加载；恢复内存与 `.inkproject` 大小解耦。
- **兼容旧包**：没有 `files/databaseHash` 的旧包仍可恢复；`__MACOSX` / `.DS_Store` 条目自动跳过。
- **流式校验**：新包仍逐文件校验 hash/size、数据库 `databaseHash`，并拒绝未登记文件。

### Tests

- 测试基线：**670 个 Vitest / 80 文件**；覆盖率语句 95.45% / 分支 89.35% / 函数 97.37% / 行 96.76%；Chromium E2E 68 个；真实 Electron 4 个 + 3 个真实模型 opt-in（无 key 跳过）。
- 真实 `deepseek-flash` 3 章夜航：三章 done，得分 121.5 / 109 / 115.5，成本 107 分，56 runs。
- 真实中断续跑：中断章 2 成本 4 分；续跑章 2 得分 111，attempts=3。

## [0.1.25] - 2026-12-09

### Added

- **真实 2 章夜航回归**：`tests/electron/real-nightrun.spec.ts` 用真实 `deepseek-flash` 连续跑 2 章，校验 two done、成本、质量台、trace 与章节正文；无 `DEEPSEEK_API_KEY` 时自动 skip。
- **异常中断恢复回归**：确定性 pipeline 测试覆盖“第 1 章归档 → 第 2 章 P3 协作式中止 → `nextChapterNo` 回到 2 → 重跑只补第 2 章”。
- **bundle 流式打包**：`createProjectBundle` 改为项目 `.staging` 磁盘 staging；文件用流复制并同步计算 hash/size，zip 用 `JSZip.generateNodeStream` 流式写出，不再把整项目文件读进内存。
- **bundle 流式恢复**：每个 zip entry 用 `nodeStream` 解压并同步计算 hash/size，再按 manifest 校验；`inkcube.db` 校验 `databaseHash`。
- **大项目回归**：121 个文件 + 4MB 二进制 bundle/restore 往返通过。

### Fixed

- **`nightRunStart` IPC 丢字段**：`maxReviseRounds` 补进严格 schema，不再被 strip 后回退到应用默认值。
- **bundle 内存放大**：打包阶段不再 `captureFiles` 全量 Buffer；恢复阶段不再 `readFileSync` 每个文件二次校验。
- **恢复校验覆盖**：新增缺文件、大小不一致、manifest 条目非法、`files` 缺 `databaseHash` 等拒绝路径。

### Tests

- 夜航连续 2 章、异常中断续跑、bundle 大项目/多文件、manifest 篡改路径全部覆盖。
- 测试基线：**670 个 Vitest / 80 文件**；覆盖率语句 95.49% / 分支 89.38% / 函数 97.37% / 行 96.76%；Chromium E2E 68 个；真实 Electron 4 个 + 2 个真实模型 opt-in（无 key 跳过）。
- 真实 `deepseek-flash` 夜航：第 1/2 章均 done，得分 108 / 116，成本 52 分，38 次模型调用。

## [0.1.24] - 2026-12-09

### Added

- **夜航异常成本对账**：`NightRunOptions.costForChapter` 接收按章实际累计成本；`WorkspaceService.chapterCostCents` 汇总该章全部 `run`（含失败/截断调用）。成功章取流水结果与实测成本较大者；异常章按调用前基线差值结算已花成本，并写入 `NightRunReport` 与 `CostService.spentCents`。
- **bundle 全量文件快照**：`createProjectBundle` 一次性捕获所有发布文件 buffer；`ProjectBundleManifest` 新增 `files[]`（path/hash/size）与 `databaseHash`；zip 阶段只使用捕获的 buffer。
- **恢复逐文件校验**：`restoreProjectBundle` 校验每个文件、SQLite 快照的 SHA256 与大小，拒绝篡改、缺失与未登记新增文件；旧包没有 `files/databaseHash` 时保持兼容。

### Fixed

- **夜航异常章成本记 0**：异常/取消章节不再固定 `settle(0)`；已发生的模型调用成本会进入夜航日报、章节记录与内存预算。
- **bundle 非章节文件二次读盘**：打包时不再在 zip 阶段重新读取 outline/ledger/state 等文件；快照与 DB 章节 hash 在同一批 buffer 上校验。
- **bundle 静默丢文件/覆盖**：项目根目录已有 `manifest.json` 时拒绝打包，避免与包清单冲突；恢复时未登记文件直接报错。
- **旧包兼容**：没有 `files/databaseHash` 的历史 `.inkproject` 仍可按原格式恢复。

### Tests

- 新增夜航异常/成功实测成本结算、按章成本汇总、bundle manifest 文件清单、DB/文件篡改、未登记文件、旧包兼容、根 manifest 冲突等回归。
- 测试基线：**665 个 Vitest / 80 文件**；覆盖率语句 95.36% / 分支 89.24% / 函数 97.36% / 行 96.67%；Chromium E2E 68 个；真实 Electron 4 个 + 1 个真实模型跳过。
- 真实 `deepseek-flash`：114.5 分归档，P0–P9 全绿；另一次输出因 23:17 位置冲突被 P6 SEM-03 正确阻断。

## [0.1.23] - 2026-12-09

### Added

- **P6 前置不变式**：P7–P9 必须有存在、绑定当前正文、`verdict=pass` 且无机检 blocking 的 P6 check；P8/P9 会重新评估 P6/P7，手动 transition 不能再绕过失败的一致性校验。
- **夜航/单章 P2 门控**：生成章卡后立即评估 P2；严格风格包会把 `styleStrict` 注入 P0–P9 的全部 GateContext。
- **摘要/交接绑定正文**：`summary` / `handoff` 写入 `subjectHash`；正文变化时摘要、交接、final 一并失效；`restoreRevision` 与 `saveDraft` 共用可补偿的正文写入与 `gate_result` 清理。
- **导入断点续传**：`state/import.json` 记录 pending 指纹、起始章与已导入数量；中途失败后重试只补缺失章节，不再从 `max+1` 重复导入。
- **全局成本预占**：模型调用前按 token/价格预占日预算，结束后释放；多项目并行时不再同时通过“已落库成本”检查。
- **失败调用计费**：空正文/截断错误携带的 usage 也写入 `cost_ledger`；Anthropic `cache_read` / `cache_creation` 并入 prompt token。
- **价格覆盖生效**：`modelOverrides.price` 进入真实计费；探测快照绑定 `modelsUrl` 与认证指纹，跨端点旧价格不再复用。
- **安全边界**：已存 LLM Key 只复用于同一 provider/baseUrl/modelsUrl/auth；`import.preview` 只读文件选择器白名单；外链仅允许 http(s)/mailto 并拦截顶级导航；Linux `basic_text` 后端不落盘密钥；`pipeline.submit` 严格校验 payload；CLI 导出文件名 slug 化；`archive.safePath` 拒绝绝对路径/盘符/大小写变体。
- **存储可靠性**：书架索引/设置原子写并在写入前校验旧文件；SQLite 迁移 DDL 与 `user_version` 同事务；共享备份目录按项目 label 轮转。
- **运行时**：SSE 响应体取消 + 空闲超时；沙箱在 `ready` 与激活之间崩溃也会通知宿主；项目锁 `O_EXCL` 原子抢占 + token 释放。

### Fixed

- **归档提交后误回滚**：DB 已提交后 journal/清理异常不再恢复旧正文，避免“DB done、磁盘旧稿”。
- **恢复误判**：`matches=0` 不再一概视为“未开始”；目标被删除但备份仍在时先恢复备份。
- **journal 短写/坏行**：写入循环直到完整，读取忽略截断尾行，坏行不再让整个项目恢复永久失败。
- **导出静默缺章**：有 `content_hash` 的章节文件缺失或 hash 不一致时直接失败，不再输出空串。
- **bundle 版本错位**：逐章校验 DB 快照与正文 hash；不再携带源项目 `journal.jsonl`，避免恢复后旧 projectId 触发外键错误；输出原子写。
- **P7 实体覆盖**：空 `aliases` / 空 `summary` / 空 `status` 不再清空已有实体资料。
- **场景分隔不一致**：机检评分改用与 PG-03 / Markdown 清洗一致的 `……` / `***` / `---` 转场定义，正常稿件不再固定丢 R-W-14 1 分。
- **无引文复核**：`machineOverrides` 必须提供正文中真实存在的 quote，不能再凭 2 字理由放行 R-P/R-L blocker。
- **设置/锁/恢复泄漏**：主文件损坏后保存不再覆盖健康 `.bak`；项目打开失败释放锁；备份先写 `.tmp`，半成品不会被当成有效备份。
- **P2 空正文误判**：PG-05 在 P2 只校验章卡结构，覆盖率/钩子落地检查留给 P5。

### Tests

- 新增归档提交边界、恢复 `matches=0`、journal 坏行、受保护路径、bundle hash、导出缺章、导入续传、设置 `.bak`、项目锁 token、P6/P2/override 门控、摘要失效、缓存 usage、SSE 超时、全局预占等回归。
- 测试基线：**658 个 Vitest / 80 文件**；覆盖率语句 95.45% / 分支 89.27% / 函数 97.36% / 行 96.74%；Chromium E2E 68 个；真实 Electron 4 个 + 1 个真实模型跳过。
- 真实 `deepseek-flash` 回归：109.5 分归档，P0–P9 全绿；另一次输出触发 R-C-02 时被 P6/P9 连续性门控正确阻断。

## [0.1.22] - 2026-12-08

### Added

- **包级完整性校验**：`plugin.yaml` 支持 `trust.packageChecksum`，覆盖入口之外的源码/资源/package.json；入口 checksum + 包摘要双层校验。
- **开发者发布工具**：新增 `pnpm plugin:validate` / `plugin:checksum` / `plugin:seal` / `plugin:pack` / `check:plugins`；`seal` 保留 YAML 注释写回摘要；`pack` 输出 `.inkpkg` 与市场索引所需 SHA256。
- **市场生态字段**：`MarketPlugin` 支持 `verified`、`license`、`engines`；插件台显示官方验证/社区、许可证、宿主兼容范围、权限风险摘要与包校验状态。
- **批量更新**：插件市场支持“更新全部”，已安装卡可直接更新到市场版本。
- **发布文档**：新增 `docs/plugin-publishing.md`，覆盖清单、权限、包摘要、打包、市场索引、升级与检查清单。

### Fixed

- **入口越界**：过去入口允许绝对路径/`../`；现在安装器要求入口位于插件目录内，并以 realpath 防 symlink 逃逸。
- **旁路代码未校验**：只校验入口文件时，兄弟模块被替换不会被发现；包级 checksum 现在覆盖全部发布文件（仅排除根目录 `plugin.yaml` / `node_modules`，嵌套依赖仍纳入）。
- **远端未校验安装**：远端条目缺少 checksum 或仍为 placeholder 时仍可下载；现在必须提供真实 SHA256，且下载地址必须是 HTTPS（仅本地开发允许 http）。
- **市场索引漂移**：`check:contract` 现在校验市场索引与本地清单的 id/version/name/kinds/license 一致，拒绝重复 id、非法 semver/checksum、越界 localPath、远端无真实 checksum。
- **版本比较错误**：`compareVersions` 修正预发布标识：数字按数值比较、数字低于字母、build metadata 忽略；避免 `alpha.10` 被误判低于 `alpha.2`。
- **权限确认碎片化**：过去每个新权限弹一次窗；现在一次列出全部新增权限与风险；LLM 每章调用预算提升会重新确认。
- **插件状态非原子**：`plugin-approvals.json` / `plugins.json` 改为原子写 + `.bak`，损坏不再丢授权或误启用全部插件。
- **审计日志无限增长**：`plugin-audit.jsonl` 超过 1MB 自动轮转到 `.1`。
- **安装复制污染**：安装时不再把根目录 `.git` / `node_modules` 或任意 symlink 复制进用户插件目录。
- **zip 包资源上限**：解压新增 5000 文件上限，避免大量小文件耗尽磁盘/句柄。
- **UI 旧 disposer 误删**：同一 UI key 重新注册后，旧 disposer 不会再删除新贡献。
- **跨平台换行**：新增 `.gitattributes` 强制文本 LF，避免 Windows 检出改变插件文件字节导致包摘要误判。

### Tests

- 新增入口越界、symlink、包 checksum、包摘要排除规则、isPathInside 测试。
- 新增市场 semver/URL/checksum/engines/官方验证字段与最高版本去重测试。
- 新增权限归一化、一次性新增权限 diff、LLM 预算提升测试。
- 新增 UI disposer 重新注册测试、版本比较预发布/build metadata 测试。
- 新增 `check:plugins` 覆盖 10 个正式插件 + 20 个开发示例 + 3 个市场示例；10 个正式插件与 3 个市场示例已 seal 包摘要。
- 测试基线：**620 个 Vitest / 76 文件**；覆盖率语句 95.83% / 分支 89.53% / 函数 97.52% / 行 97.09%；Chromium E2E 68 个；真实 Electron 4 个。

## [0.1.21] - 2026-12-08

### Fixed

- **P3/P5 阻断后才评审**：初稿/修订稿在 P3/P5 前置门控失败时仍会调用 P4 评审、P6 语义，浪费真实模型调用；现在先跑 P3/P5，阻断即返回，不再为一篇必然被拒的稿子支付后续调用。
- **真实模型字数失控**：`deepseek-flash` 会无视 700–1000 字提示写到 1200+；现在超出目标时最多执行两轮定向长度修复，修复稿必须更接近目标才替换原稿。
- **重复标题**：模型在 H1 后重复一行纯文本章节标题会触发 R-F-08/R-P 误报；`normalizeDraft` 现在清掉首部重复标题并收敛空行。
- **叙事机检误报**：R-P-01/03/04/05/08 只按“前 4 个字”匹配章卡，导致“调出/调取”“断电前…欢迎回来”等正常改写被误杀；现在支持任意 4 字窗口、去停用词双字覆盖率，并在节拍覆盖 ≥80% 时认定主线有推进。
- **误报复核没有生效**：P4 评审即使判断机检误报，结论也没有进入 P6；现在评审可输出带理由和引文的 `machineOverrides`，P6 与人工提交都会消费；只允许覆盖 R-P/R-L 启发式，R-F/R-C/R-X/R-W 硬规则不可覆盖。
- **LLM 设置非原子**：`llm.json` 与 `model-capabilities.json` 直接覆盖写，崩溃/并发读会损坏并静默回到默认 provider；现在原子写 + `.bak` 回退。
- **过期评分污染质量台**：正文改动后 `chapter.score` 未清零，质量台/章卡表继续显示旧分；现在正文保存即清空分数，质量台与审稿报告忽略 stale review。
- **P8 先写摘要后失败**：定稿在 P3/P5/P4 前置门控失败时仍会调用摘要模型并写 summary/final；现在先用 dry-run 内容门控拦住，不留下与新正文不一致的产物。
- **P7 账本数值字段崩溃**：真实模型把 `since/weight/plantedChapter` 写成“三年前/高”等文本时，`Number()` 产生 `NaN` 并触发 SQLite `NOT NULL` 原生错误；现在统一收敛为有限整数并回退当前章/1，P7 不再整章崩溃。
- **人工 P8/P9 可绕过字数**：定稿与归档现在重跑 P3/P5/P4；发生过修订时才额外跑 P5 回归控制。
- **“0 分”歧义**：P3/P5 前置阻断时没有 P4 评分，报告与稿件台明确区分“未进入 P4 评分”与“分数未达标”。

### Tests

- 新增真实 DeepSeek opt-in 回归：目录、非流式、流式、JSON 评审与 P0–P9 单章归档；未设置 `DEEPSEEK_API_KEY` 时自动跳过。
- 新增长度修复、重复标题清理、P3 前置短路、P4 `machineOverrides` 进入 P6、LLM 设置 `.bak` 回退、过期评分清理、P8 前置门控测试。
- 新增 R-P 叙事机检“同义改写/节拍覆盖完整”防误报夹具。
- 测试基线：**610 个 Vitest / 75 文件**；覆盖率语句 95.86% / 分支 89.48% / 函数 97.50% / 行 97.08%；Chromium E2E 68 个；真实 Electron 4 个。

## [0.1.20] - 2026-12-08

### Fixed

- **稿件台章卡偶发空白**：`outline.plan` 被误列为项目写通道，流水线运行/残留锁期间读取会被拒绝；现在恢复为只读 IPC。稿件台刷新改为 `Promise.allSettled`，单项失败不再清空章卡、实体、批注与评分。
- **章卡/评分读到半个 YAML**：`plans/reviews/checks/summary` 等产物改为临时文件 + rename 原子写入，并在覆盖前保留 `.bak`；主文件损坏或写入中途被读到时回退上一份健康快照。
- **≤1500 宽度章卡/批注被挤出首屏**：稿件台不再为全局全景让出第三列；全景改为覆盖层，稿件台三栏在 1440/1280 宽度保持可见，1080 以下才堆叠。
- **本章涉及实体没有颜色区分**：人物/地点/势力/道具/设定规则统一色语义，稿件台、全景抽屉与设定集共用同一套映射。
- **P4 分数不显示/只有修订结束才显示**：稿件台右侧新增常驻 P4 评分卡，显示总分、门槛、A 组、模型自评、机检分、问题数、评审时间；P4 阶段一结束就刷新，不等整轮 P6/P7/P8。正文改动后明确显示“评分失效”。
- **P3/P5 字数阻断被 P4 覆盖**：预检把 P3/P5/P4 逐阶段写入 `gate_result`，最后一条 P4（可能通过）会盖掉前面字数/结构阻断，导致批注区看不到、下一轮修订也拿不到。现在按阶段取最新并合并成一份预检快照，批注、质量台与 `priorGateIssues` 都能看到真实阻断。
- **P4/P5 空转**：分数已达标但同一组阻断连续两轮不变时，自动修订提前停止，并在稿件台列出每轮分数、阻断码与停止原因；不再出现“4 轮跑完仍不知道是分数还是流程卡住”。
- **字数目标口径漂移**：PG-03、R-W-14、稿件台与模型提示统一使用章卡 `wordTarget`（缺省才回退项目区间）；字数容差与进度条显示门控允许范围。
- **手动定稿绕过字数门控**：P8 定稿与 P9 归档现在会重跑 P3/P5 字数结构与 P4 评分门槛；发生过修订时才额外跑 P5 回归控制，避免“超字数也能手动归档”。
- **R-W-14 扣分过重**：按规则书改为区间内不扣、±5% 容差内扣 0.5、真正越界才扣 2；不再把轻微字数偏差直接压到 minScore 以下。
- **修订提示缺少字数方向**：P5 修订提示现在带当前字数、目标/门控区间，以及“补写到至少 X 字”或“压缩到不超过 X 字”的明确方向；同时把上次机检扣分项带入修订上下文。
- **P4 灯带误报通过**：P4 阶段事件同时检查分数门槛与证据/维度门控，不再“模型返回了分就显示 passed”。
- **旧门控残留**：正文保存后清空该章旧 `gate_result`，批注不再显示上一版正文的阻断；过期 review issue 也不再混入当前问题列表。

### Changed

- **稿件台按钮语义**：顶部“提交 P4 评审”改为“提交 P4 门控”，与阶段栏的“评审 P4”（模型评分）区分。
- **自动修订诊断**：`ChapterGenerateReport` 新增 `attempts / stopReason / scorePassed / blockingCodes / maxAttempts`；夜航记录新增 `scorePassed / blockingCodes / attempts`，夜航日报可直接看出“分数未达标”还是“门控阻断”。
- **同步事件防残留**：渲染层运行事件超过 30 分钟仍未收到终态时不再视为进行中，避免异常退出后永久只读。

### Tests

- 新增字数目标解析、±5% 容差、R-W-14 扣分、PG-03 章卡优先测试。
- 新增章卡/评分 `.bak` 回退、正文保存清空旧门控、跨阶段批注聚合测试。
- 新增 P4 分数常驻卡、实体类型着色、章卡三栏可见的 Chromium E2E 断言；更新稿件台视觉基线。
- 新增自动修订连续同一阻断停止、P3 字数阻断不被 P4 覆盖、P5 机检扣分进入修订提示测试。
- 修复 Electron 编辑器测试的点击落点：插入文本前移动到文末，避免窄编辑器中把句子插进上一段中间。
- 测试基线：**601 个 Vitest / 75 文件**；覆盖率语句 95.95% / 分支 89.54% / 函数 97.54% / 行 97.10%；Chromium E2E 68 个；真实 Electron 4 个。

## [0.1.19] - 2026-12-08

### Fixed

- **人工 P4 评审丢失机检维度**：人工 P4 现在和夜航一致，先计算机检分与命中，再与模型分数合并；机检维度（R-W-08/10/13/14/15）优先，修复“模型分够、机检分被忽略”的问题。
- **人工 P6 覆盖机检结果**：`semanticCheck` 写入 `check.yaml` 时保留 `machine.total/hits`，不再用纯语义结果覆盖机检命中，避免 PG-15 误判。
- **自动修订阶段错标**：夜航 attempt>1 的产物阶段写为 **P5**，不再落成 P3；取消/重载后的状态与 P5 事件一致。
- **插件清单非法 semver 崩溃**：`engines.inkcube/node` 现在是合法 semver range 校验；非法宿主/Node 版本返回 `INK_PLUGIN_INCOMPATIBLE`，不再抛原生 TypeError。
- **插件注册闭包泄漏**：`ContributionRegistry` 手动 disposer 调用后从内部数组移除；重复 dispose 不会误删后注册的贡献点。
- **theme 插件误杀**：UI 注入现在允许 `kind: [ui]` 或 `kind: [theme]`；普通 tool/agent 插件仍禁止越权注入 UI 插槽。
- **设置文件损坏**：应用设置改为临时文件 + rename 原子落盘，并保留 `.bak`；主文件损坏时回退备份，不再静默重置全部设置。
- **插件市场地址非法**：设置保存与加载只接受 http(s) URL，`file://`/`javascript:` 等回落默认地址。
- **自定义模型 8k 兜底**：新增模型未显式填 context/maxOutput 时按 1M 上下文 / 384k 输出（maxOutput 不超过上下文一半，最高 384k），不再默认 64k/8k。

### Changed

- **规则包闭环检查**：`check:contract` 现在同时校验 YAML 67 码与 TypeScript `RULE_CODES` 一致、每条码有详细说明与 `engine` 消费方、每条叙事规则至少一个消费方，防止规则包漂移/孤立规则。

### Tests

- 新增设置原子保存、备份恢复、非法 URL 回退测试。
- 新增插件 semver range、theme UI 注入、注册表 disposer 泄漏与重复 dispose 测试。
- 新增人工 P4 机检合并、P6 机检保留、自动修订 P5 阶段测试。
- 新增规则包 YAML/TS 漂移与消费方闭合测试。
- 测试基线：**587 个 Vitest / 74 文件**；覆盖率语句 95.98% / 分支 89.55% / 函数 97.65% / 行 97.11%；Chromium E2E 68 个；真实 Electron 4 个。

## [0.1.18] - 2026-12-08

### Added

- **空输出自动恢复**：模型只返回 reasoning、content 为空时，主进程保持用户思考设置不变，自动提高 `max_tokens`（首次至少 64k，之后继续翻倍到模型上限）并改用非流式重试，最多 3 次。
- **重试轨迹**：每次空输出重试在轨迹中记录失败原因、原 finishReason、reasoningChars、下一次输出预算与重试结果；成功后在 run 中保留恢复记录。
- **P4 稳定性回归**：真实 `deepseek-flash` P4 调用在 thinking=auto、stream=true 下返回 1661 字 JSON，`finishReason=stop`，无空输出、无重试。

### Changed

- **默认输出预算整体放大**：思考地板从 12k 提升到 128k（default/high/medium），xhigh 128k、max 192k；最大思考预算上限从 64k 提升到 192k。
- **未知模型兜底放大**：未探测/未配置模型从 64k 上下文 / 8k 输出提升到 1M 上下文 / 384k 输出，避免默认能力表先卡死流水线。
- **Agent 输出上限放大**：drafter 256k / reviewer 256k / continuity 256k / outliner 256k / showrunner 192k / worldsmith 192k / planner 192k / caster 128k；单章 token 上限同步提高到 512k–1.5M。
- **上下文默认放大**：上下文装配默认总预算 256k、预留输出 128k；角色上下文默认 256k。
- **模型设置兜底放大**：手动新增模型覆盖时默认 1M 上下文 / 384k 输出。
- **恢复策略不篡改设置**：不在重试中把 thinking auto/on 改成 off；只增加输出预算，尊重用户配置。

### Fixed

- P4 模型思考十几万字后把 `max_tokens` 占满、`content` 为空，流水线直接报“模型返回空内容”的问题。
- 未探测模型默认 8k 输出，长思考/长正文必然被截断的问题。
- Agent YAML 的 40k–64k 输出硬上限过早卡死长思考阶段的问题。
- 上下文默认 64k/预留 12k 偏小、长前文与详细规则容易被挤掉的问题。

### Tests

- 新增 `output-recovery` 测试：reasoning-only、length、取消、达到上限、模型上限封顶，全部保持 thinking 配置不变。
- 更新模型预算测试：默认/高强度思考地板、Agent 上限、未知模型兜底。
- 真实 P4 回归：`maxOutputTokens=133000`，`finishReason=stop`，`reasoningTokens=3939`，无空输出。
- 测试基线：**575 个 Vitest / 73 文件**；覆盖率语句 96.00% / 分支 89.54% / 函数 97.64% / 行 97.12%；Chromium E2E 68 个；真实 Electron 4 个。

## [0.1.17] - 2026-12-08

### Added

- **规则包详细说明层**：67 条机检码全部补齐 `requirement` 与 `check`，不再只有 code/标题；新增 `RULE_GUIDANCE` 作为模型可执行的规则说明。
- **叙事规则层**：新增 N-01…N-36，覆盖脚本无法可靠判定的开篇、角色知识边界、预叙/上帝视角、元叙述、结论先行、对话声音/潜台词、无功能描写、水字数、插叙上限、爽点密度、章尾钩子、伏笔碎嘴、透支悬念、信息增量、首次描写锁定、场景人口/位置、角色语言与世界观规则、情感/关系渐进、平台适配、反文青病、战斗场景、日常过渡章、对话格式、破折号预算等。
- **规则消费矩阵**：`RULE_CONSUMERS` 声明每条机检码的消费方，`NARRATIVE_RULES[].consumers` 声明每条叙事规则的消费方；测试拒绝任何无消费方规则。评审官消费全量机检码，执笔消费正文相关规则，连续性/归档/章卡/世界观/总编各取职责子集。
- **角色上下文装配器**：新增 `buildRoleRequest(role, input)`，统一产出 system / prompt / context_meta；system 为稳定前缀，user 为可变数据。
- **跨章上下文**：执笔、评审、连续性现在拿到近 5 章摘要、上一章/上上章完整正文、handoff、未闭合线索、8 类账本与蓝图人物/势力/世界规则切片；归档角色拿到当前正文、章卡、摘要/交接、账本、世界规则与蓝图切片。
- **修订原稿**：P5/夜航二次尝试必须携带当前章正文；P4 评审在调用模型前先计算机检分，把机检结果作为只读事实块交给评审官。
- **修订轮次分离**：人工 P5 修订与自动修订分别计数；稿件台显示“人工修订 N 轮 · 自动修订 M 轮”；`chapter.revisionStats` 返回 `{manual, auto, total}`。
- **轨迹可见性**：`context_meta.v2` 新增 `role_rules` 系统块；每个角色的 system 与 user 块都可在轨迹台查看，不再只有执笔有完整装配信息。

### Changed

- **system / user 分层**：角色身份、详细规则、评分口径、输出契约、风格目标进 system；章卡、前文、摘要、账本、当前正文、问题清单进 user。规则不再全部堆在 user prompt。
- **上下文按角色裁剪**：不再所有角色只看当前章；关键块标记 required，超预算也不丢弃，只在 `context_meta` 记录 `overBudget`。
- **摘要交接**：handoff.notes 必须写清角色知识边界（谁知道什么/谁还不知道什么）与下一章必须承接的动作、地点。
- **人工修订解耦**：移除人工 P5 修订的 3 轮硬上限；PG-08 只保留分数回归与新增 blocker 检查，自动修订轮数继续由设置 0–5 控制。
- **规则来源对齐**：语义检查 SEM-01…05 统一为规则书 PG-06 定义；评审/连续性使用详细规则而非标题。
- **装配预算**：system 前缀与 user 块共享预算，`context_meta.budget.used` 计入 system token；稳定前缀有利于 KV Cache 复用。

### Fixed

- 规则包只有机检码/标题、模型不知道详细判定口径的问题。
- 评审、连续性、账本、摘要只看到当前章、无法保证跨章连续性的问题。
- 夜航二次修订不带当前章正文、模型凭空重写的问题。
- 执笔上下文只给上一章末尾 800 字、看不到上上章与近 5 章前因后果的问题。
- 规则没有消费方、无法审计“这条规则谁在用”的问题。
- system 只有一句身份、稳定规则被长 user 消息稀释的问题。
- 人工修订被写死 3 轮、稿件台把人工/自动修订混成一个“修订 N/3”的问题。

### Tests

- 新增规则说明/消费矩阵测试：67 条机检码与 36 条叙事规则全部有详细说明；每条机检码含 `engine` 消费方；每条叙事规则至少一个模型角色消费方。
- 新增角色上下文测试：system/user 分层、执笔/评审/连续性/归档块裁剪、前两章正文/摘要/账本/机检进入请求。
- 新增夜航第二章与人工 P4/P5 集成测试：前章正文、摘要、handoff、当前草稿、修订指令真实进入 prompt。
- 测试基线：**570 个 Vitest / 72 文件**；覆盖率语句 95.99% / 分支 89.55% / 函数 97.63% / 行 97.12%；Chromium E2E 68 个；真实 Electron 4 个。
- 真实 `deepseek-flash` 回归：P2/P3/P4/P6 实际调用成功；轨迹确认 system 含详细规则、user 含章卡/世界/账本/当前正文/机检，`role_rules` 与 user 块分列；真实章节评分与门控结果按模型输出如实记录，不以“通过”掩盖质量不足。

## [0.1.16] - 2026-12-08

### Added

- **指挥台后台运行条**：显示当前项目的章节生成 / 阶段 / 蓝图 / 夜航任务、阶段、消息与开始时间；可跟随到运行章或直接中止，避免只看到本地蓝图状态。
- **指挥台评分图增强**：最近 10 章柱状图增加评分门槛线、章号与分数标签，柱子可点击进入稿件台，并提供质量台入口；蓝图按钮按是否存在显示“生成 / 重生成”。
- **稿件台字数目标条**：显示目标区间、当前进度与“低于 / 在区间内 / 超出”状态，顶部与页脚同步提示。
- **稿件台章节导航**：新增上一章 / 下一章按钮；章卡缺失时仍保留当前章与下一章选项。
- **专注写作模式**：隐藏左右栏并收起全景抽屉，退出时恢复原抽屉状态。
- **单章流水线跟随与续写**：其他章节运行中显示“跟随运行章”；归档或 P8 定稿后自动切到下一章，并提供显式“下一章”按钮。

### Changed

- **切章先落盘**：有未保存修改时，切换章节前先保存；保存失败则取消切换并提示。
- **离开路由保护**：稿件台正文未保存时阻止离开并先尝试保存；保存失败或运行中不可编辑时明确提示。
- **保存反馈**：`Ctrl+S` 立即保存并给出成功 / 失败反馈；版本列表与 diff 读取失败不再把已落盘的草稿误报为保存失败。
- **运行态只读提示**：按章节生成、阶段任务、蓝图、夜航分别说明只读范围；其他章节运行期间本章仍可编辑保存。
- **操作互斥**：项目运行中禁用蓝图保存 / 重生成、快照、重开、豁免、修订接受与拒绝等写操作。
- **一次性评审参数**：`?review=1` 触发一次评审后从 URL 移除，刷新不会重复调用模型。
- **流水线操作锁**：项目运行中或归档抽查待处理时统一禁用阶段按钮；切换章节时清空上一章的备注与理由。

### Fixed

- 切换章节时丢失未保存草稿、或在保存失败后仍然跳章的问题。
- 流程运行中仍可编辑正文并触发保存失败的问题。
- 指挥台只显示本地蓝图状态、看不到主进程真实运行任务的问题。
- 归档后流水线仍停留在已归档章、需要手动找下一章的问题。
- 评分图缺少门槛线、章号与分数，无法判断章节是否达标的问题。
- 章卡表缺少当前章时，章节下拉无法回到当前章的问题。
- 刷新带 `?review=1` 的页面会反复发起评审的问题。

### Tests

- 新增 E2E：指挥台后台运行条与跟随、评分图门槛与跳章、稿件台保存 / 切章 / 专注模式、归档后自动切章。
- E2E fixture 支持设置流水线阶段、持久化草稿保存结果。
- 更新指挥台与稿件台视觉基线。
- 测试基线：**555 个 Vitest / 70 文件**；**68 个 Chromium E2E**（55 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.89% / 分支 89.25% / 函数 97.40% / 行 97.00%。

## [0.1.15] - 2026-12-08

### Added

- **轨迹模型调用检查器**：请求 / 响应 / 上下文 / 事件流 / 原始 JSON 五页签；完整 system/user 消息、模型参数、purpose、推理、usage、错误、requestHash、responseHash。
- **Run 聚合**：`TraceRunSummary` 增加 projectId、durationMs、tokensIn/Out、cacheHit、cost；列表与顶部聚合展示耗时、token、成本与成功/失败。
- **trace.detail 契约**：`TraceRunDetail` 一次返回 run 摘要、请求快照、响应快照和事件流。
- **筛选与类型**：状态、模型/全部/引擎、Agent、章节、关键词；Run 标记模型 / 门控 / 归档，默认优先模型调用。
- **上下文可视化**：context_meta.v2 预算条、included/dropped/truncated、源文件回源。
- **复制与报告**：请求/响应/事件/run JSON 可复制；Markdown 报告包含完整输入、输出、usage 与错误。

### Changed

- **记录增强**：模型调用写入 purpose、finishReason、usage（reasoning/cached）与 cache hit tokens；中止调用标记 `aborted` + `INK_RUN_CANCELLED`。
- **默认选中**：轨迹台优先选中模型 run，不再默认落在最新的 P9 事务 run。
- **示例轨迹**：内置示例项目与 Electron seed 补上 context_meta、usage、推理与 finishReason。

### Fixed

- 轨迹台看不到模型真实输入/输出、只能手工拼事件 JSON 的问题。
- run 列表缺少 token、成本、耗时与运行类型的问题。
- 历史 run 没有请求时详情空白、默认页签错误的问题。
- 错误 run 没有可读错误摘要的问题。
- 中止 run 与普通失败混淆的问题。

### Tests

- 新增 `TraceService.detail` 请求/响应/usage/context/hash 测试。
- 新增 E2E：轨迹请求/响应/上下文/事件/原始 JSON、状态与关键词筛选。
- 真实 Electron trace 页面新增请求、响应、context_meta 断言。
- 真实 `deepseek-flash` P3 轨迹核对：1968 输入 / 5599 输出 token、5812 字推理、9 个上下文块。
- 测试基线：**555 个 Vitest / 70 文件**；**64 个 Chromium E2E**（51 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.89% / 分支 89.25% / 函数 97.40% / 行 97.00%。

## [0.1.14] - 2026-12-08

### Added

- **运行任务快照**：主进程通过 `runtime.snapshot` 暴露当前项目任务（取消键、类型、章节、开始时间）；渲染进程启动/重载后恢复顶栏运行条、书架与切换器标记。
- **后台任务区**：项目切换器列出所有运行中的项目任务，可直接中止；夜航面板可识别本项目/其他项目的后台夜航。
- **跨章节草稿保存**：单章生成/阶段任务只锁本章，其他章节仍可保存草稿；夜航/蓝图仍锁全书。

### Changed

- **运行状态判定**：`sync.isBusy` 合并主进程快照与 pipeline 事件；稿件台、阶段按钮、自动保存与 P3/P5 落盘统一使用。
- **稿件台只读边界**：按当前任务章节判断编辑器只读，不再整本书一律只读。
- **渲染层发送隔离**：模型活动、数据变更、流水线进度与夜航进度统一走安全发送，窗口销毁或发送失败不会反向中断落盘。
- **项目切换器任务取消**：中止按钮直接使用快照里的操作键，重载后仍可用。

### Fixed

- 修复 `pipelineSubmit` 校验失败时可能误释放已有阶段锁。
- 修复窗口重载后看不到后台章节生成/夜航、无法取消的问题。
- 修复单章生成时其他章节自动保存被项目锁误拒绝。
- 修复夜航面板在重载后允许再次点击开始、但主进程拒绝的问题。
- 修复稿件台在后台任务期间仍允许编辑并触发保存失败的问题。

### Tests

- 新增运行锁元数据、跨章节草稿判定、IPC 快照参数校验。
- 新增 E2E：重载恢复章节任务、恢复夜航任务、任务区中止、1024 宽度不溢出（沿用）。
- 真实 DeepSeek `deepseek-flash` 回归：目录 / 非流式 / 流式连通；单项目真实 P0–P9 归档 110.5 分；双项目并行归档 114.5 / 117.5 分，最大并发 2；P3 阶段取消后锁释放且草稿可保存。
- 测试基线：**552 个 Vitest / 70 文件**；**62 个 Chromium E2E**（49 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.82% / 分支 89.05% / 函数 97.37% / 行 96.96%。

## [0.1.13] - 2026-12-08

### Added

- **顶栏项目切换器**：任意项目页可直接切换；显示当前项目、题材/平台、后台运行数量；支持搜索、置顶/运行/当前标记；快捷键 `Ctrl+Shift+P`。
- **命令面板项目切换**：命令面板列出全部项目，可直接跳到目标项目指挥台。
- **书架置顶与最近打开**：星标置顶、最近打开排序、最近打开徽标、后台运行徽标；置顶与最近记录按安装实例持久化，项目删除后自动清理。
- **项目摘要增强**：`ProjectSummary` 增加可选 `author`、`tags`、`health`；书架可显示作者、标签与按项目门槛计算的真实健康度。
- **跨项目日预算**：每日预算按全部登记项目当天 `cost_ledger` 合计，并在每次模型调用前复核。
- **后台夜航跨项目提示**：标题栏显示夜航所属项目；切换项目后夜航面板可回到运行项目或中止后台任务。

### Changed

- **项目级写锁**：章节生成、人工阶段、蓝图与夜航从全局互斥改为按 `projectId` 互斥；A 书运行时 B 书仍可保存、生成与夜航。插件安装/导出全部仍要求全局无运行任务。
- **项目切换页面隔离**：指挥台、章卡表、设定集、质量台、轨迹台、稿件台监听项目变化并重载；稿件台切书前把未保存草稿写回原项目。
- **数据刷新按项目过滤**：`useDataRefresh` 使用项目级版本号，后台项目事件不再触发当前项目反复重取。
- **严格 activeProject**：不再回退到列表第一本；项目详情请求带令牌，避免快速切换时旧响应覆盖新项目。
- **夜间运行状态**：记录夜航所属项目，避免切书后中止错项目。

### Fixed

- 删除活动项目后 `activeId` 与 localStorage 不一致。
- 项目列表重复路径、同路径删除后重建时旧 `projectId` 误命中新库。
- 书架筛选无结果时误显示“书架还是空的”。
- 切换项目后稿件台、质量台、轨迹台等页面可能残留上一项目数据。
- 项目切换期间详情/质量/轨迹请求乱序覆盖。

### Tests

- 新增项目锁互斥/并行测试、跨项目日成本聚合、书架去重、同路径重建旧 ID 失效测试。
- 新增 E2E：稿件台切书刷新正文、指挥台保留区块、命令面板切项目、置顶/最近打开、筛选空态、后台运行标识、1024 宽度布局。
- 真实 Electron 新增第二本书创建 → 切换器进入 → 切回 → 删除。
- 测试基线：**551 个 Vitest / 70 文件**；**60 个 Chromium E2E**（47 交互 + 13 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.82% / 分支 89.05% / 函数 97.37% / 行 96.96%。

## [0.1.12] - 2026-12-07

### Added

- **开书创作档案**：新增作者笔名、作品标签、目标读者、更新节奏、一句话 premise、核心卖点、主线目标、对标作品、创作禁忌、叙事视角、补充说明；写入 `project.meta_json` 并随项目复制。
- **项目详情创作档案**：设置页“项目与预算”新增创作档案面板，可回读作者、标签、受众、POV、主线、对标、禁忌、补充说明。
- **蓝图输入增强**：创作档案参与蓝图提示的目标读者、叙事视角、标签、对标作品、创作禁忌与补充说明；指挥台重生成蓝图自动复用。
- **数据库迁移 v2**：新增 `0002_project_meta.sql`，`project` 表增加 `meta_json`；旧库自动升级，旧项目行默认空档案。

### Changed

- **开书向导布局**：从 720px 单列限制改为整宽双栏工作台；左侧分区表单，右侧实时项目预览，适配主舞台并保留页面边距。
- **步骤重排**：基础信息 → 故事定位 → 文风层（G-A）→ 蓝图偏好 → 预算与确认；上一步/下一步移到页头常驻。
- **字段布局**：书名/作者/题材/平台/受众/节奏双列，标签与目录整行；故事定位与蓝图偏好使用双列网格。

### Tests

- 新增项目创作档案落库、去重、字段收敛、详情回读与复制继承测试。
- 新增数据库 v2 迁移测试：`user_version=2`、`meta_json` 列存在。
- 新增蓝图提示测试：目标读者、POV、标签、对标、禁忌、补充说明进入提示。
- 新增 E2E：开书面板铺满主舞台、双栏布局、作者/前提实时预览。
- 测试基线：**548 个 Vitest / 69 文件**；**53 个 Chromium E2E**（41 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.89% / 分支 89.09% / 函数 97.36% / 行 96.96%。

## [0.1.11] - 2026-12-07

### Changed

- **插件页面统一入口**：侧边栏不再把每个 `stage.views` 贡献点渲染为独立菜单，改为固定「插件视图」入口；插件页内保留“已注册视图”导航，所有插件页面从这里进入。
- **插件页空态**：当前项目没有可用插件视图时显示专用空态，而不是误报“视图已下线”。
- **入口高亮**：任意插件页面（含 `/p/:projectId/plugin/:pluginId/:viewId` 旧深链）都会点亮固定「插件视图」菜单。
- **命令面板**：新增“打开插件视图”，与侧边栏入口一致。

### Removed

- **侧边栏插件菜单**：不再渲染 `stage.views` 动态一级入口，也不再渲染 `sidebar.sections` 插槽。插件页面统一走 `stage.views` + 固定「插件视图」。
- 插件清单格式与权限模型不变；已有 `stage.views` 插件无需修改。

### Tests

- 更新侧边栏/插件视图测试：固定入口、页内导航切换、插件禁用后的下线态、风格切换后的页内导航同步。
- 测试基线：**545 个 Vitest / 69 文件**；**52 个 Chromium E2E**（40 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.97% / 分支 89.10% / 函数 97.43% / 行 97.03%。

## [0.1.10] - 2026-12-07

### Changed

- **模型设置四区重构**：连接与认证、角色与模型、请求与容错、模型目录；Provider 预设、认证头、请求策略、角色上限与能力覆盖各自分区。
- **认证与请求扩展**：`auth` 支持 Bearer / api-key / x-api-key / none / custom；`headers` 支持自定义请求头；本地 Ollama / LM Studio / vLLM 可无 Key 使用；新增 `request` 超时与重试策略。
- **请求韧性层**：Provider 统一执行连接/响应头超时、指数退避、429 Retry-After 与瞬时错误重试；流式正文不因请求超时被截断。
- **测试连接不保存**：`llm.test(request?)` / `llm.probe(request?)` 接受当前草稿配置与临时 Key，测试不写设置；返回目录、非流式、流式三段耗时。
- **模型能力覆盖**：`LlmModelOverride` 可补全任意模型的上下文、输出、思考、工具、JSON、推理强度与价格；优先于实时目录/本地模型表。
- **无认证端点**：`auth.scheme = none` 时无需 API Key，`llm.status.configured` 为 true；夜航与开书向导使用模型配置状态而不是密钥状态。

### Fixed

- **模型请求永久悬挂**：此前 Provider fetch 没有超时与重试；网络抖动、429、5xx 会直接让生成停住。现在按策略重试并给出明确错误。
- **测试连接副作用**：旧“测试连接/刷新目录”会先保存全部设置（包括项目预算与外观）；现在只测试当前草稿，不落盘。
- **网关认证不兼容**：Azure `api-key`、自建 `x-api-key`、无认证本地端点此前无法配置；现在通过认证方式 + 头名/前缀覆盖。
- **模型能力不可补全**：目录缺少元数据的本地/自定义模型此前只能使用 64K/8K 保守默认；现在可在设置页覆盖。
- **测试结果不可诊断**：连接失败只显示一条错误；现在区分目录、非流式与流式阶段及耗时。

### Tests

- 新增 Provider 韧性测试：5xx 重试、401 不重试、429 Retry-After、超时、网络错误、外部中止、响应体取消失败、自定义认证与无认证。
- 新增 LLM 配置测试：认证/请求头/请求策略/模型覆盖 round-trip、非法头与重复覆盖拒绝、模型覆盖合并、无 Key 配置判定。
- 新增 Chromium E2E：模型设置四区、预设卡片、测试连接三段结果、本地无认证预设、能力覆盖弹窗。
- 测试基线：**545 个 Vitest / 69 文件**；**51 个 Chromium E2E**（39 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.97% / 分支 89.10% / 函数 97.43% / 行 97.03%。

## [0.1.9] - 2026-12-07

### Changed

- **阶段产物绑定正文快照**：P6/P7/P8/P9 提交前校验 `review.subjectHash` 与当前正文；P5 修订后旧 P4 评审不能继续推进，错误直接要求重新评审 P4。
- **P7 账本 delta 绑定正文**：`ledger/chNNN.delta.yaml` 写入 `subjectHash`，`gateArtifacts` 使用 delta 自身 hash；旧正文的账本产物无法通过 P7。
- **幂等提交绑定正文 hash**：`submitStage` 的 `idemKey` caller 加入正文 hash；正文变化后重放同一 key 不会返回旧门控回执。
- **取消状态独立**：新增 `cancelled` 阶段状态，协作式中止与强制中止不再误报 `passed` / `failed`，并继续触发页面失效刷新。
- **阶段事件全量失效**：P2/P6/P7 也触发数据刷新；pipeline scope 扩展到正文、大纲、世界书、成本与轨迹，夜航中页面实时更新。
- **插件崩溃实时上报**：`InkKernel` / `PluginLoader` / `SandboxRuntime` 新增 `onPluginStatus`；崩溃或致命错误会更新插件台状态、写入 `crash` 审计并广播刷新。
- **沙箱权限 RPC 超时**：权限请求 15 秒超时；插件卸载时拒绝所有挂起请求，避免工具调用永久悬挂。
- **插件包边界**：市场 `localPath` 必须位于允许根目录内；插件包解压后总大小限制 200MB。

### Fixed

- **P5 无改动仍消耗轮次**：逐段接受后正文未变化时，不写 revision、不增加修订轮次、不推进 P5。
- **沙箱 stdout 背压**：持续消费子进程 stdout，插件大量日志不再填满管道导致沙箱卡死。
- **风格切换主题残留**：项目风格变化后重新应用主题令牌，不再保留上一个项目的颜色。
- **风格直达页误报下线**：直达非当前风格页时渲染真实视图并提示“当前项目风格不匹配”，不再显示“视图已下线”。

### Tests

- 新增阶段测试：P5 修订后旧评审拒绝进入 P6/P7、P7 旧 delta 被拒、无改动修订不消耗轮次、幂等提交绑定正文 hash。
- 新增沙箱测试：stdout 背压不卡死、权限 RPC 超时/卸载拒绝、崩溃状态回调。
- 新增 Chromium E2E：直达非当前风格页的不匹配提示、切换风格后的主题/侧边栏/目标区间同步、取消事件按“已中止”展示。
- 测试基线：**530 个 Vitest / 68 文件**；**50 个 Chromium E2E**（38 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 95.94% / 分支 89.07% / 函数 97.41% / 行 97.00%。

## [0.1.8] - 2026-12-07

### Changed

- **8 个风格包全部成为内置插件**：新增热血玄幻、甜宠言情、古风雅致、都市现实、硬科幻、武侠古典、轻喜日常 7 个插件；每个插件都注册自己的质量列、逐章风格页与主题令牌，冷硬悬疑插件同步精简为只声明 `stylePack`。
- **风格包单一真相源**：新增 `WorkspaceService.styleProfile()` / `styleTargets()`，运行时从 `resources/styles/<id>.yaml` 读取目标区间；新增 `style.profile` IPC 与渲染 API；`STYLE_TARGETS` 仅作为无资源场景回退。
- **风格插件互斥展示**：`contributionAppliesToStyle()` 统一过滤侧边栏、质量列与主题令牌；只有当前项目 `stylePack` 对应的风格插件可见，直接打开其它风格页会提示不匹配。
- **风格页数据来源**：`StyleProfileView` 从运行时画像读取 6 项目标与容差，不再由插件复制指标。
- **内置插件目录**：正式内置插件从 3 个增至 10 个（2 个核心 + 8 个风格包），`resources/plugin-registry.json` 同步 10 条。

### Fixed

- **稿件台实时正文回归**：流程运行中 `useDataRefresh` 不再因 `generating` / `sync.isBusy` 直接跳过；P3 初稿、P5 修订落盘后会立即刷新当前章正文，不再等流程结束或阻断。
- **P5 广播缺失**：主进程阶段完成广播补齐 `P5`，修订文本可实时到达稿件台。
- **风格目标漂移**：运行时 YAML、核心检测回退、插件 UI 不再各维护一份指标；修改 `resources/styles/*.yaml` 会影响实际 PG-14/R-S 判定。
- **风格插件主题串色**：8 个风格主题按项目 `stylePack` 只应用一个，不再由最后注册的插件覆盖全局。

### Tests

- 新增 `tests/engine/style-profile.spec.ts`：8 个 YAML 画像加载、R-S 映射、运行时目标覆盖回退值。
- 新增 `tests/renderer/plugins.spec.ts`：风格包贡献点按项目风格互斥。
- 新增内置插件测试：8 个风格插件都注册质量列、风格页与主题，容差来自清单。
- 新增 Chromium E2E：8 个风格插件卡片、当前风格页侧边栏、P3 落盘后稿件台实时正文。
- 测试基线：**524 个 Vitest / 68 文件**；**47 个 Chromium E2E**（35 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 96.04% / 分支 89.16% / 函数 97.48% / 行 97.12%。

## [0.1.7] - 2026-12-07

### Fixed

- **插件写权限绕过**：`fs.write` 不再只检查字符串前缀。`$project/**`、`**/*`、`foo/chapters/**`、`{chapters,ledger}/**` 等能匹配正文/账本目录的 glob 现在都会被拒绝；`$project/outline/**` 等正常范围保持可用。
- **幂等键串项目**：`submitStage` 的 `idemKey` 缓存现在校验 caller 是否为 `pipeline.submit:<projectId>:<stage>:<chapterNo>`；不同项目、阶段或章号使用同一个键时不会复用旧门控回执。
- **自动保存重复 revision**：正文内容与磁盘文件完全相同时，`saveDraft` 直接返回，不再重复写文件、追加 `revision`，也不会把已进入 P4+ 的章节无故退回 P3。
- **沙箱早退等待**：插件在 `ready` 前以退出码 0 结束此前会空等启动超时；现在任何退出码都立即标记 failed。
- **示例权限**：两个导出器示例从 `$project/**` 写权限收敛为 `$project/exports/**`，与新写保护规则一致。

### Tests

- 新增权限测试：宽泛写 glob、路径段变体、导出目录与插件目录的正反例。
- 新增流水线测试：相同正文重复保存不追加 revision、不回退阶段；`idemKey` caller 包含项目 ID。
- 新增沙箱测试：`ready` 前 `process.exit(0)` 在 2 秒内失败。
- 测试基线：**520 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 96.06% / 分支 89.18% / 函数 97.47% / 行 97.14%。

## [0.1.6] - 2026-12-07

### Fixed

- **插件沙箱崩溃残留**：沙箱退出或发送 `fatal` 时，立即移除该插件注册的工具、门控、Agent、阶段与 UI 贡献点，并拒绝所有挂起调用；不再留下指向死进程的幽灵工具，也不用等 5 秒调用超时。
- **贡献点注册竞态**：沙箱子进程在 `ready` 后、贡献点注册前退出时，宿主拒绝注册并回收运行时，避免注册到已死进程。
- **插件门控损坏数据**：`externalGates` 的 `rules` 非数组、规则为空、`platforms` / `flags` 类型错误时只产生 `INK_RULEPACK_INVALID` advisory，不再让整次门控求值抛异常，避免第三方插件数据拖垮主链。
- **阶段写入竞态**：蓝图生成纳入统一“章节操作空闲”检查；章节阶段运行期间禁止自动保存草稿，避免自动保存与评审/修订/归档读取的正文快照互相覆盖。
- **归档完整性**：归档前重新计算磁盘正文 hash，并与数据库索引、评审 `subjectHash` 双重比对；外部手改正文但未保存/重评时拒绝归档，不再依赖旧索引 hash。
- **草稿半写**：正文章节保存改为临时文件 + rename；自动保存崩溃不会留下半章文件。
- **恢复失败不可见**：`recoverAll` 恢复异常会把 `state/recovery.json` 落盘，UI 可展示人工复核横幅，而不是只写启动日志。
- **沙箱卸载延迟**：子进程已退出或已断开时，`dispose()` 不再空等 5 秒退出事件；崩溃插件重载/禁用更快。

### Tests

- 新增沙箱测试：运行中崩溃后贡献点清零、旧工具调用立即拒绝、注册前退出保护；`fatal` 消息拒绝挂起调用；未授权 UI / stderr 不阻塞启动。
- 新增插件门控损坏数据形状测试；归档前外部改动正文被拒绝；恢复失败落盘断言。
- 测试基线：**518 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个（22 张页面基线）；覆盖率语句 96.05% / 分支 89.15% / 函数 97.47% / 行 97.13%。

## [0.1.5] - 2026-12-07

### Changed

- **网文门控包 0.2.0**：按 `plugin.yaml` 的 `config.defaults.platforms` 生成平台作用域，支持 `extraWords` 安全转义追加；门控规则新增 `platforms` 过滤，非目标平台自动跳过；质量列与一级视图展示平台范围、配置来源与额外词数；平台合规页从只看 R-X-01 扩展为 R-X-01..09，并列出逐码命中数。
- **连续性审计 0.2.0**：新增 `stage.views` 连续性仪表盘，按章展示 R-C-01..12、SEM-01..05 与 PG-06 命中、锁定设定清单、活跃/逾期伏笔；Agent 预算由插件清单 `maxCallsPerChapter` / `maxTokensPerChapter` / `temperature` 驱动，不再写死。
- **冷硬悬疑风格包 0.2.0**：新增质量台“风格偏差”列与 `stage.views` 风格仪表盘，展示 R-S-01..08 逐章偏差、6 项目标区间、风格包 ID 与容差；主题令牌保持不变。
- **内置插件版本**：三个内置插件统一升至 `0.2.0`，`resources/plugin-registry.json` 同步；`package.json` 与 `plugin.yaml` 版本由 `check:contract` 强制一致。
- **插件清单配置真正生效**：主进程装载沙箱插件时传入 `manifest.config.defaults`；此前内置插件的 `config` 只存在于 YAML，沙箱永远拿到 `undefined`。
- **权限最小化**：移除网文包未使用的 `fs.read`、连续性审计未使用的 `db.read`、风格包未使用的 `fs.read`；安装时不再触发无意义授权。
- **类型与契约**：`tsconfig.json` 纳入 `plugins/**/*.ts`，内置插件源码进入类型检查；`check:contract` 增加版本一致性校验。

### Fixed

- **平台门控误作用**：插件声明式门控新增 `platforms` 作用域；未声明时保持全平台，声明后只在匹配项目平台求值。
- **内置插件“只注册不工作”**：连续性审计与风格包此前只有静态质量列/页签，现在有真实逐章数据页；网文包的平台范围与额外词表也不再是死配置。
- **插件配置死字段**：移除网文包与连续性审计中与实际逻辑不一致的旧默认值（`minScore/stylePack/strict`、`everyNChapters/strictCross`），改为当前实现真正消费的字段。

### Tests

- 新增 `tests/plugins/builtins.spec.ts`：验证网文包平台作用域/词表转义/配置来源、连续性 Agent 预算、风格包目标区间与容差。
- 新增插件门控平台作用域单测与 ReDoS 防护回归。
- 新增 Chromium E2E：连续性审计页、风格页；平台合规页增加平台范围与配置来源断言；插件详情权限收敛为 UI 插槽。
- Electron 页面基线增至 **22 张**，新增连续性审计页与风格页截图；禁用网文包时断言其它内置插件贡献点仍保留。
- 测试基线：**514 个 Vitest / 66 文件**；**45 个 Chromium E2E**（33 交互 + 12 视觉）；真实 Electron 4 个；覆盖率语句 96.14% / 分支 89.22% / 函数 97.38% / 行 97.18%。

## [0.1.4] - 2026-12-07

### Changed

- **插件台升级为生态工作台**：新增健康摘要（运行中 / 装载失败 / 已禁用 / 同名副本 / 市场更新）、已安装搜索与来源筛选、市场搜索与分类筛选、“仅看可安装 / 可更新”、刷新市场、更新按钮与校验状态。
- **权限与贡献点可读化**：插件详情从原始 JSON 升级为作者 / 许可证 / 分类 / 宿主版本 / 校验状态 / 权限中文解释 / 贡献点清单；原始 JSON 保留在折叠区。
- **插件市场元数据**：市场索引支持 `category`、`tags`、`homepage`、`repository`、`changelog`、`featured`、`downloads`、`publishedAt`；内置目录补齐三类插件说明。
- **插件清单元数据**：`plugin.yaml` 新增可选 `description` / `category` / `tags` / `homepage` / `repository`，用于插件台展示；不改变既有必填字段与权限模型。
- **版本**：`0.1.4` 补丁版本，聚焦插件核心与生态运营；数据 schema、规则包版本与项目格式未变化。

### Fixed

- **升级后仍执行旧版本**：同一 id 的插件升级安装后，运行时现在会检测版本变化并卸载重载；同版本重装也会强制重载，不再需要重启应用。
- **同名覆盖不回退**：agent / stage 贡献点改为覆盖栈；覆盖者被禁用或卸载后，自动回退到前一个仍存活的贡献点，而不是直接删除整个条目。
- **多版本目录选错**：同一插件存在多个 `id@version` 目录时，插件台与运行时按 semver 选最高版本；安装成功后清理旧版本目录，避免降级误选。
- **安装非原子**：安装改为先复制到 `.staging` 并再次校验 checksum，再原子 rename 到目标目录；同版本覆盖时旧目录先备份，失败自动恢复；启动时清理 staging 并恢复中断安装的备份。
- **市场安装后 SDK 无法执行**：安装到用户目录的插件会把 TypeScript 版 SDK 复制进 `node_modules`，Node 24 类型剥离拒绝执行；SDK 现在提供纯 JS 运行时入口，`exports` 对运行时指向 JS、对类型检查指向 TS，真实市场安装后插件可 `active` 装载。
- **市场索引卡死**：市场索引请求增加 5 秒超时，超时后回退内置官方目录；插件包下载增加 30 秒超时与 50MB 上限。
- **插件门控 ReDoS**：插件声明式门控拒绝超过 500 字符或包含嵌套量词 / 交替组量词的正则，发现时以 `INK_RULEPACK_INVALID` advisory 跳过，避免第三方规则冻结主进程。
- **旧视图链接串页**：插件页 `viewId` 必须精确匹配；插件被禁用、视图未注册或链接拼错时显示“视图已下线”，不再回退到第一个 `stage.views` 页面。
- **生命周期审计语义**：运行时装载失败记录为 `load-failed`，新增 `reload` 动作；插件台可对失败插件直接重载，无需重启应用。

### Tests

- 新增 Chromium E2E：插件市场搜索/分类/更新、插件详情权限解释、插件重载日志、旧视图链接下线态。
- Electron 工作流新增 `plugins.reload` 断言：重载后插件仍 `active`，`stage.views` 贡献点恢复。
- 新增单测：版本比较、覆盖栈回退、市场元数据与超时、清单元数据、插件门控 ReDoS 防护、`plugins.reload` IPC 校验。
- 重新生成 Chromium 与 Electron 截图基线，覆盖插件台、插件详情与侧栏版本号变化。
- 测试基线：**510 个 Vitest / 65 文件**；**43 个 Chromium E2E**（31 交互 + 12 视觉）；真实 Electron 4 个；覆盖率语句 96.14% / 分支 89.21% / 函数 97.38% / 行 97.18%。

## [0.1.3] - 2026-12-07

### Fixed

- **插件禁用后入口残留**：插件启停事件现在会强制刷新贡献点；如果此时已有旧请求在飞，会等旧请求结束后再拉一次，避免复用“禁用前”的侧边栏快照。
- **插件页面下线兜底**：插件被禁用、卸载或未装载时，`stage.views` 一级页面显示“视图已下线”，明确说明入口已移除，并提供“返回指挥台 / 打开插件台”；不再渲染半空的插件视图。
- **渲染侧竞态**：`pluginStore.refresh()` 增加 `force` 与排队刷新，插件台启停、`ink:plugins:*` 数据广播、侧边栏贡献点刷新不再互相吞掉。

### Tests

- 新增 Chromium E2E：禁用插件后侧边栏入口消失、直达旧链接显示“视图已下线”。
- Electron 工作流新增断言：插件禁用时 `quality.column` 与 `stage.views` 贡献点均为 0，重新启用后恢复。
- 测试基线：505 个 Vitest / 65 文件；39 个 Chromium E2E（27 交互 + 12 视觉）；真实 Electron 4 个；覆盖率语句 96.10% / 分支 89.27% / 函数 97.09% / 行 97.11%。

## [0.1.2] - 2026-12-07

### Changed

- **设置页布局重做**：从密集的自适应卡片墙改为“左侧分区导航 + 右侧分区内容”。新增模型与密钥、项目与预算、外观与扩展、数据与诊断四个分区；模型面板改为双列字段布局，上下文/输出上限、思考与模型能力表占满整行，设置项不再被挤成高低不一的窄卡片。
- **平台合规视图升级**：原先只展示插件声明键值的占位页，改为真实逐章仪表盘。展示最近 60 章的 `XG-webnovel-platform` 检查结果、命中章节/条数、R-X-01 平台禁词、章节状态与评分，并提供“打开稿件台”入口；同时说明它与质量台“平台合规”列、投稿包 SC-07 的区别。
- **菜单命名**：插件贡献的一级视图从“平台合规视图”改为“平台合规”，描述明确为网文平台禁词与 P3/P5 适用范围。

### Fixed

- 修复设置页模型面板在宽屏下只占一列、多个短面板被拉出大量空白的问题。
- 修复设置页在 1024 / 1440 / 1920 下缺少统一分区导航、长页面难以定位的问题。
- 修复平台合规页只显示 `gate/appliesTo/severity` 原始键值、无法看到真实章节命中与处理入口的问题。

### Tests

- 新增设置页分区导航 E2E、平台合规视图逐章结果 E2E；Chromium E2E 从 36 增至 38。
- 重新生成设置页 Chromium 与 Electron 截图基线。
- 测试基线：505 个 Vitest / 65 文件；38 个 Chromium E2E；真实 Electron 4 个；覆盖率语句 96.10% / 分支 89.27% / 函数 97.09% / 行 97.11%。

## [0.1.1] - 2026-12-07

### Changed

- **正文零 Markdown 标签**：章节正文不再允许出现 Markdown 标记；生成、修订与导入统一经过 `sanitizeGeneratedMarkdown`，标题、强调、列表、引用、代码、链接、图片、表格、HTML 与分割线全部降级为纯文本，仅保留系统生成的单行章节标题 `# 第N章 标题`。
- **转场统一为 `……`**：Markdown 分割线 `***` / `---` / `___` / `* * *` 在清洗时转成单独一行 `……`；提示词要求模型只用 `……` 转场；PG-03 与 R-P-02 识别 `……`，旧稿分割线仍可识别但会被 R-F-01 标记为 Markdown 残留。
- **导入稿清洗**：`importChapters` 对导入正文执行同一套清洗，旧 Markdown 稿导入后不会把 `**`、`***`、`##`、列表、引用、链接、表格等带进新项目。
- **R-F-01 扩展**：机检从强调/列表/代码围栏扩展到标题、引用、有序列表、链接、图片、表格与 `***`/`---`/`___` 分割线；系统章节标题行不误报。
- **版本**：`0.1.1` 补丁版本，聚焦正文格式纪律，不改变数据 schema 与规则包版本。
- **测试基线**：505 个 Vitest / 65 文件；36 个 Chromium E2E；真实 Electron 4 个；覆盖率语句 96.10% / 分支 89.27% / 函数 97.09% / 行 97.11%。

### Fixed

- 修复模型把 Markdown 分割线当转场导致正文残留 Markdown 的问题。
- 修复导入既有 Markdown 稿时正文标签未清洗的问题。
- 修复 `v0.1.0` Release 说明中的 Linux 资产名笔误（`x86_64.AppImage` / `amd64.deb`）。

## [0.1.0] - 2026-12-07

### Changed

- 版本基线保持 **0.1.0**；本版为第一个正式发行版，tag、GitHub Release 与三平台安装包由 CI 统一发布。

### Fixed

- **实时数据总线**：新增 `ink:data:changed` 广播与渲染层 scope 失效刷新，修复“正在写第 7 章，侧栏/指挥台/质量台分别显示 4/5/6 章”的跨页面快照不一致；书架、项目详情、质量行、章卡、设定集、成本、轨迹、检查点、插件与设置统一在写操作后刷新，阶段运行中 5 秒兜底轮询。
- **P0–P9 实时阶段反馈**：新增 `ink:pipeline:progress` 结构化事件（阶段、`running/passed/failed`、自动修订尝试序号），驱动顶部全局状态条、单章流水线灯带、页脚阶段轨与稿件台活动面板；补齐 `P5 → P6`、`P5 → P3` 迁移，修订后可正常进入 P6。
- **运行中章节优先**：底部栏/门控灯带不再取当前路由的旧章，而是优先取正在生成的章节；稿件台在当前章归档、下一章开写时自动跟随，存在未保存正文时不强制跳转。
- **自动修订轮数可配**：新增 `autoReviseRounds`（0–5），整章生成与夜航按“轮数 + 1 次尝试”执行；人工 P5 修订仍保留 3 轮硬上限。新增夜航轮数单测。
- **可选无人值守**：新增 `unattendedMode`，开启后自动通过 G-B 蓝图确认与 G-C 归档抽查；默认关闭，闸门失败仍会停止，不会无限重试。
- **全局写锁**：整章生成、人工阶段、夜航、蓝图运行期间，所有写 IPC 统一锁定并返回 `INK_PIPE_ALREADY_RUNNING`；稿件台正文只读、阶段按钮禁用，标准操作区置灰，只放行中止按钮。人工阶段模型调用接入流式活动事件，不再显示“正文 0 字 / 思考 0 字”。
- **机检误报修复**：场景分隔同时接受 `***` 与 Markdown `---`；已销毁物品被“没有/不见/已销毁”等否定句提及时不再触发 R-C-07 复活误报。
- **摘要卡结构容错**：真实模型偶发把 `handoff` 嵌进 `summary`，导致 P8 明明生成了完整摘要却被判“缺 summary/handoff”；解析器现在只在结构可安全还原时把嵌套 `handoff` 提升到顶层，并在摘要提示词中明确 `handoff` 必须与 `summary` 同级，不补造任何缺失字段。
- **夜航门控修复回路**：PG-03 场景分隔同时接受 `***`、`---`、`___` 与 `* * *`；自动修订上下文现在注入上一轮确定性门控阻断（如“场景数不足 2”），不再只带评审 issue；夜航暂停会写明章号、分数与阻断数，不再显示 `unknown`；夜航跨章预算改为整夜上限，第 2 章不再被第 1 章已花成本挤爆，预占失败也会留下可读原因。
- **INV-TX 追溯语义**：八类账本聚合文件与 `state/ledger.yaml` 会被后续章节合法更新，归档追溯不再把当前文件 hash 与历史 manifest 直接比较；章节正文、章卡、评审、机检、摘要、交接与账本 delta 等不可变产物仍逐文件校验，事务 staging/readback 阶段保持逐文件校验。
- **渲染层事件健壮性**：模型活动、数据变更与阶段进度监听增加空值保护；夜航期间稿件台不再调用 `outline.plan` 写通道，避免被全局写锁拒绝后产生空 pageerror。
- **质量台评分趋势重做**：纵轴改为围绕真实分数动态取值，不再把 110–125 分挤在 0–150 坐标顶部；新增纵轴刻度、章节横轴、实际门槛虚线及标签、图例、图注与数据点悬停提示；趋势面板改为全宽。
- **协作式中止**：单章生成第一次点中止只登记请求，当前 P 阶段完成并落盘后在阶段边界停止；再次点击才强制中止。全局状态条与稿件台都提供中止入口；P9 归档开始后允许完成，避免半归档。
- **价格统一人民币**：模型价格、设置页与成本栏统一为人民币元/百万 tokens；DeepSeek 采用官方 2026-12 高峰价（flash 入 2 / 出 8 / 命中 0.04，v4-pro 入 9 / 出 27 / 命中 0.30，闲时减半），Provider 目录美元价按 1 USD = 7.2 CNY 折算；成本计算现在会使用缓存命中 token 与命中价。
- **插件包收敛**：应用只打包并加载 `plugins/` 下 3 个正式内置插件；20 个开发示例与 3 个市场示例移出运行/打包路径（市场示例移至 `examples/market-plugins/`），避免插件台被示例插件淹没。
- **动态输出预算与推理预算修复**：`computeModelBudget` 按阶段与产物规模计算可见输出（正文按目标字数、章卡按章数、评审/语义/摘要按正文长度、账本按实体数），并按 `reasoning_effort` 给推理地板（max=48K、xhigh=20K、high/default=12K、low=6K、minimal=4K）；总预算受模型 393,216 与 Agent 硬上限双重约束。修复 thinking=max 把 4,000/6,000 token 全部耗在推理上导致正文为空的阻断；Drafter/Outliner/Reviewer/Continuity/Showrunner/Worldsmith 硬上限同步放大，插件 `ink-agent-continuity` 不再用旧的 6,000 覆盖内置 48,000。
- **成本守卫后置**：模型调用前不再用 `max_tokens` 的保守预估值提前拦截，只在项目/操作预算**实际花超**或 Agent 本章 token 硬上限已用尽时阻断；真实流程优先，成本只做兜底。Agent YAML 的 `budget.maxTokensPerChapter` 现在由主链按实际 `tokens_out` 执行。
- **P5/P6 修订闭环**：修订任务书补齐标题、字数、`***` 场景分隔、段落上限、章卡钩子/节拍、锁定事实，并把 P6 语义失败项（含原文引文）带入下一轮修订；新增语义修复回归，第 3 章从 P6 阻断修复到 P8 定稿归档。
- **连续性误报修复**：R-C-03 只对 30 字以内、无句读的具体 locked 事实做逐字核对；长身份反转/设定说明交给语义校验，避免真实蓝图生成后 P6 永久假阳性。
- **全模块系统测试补全**：真实 `deepseek-v4-pro`（1M / 384K、stream、thinking、effort=max）全新项目完成蓝图 → 6 章卡 → 3 章归档（自动 / 夜航 / 人工含语义修复）；163 项断言覆盖 6 种导出、导入、bundle 恢复、回滚重归档、插件安装切换卸载、轨迹回放、10 个 UI 页面；44 次真实模型调用、118,454 输入 + 409,071 输出 tokens、成本 201 分、0 失败 run；渲染器控制台 0 错误。
- **项目复制与阶段 API**：复制项目现在同时复制 `plans/` 并重建章卡索引，副本不再丢失章卡；`pipeline.rollback` 返回新阶段与更新时间，和 `transition` 保持一致；新增 `INKCUBE_AUTOMATION=1` 自动化确认框，系统测试可真实走完插件权限/卸载。
- **真实 DeepSeek 项目链路修复**：真实 Key 下 2 章从开书蓝图 → P1 世界规则 → P3 初稿 → P4 评审 → P6 语义 → P7 账本 → P8 摘要 → P9 归档全流程跑通，16 个 run 的 `INV-TRACE` / `INV-SEQ` / `INV-TX` 全部通过，bundle 还原与 CLI 导出通过。
- **生成质量修复**：章卡目标字数改为跟随项目设置，初稿输出预算按目标字数收紧；提示词补齐硬字数、段落、场景、Markdown/标点/乱码约束；正文清理覆盖代码围栏、强调符、二级标题、列表、行尾双空格分段、`...`/`--` 与零宽字符。
- **机检与评分修复**：机检接入章卡、账本与上一章上下文，修复钩子/目标/节拍误报；机检维度 0 分不再被当作未评；PG-15 与跨阶段门控报告去重；评审阅读证明不可定位时用正文原段接地，issue 锚点不可定位时丢弃锚点而不是阻断整章。
- **连续性与账本修复**：R-C-05 只在精确时间且同章同人异地点时阻断，R-C-06 只比较可解析的数字/ISO 时间；第一人称主导章节不再误判 R-L-11 视角跳变；冲突词表补齐“不能/不敢/禁止”等常见阻力表达；伏笔状态回退按当前状态幂等处理，避免模型增量抽取把 `advanced` 写回 `planted`；世界规则不再把整段 detail 自动写成 `locked`。
- **模型输出健壮性**：新增 JSON 收尾解析，容忍尾逗号、截断数组/对象与未闭合字符串，避免单次模型输出格式抖动中止整条链路；语义检查失败引文无法定位时保留结论并丢弃不可核验证据，不再直接崩溃。
- **真实主链 projectId 解析修复**：成本守卫、轨迹写入与账本读取现在同时接受项目根目录和 `projectId`，修复真实模型第一次调用就把 UUID 当成目录并抛 `INK_PROJECT_NOT_FOUND` 的阻断问题；新增 Electron 本地兼容模型 P0–P9 生成归档回归。
- **阶段与门控快照一致性**：正文保存会清空旧评分/阻断并把阶段退回 P3；整章生成在每个阶段写入 `pipeline_state` 与 `gate_result`；归档事务统一标记 `done`，质量台/稿件台/阶段轨不再各自显示不同状态。
- **亮色主题与字号修复**：Naive UI 主题令牌跟随亮/暗模式与字号实时重建；正文基准字号接入 `--ink-font-scale`；系统 `prefers-reduced-motion` 始终生效；主题色 meta 同步切换。
- **导入与上下文修复**：导入稿的「第一章 / 第1章 / 楔子 / 番外」统一规范为机检认可的章节标题；摘要卡超预算裁剪兼容 `jsonBlock` 代码围栏，真实链路不再静默跳过字段裁剪。
- **长章与账本修复**：长文本 diff 自动退化到段落级，避免 5 万字章节阻塞渲染；八类账本写入 `ledger/*.yaml` 与 `state/ledger.yaml` 镜像；时间线增量按章/时间/摘要幂等，账本条目更新记录实际章节。
- **页面链路补全**：深链进入项目页前先加载书架并选中项目；命令面板支持方向键/回车；插件安装取消不再误报成功；示例插件在非开发模式明确禁用；生产模型调用会使用内置 Agent YAML 与插件注册同名的温度/输出上限；稿件台切换章节前先落盘上一章，避免 800ms 防抖保存串章。
- **插件沙箱环境收敛**：子进程只继承运行必需的环境变量，不再把宿主 `process.env` 中的 API Key / 代理凭据整体暴露给第三方插件。
- **弹框布局修复**：所有 `NModal` 卡片增加统一的上下安全边距与视口内最大高度；超高内容改为卡片内容区内部滚动，修复平台投稿包、蓝图编辑等弹框顶底贴边、内容被裁切的问题；Electron 页面测试新增弹框安全边距断言。

### Added

- **品牌与文档**：重写 README，加入 SVG 横幅、徽章、8 个能力图标与 6 张真实 Electron 界面截图；生成「墨方 / InkCube」应用图标（矢量源 + PNG/ICO/ICNS），接入 electron-builder、BrowserWindow、Linux 桌面入口与渲染进程 favicon。
- **真实工作台全链路补全**：书架排序/筛选/复制项目/删除回收区/示例项目《雾港档案》/真实 `createdAt` 与状态；项目详情、项目预算/门槛/字数设置；同一项目锁陈旧恢复；启动扫描 journal 并对 `partial` 写 `state/recovery.json` 与 UI 复核横幅。
- **真实导入 / 导出 / 投稿包入口**：书架选择 `.txt/.md` 预览章节边界并可新建或导入现有项目；Markdown / TXT / DOCX / EPUB 3 / `.inkproject` / 13 项投稿包全部可从 UI 真实导出；导出写入项目 `exports/` 并可打开所在目录。
- **真实稿件台**：标题/章卡 beats/目标字数/章节状态读取真实数据；issue 来自最新 `gate_result` 或 `review.yaml`，带锚点定位、豁免理由与机检/自评信息；历史 revision 可查看、载入或恢复；归档章后端强制只读，重开走 G-D 原因；拒绝 P5 建议写入审计理由；修订 3 轮硬闸；自动保存尊重设置。
- **真实门控与评分**：机检 5 维覆盖模型自评并写 `machine_score`；PG-08 读取真实修订轮次/前次分数；门控按规则书绑定阶段；单条豁免写 `state/exemptions.yaml`；`idemKey` 10 分钟过期；G-A 风格确认落 `state/style-gate.yaml`；G-B/G-C 硬闸保持。
- **真实轨迹**：每次模型调用写 `run` + `system/user/assistant/error`；阶段提交写 `gate`、归档写 `tx`；回放/分叉真实重发模型请求并生成新 runId；轨迹台可校验 INV-TRACE / INV-SEQ、查看完整 payload、导出 run 报告与诊断包。
- **八类账本 UI**：设定集展示实体、伏笔、时间线、势力、能力、物品、称谓、禁忌；实体可编辑，账本对账可逐章扫描。
- **真实质量台**：15 维雷达、最近 20 章趋势、全书均分、排序/筛选、自评/机检列、自评背离与“过线仍有阻断”异常章、当前章 issue、审稿报告与 13 项投稿包。
- **真实设置**：Provider/Key/预算/门槛/G-C/主题/字号/减少动效/语言/插件源/开发模式/备份保留份数持久化到 `settings.json`；切换开发模式重启插件运行时。
- **夜航修正**：从下一未完成章开始；项目剩余预算硬闸；自动修订最多 3 次；归档后同步 `pipeline_state=done`。
- **IPC 与打包**：全部 IPC 通道在主进程用 zod 校验（`INK_IPC_INVALID` / `INK_IPC_FORBIDDEN_CHANNEL`）；迁移目录支持 env / 打包 `resources/migrations`；electron-builder 补打包 `migrations/`。
- **上下文装配 v2**：`assembleContext` 按 brief → 章卡 → 上一章摘要/交接 → 世界规则 → 账本切片 → 原文引用装配，整块裁剪并写 `context_meta.v2`；轨迹台展示 included/dropped 块与回源文件；生成初稿时真实注入上一章摘要与账本，不再只看章卡。
- **G-B 蓝图就地编辑**：新增蓝图 detail/save IPC；指挥台可编辑人物、世界规则、卷结构、伏笔与 logline，保存后 digest 更新并重新等待确认；“保留修改重生成”会把已改条目作为不可改写约束交给模型，并合并新增条目。
- **账本人工纠正**：伏笔状态机强制 planted → advanced → paid，未回收可 abandoned，paid 必须填回收章；八类账本均可补录/纠正，写 `state/ledger-audit.jsonl` 与 `revision(kind=patch)`，稿件台历史版本不混入账本 patch。
- **模型能力与预算守卫**：设置页展示模型上下文/输出/工具/JSON/thinking/价格并支持真实 `/models` 探测；新增单章、每日、夜航预算上限与 `pause/warn` 策略；模型调用按实际已花预算与本章 Agent 实际 `tokens_out` 硬上限阻断，不再用 `max_tokens` 保守预估提前打断流程；打包携带 `config/` 模型价格表。
- **模型目录动态化**：四类 Provider 的可用模型统一来自实时 `GET /models`；OpenCode Go 解析 `limit`/`cost`/`reasoning.effort`，DeepSeek 解析 `context_window`/`max_output_tokens`/`effort.supported_levels`，Anthropic 解析 `max_input_tokens`/`max_tokens`/`capabilities.effort`/`thinking` 并自动翻页；目录缺字段才回退 `models.yaml`，本地配置只作为上下文/输出上限。设置页模型 ID 支持从目录联想，reasoning effort 选项按当前模型能力收窄，请求前再次裁剪。
- **DeepSeek 官方真实链路**：用真实 Key 验证 `deepseek-flash` / `deepseek-v4-pro` 的 OpenAI Chat、OpenAI Responses、Anthropic Messages 流式/非流式、思考开关与 low/high/max effort；真实目录为 1,048,576 上下文 / 393,216 输出。修复 OpenAI Chat 连 DeepSeek 时 `max_completion_tokens` 被忽略（可选 `max_tokens`）、Anthropic Base `/anthropic` 下模型目录 404（自动回退根 `/models`），并映射 Anthropic `output_tokens_details.thinking_tokens`。
- **第三方兼容与上限配置**：模型目录默认请求 `{baseUrl}/models`，404/405 时逐级去掉 `/v1`、`/anthropic`、`/openai` 等后缀回退父路径与根目录；设置页可显式填写模型目录 URL。OpenAI Chat 输出上限字段可选 `auto`/`max_tokens`/`max_completion_tokens`。执笔/评审模型可分别覆盖上下文与最大输出，覆盖值应用到 `assembleContext`、`max_tokens`/`max_output_tokens`、测试连接与轨迹回放，保存前校验 `maxOutput ≤ context`。
- **导出与视觉**：Markdown/DOCX 可选目录；Naive UI 全局中文 locale；真实 Electron 新增蓝图编辑、伏笔状态、账本纠正、模型能力表 4 张截图。
- **统一桌面布局规范**：改用与组件库兼容的 `@unocss/reset/tailwind-compat.css`，移除按钮背景覆盖补丁；主舞台统一使用 `--ink-layout-gutter`（24/20/16px）与 `scrollbar-gutter: stable both-edges`，页面不再各写 `max-width`；所有 `auto-fill` 栅格使用 `minmax(min(100%, Npx), 1fr)`；底栏固定 92px 并支持 1080/900 两档堆叠；路由切换自动回顶。Electron 主链路在 1024 / 1440 / 1920 三种宽度逐页断言文档、主舞台、页面、底栏无横向/纵向溢出，且左右至少 16px、底栏至少 8px 安全边距。
- **链路真实性整改**：修复 `pipelineArchive` IPC 校验把第 2 个 `chapterNo` 判为非法导致指挥台“归档并结束”不可用；归档/恢复事务补齐章节、`archive_digest`、`revision` 与 `pipeline_state=done`；文件 readback 移到 DB 提交前，DB readback 放入同一事务；备份覆盖 `summary/handoff/reviews/ledger/plans/checks` 等全部受影响目录，partial 回滚后清理 staging。
- **全流程生成补全**：单章生成与夜航在桌面端开启 P6 语义 5 项、P7 模型抽取账本 delta、P8 定稿摘要/交接并写 `reviews/chNNN.final.yaml`；P3/P4 或 P6 未通过时不再继续写账本；插件声明式 `XG-*` 门控进入真实求值。
- **项目包恢复 / 密钥 / 导入**：书架新增 `.inkproject` 恢复入口，恢复后自动注册书架；设置页与夜航面板共用当前 Provider 密钥引用，清除 Key 同时删除新旧引用；导入既有稿到已有项目时追加到最后一章之后，不再覆盖旧稿。
- **编辑与长任务**：章节/夜航/蓝图支持真实中止；离开稿件台前立即 flush 自动保存；URL 中的项目 ID 会同步到当前项目，避免直接打开深链时显示错误项目；章卡表可编辑完整字数区间；命令面板新增命令、章节与实体跳转。
- **插件 UI 插槽全量落地**：16 个白名单插槽全部接入渲染路径（标题栏、侧栏、主舞台插件页、抽屉卡片/页签、底槽、设置、书架角标、指挥台卡片、稿件台右栏/编辑器、质量列、轨迹详情、主题令牌）；新增声明式贡献点 `description/kind/data`；官方插件真实注册平台合规列与视图、连续性审计页签、冷硬悬疑主题令牌；插件清单 `kind` 与 UI 槽权限在沙箱侧强制校验；插件台展示工具/智能体/门控/阶段注册表与同名覆盖关系；启停插件后渲染侧立即刷新贡献点。
- **引擎真实性加固**：`INV-TX` 现在会读取 committed journal manifest 并逐文件校验磁盘 hash；归档事务把 P7 delta、P8 摘要/终稿、review/check/plan 一并 staging/backup/readback；崩溃回滚同步把 `pipeline_state` 复位到 P3；归档保留按 mtime 修剪；P1 世界规则使用独立产物门控；PG-02 校验题材/平台/风格枚举；P6 语义项强制 SEM-01..05 唯一；P8/P9 归档前复核 P4 质量门槛；`style-gate.yaml` 的 strict 真正驱动 PG-14 升 blocking；P7 生成稿记录 modelScores 供自评/机检背离检测。
- **数据安全与设置**：新建项目拒绝非空目录；数据库 `user_version` 高于代码时拒绝打开；目标章数不得低于已有最大章号；新增“校验并压缩数据库”IPC 与 UI；每日首次启动自动 `VACUUM INTO` 备份（按项目 ID 区分、保留 7 份）；全部数据导出包含插件状态/授权/审计。
- **导入与交互补全**：Markdown `# 第N章` 标题可切分，导入字数改用统一 `countChars`；放弃伏笔强制 ≥10 字理由；开书向导新增 8 个灵感骰子与风格严格模式；书籍导入可选题材/平台/风格包；夜航按目标章数截断并回传异常原因；全局快捷键补齐提交/评审/夜航；轨迹台支持从被裁剪块回源到正文/设定/章卡。
- **系统测试补全**：新增 9 个 headless CLI 全命令链路测试（version / rules / schema / count / lint / 四种导出 / import 预览与追加落盘 / report / bundle / restore / submission / 失败路径 / 非法用法）；新增 IPC 通道完整性契约检查；新增真实 Electron 端到端测试（开书向导、编辑器自动保存、IPC 工作流、插件启停、备份 / 诊断 / 全量导出、恢复 / 删除、单实例锁）。修复 `.inkproject` 还原沿用旧项目 ID 导致同一书架 ID 冲突、按 ID 操作误命中或误删原项目的问题；还原时同步换发所有表的 `project_id` 并校验外键。
- **测试基线**：503 个 Vitest / 65 文件；36 个 Chromium E2E（24 交互 + 12 视觉）；真实 Electron 4 个测试（20 张 1280×900 页面基线 + IPC 主链路 + 本地兼容模型 P0–P9 生成归档 + 3 种宽度 × 10 页布局断言 + 开书/编辑/恢复全流程）；覆盖率语句 96.16% / 分支 89.37% / 函数 97.08% / 行 97.18%。
- **Provider 接口补齐**：四类 Provider 全部支持 SSE 流式与非流式聚合；DeepSeek Chat/Responses 区分 `thinking.type`、`reasoning_effort`、`reasoning.effort` 与 `max_tokens`/`max_output_tokens`；OpenAI Chat/Responses 分别使用 `reasoning_effort`/`reasoning.effort` 与 `max_completion_tokens`；Anthropic 支持 adaptive / manual budget thinking、`output_config.effort` 与 `thinking_delta`；OpenCode 三种 family 透传对应字段。流式解析覆盖 OpenAI Chat、OpenAI Responses 语义事件、Anthropic Messages SSE 与 `[DONE]`/错误帧/usage 聚合；推理内容写入轨迹 assistant 事件。设置页新增流式开关、思考模式、reasoning effort、Anthropic thinking budget/display；“测试连接”会真实发送最小非流式与流式补全。DeepSeek 默认模型更新为 `deepseek-flash` / `deepseek-v4-pro`。真实 Agnes 网关实测矩阵见 `docs/provider-compatibility.md`。
- **测试基线（历史）**：基线从 410 个 Vitest / 26 个 Chromium E2E 增长到本轮 422 / 27；历史覆盖率记录见上方最新一条。

- **M2 工作台数据层**：`WorkspaceService` 书架/打开/章节读写/质量/归档/轨迹；主进程 IPC 全部接真实 SQLite 与文件；章卡表读写 `plans/`，设定集读写 `ledger_entity`（实体只增不删）。
- **流水线提交**：`pipelineSubmit` 接真实章节号、项目字数/质量阈值、评审产物与摘要/交接；`idemKey` 去重，`gate_result` + `pipeline_state` 落库，P4 提交不再硬编码第 1 章。
- **阶段迁移**：`transitionStage` 校验合法边、回滚/重开必填 reason，同步 `pipeline_state` 与章节状态。
- **归档硬闸**：`archiveChapter` 必须通过 P9 门控；空章、缺摘要/交接、低分一律拒绝写 `done`。
- **E2E / 视觉回归**：Playwright 1.65.2 + Chromium，静态服务真实构建产物，注入 IPC mock；26 个 E2E（14 交互 + 12 视觉，覆盖书架导入、投稿包、历史版本/豁免、命令面板、保存、生成、P5–P8、对账、插件日志、蓝图编辑、伏笔状态机与账本纠错等），11 张截图基线；CI 独立 Visual job 上传截图与 trace。
- **真实 Electron 全页面链路**：真实 SQLite 种子项目 + 真实 IPC；覆盖书架/指挥台/稿件台/章卡/设定/质量/轨迹/插件/设置/开书 10 个页面 + 命令面板 + 世界对账 + 插件详情 + 历史版本 + 投稿包 + 蓝图编辑 + 伏笔状态 + 账本纠正 + 模型能力表共 20 张真实窗口截图基线；另断言项目列表、章节、revision、快照、实体、对账、伏笔、章卡、质量、轨迹、pipeline brief/submit、check、checkpoint、插件运行时、导入、复制/删除项目、导出、蓝图保存、账本纠正、模型能力与检索等真实调用。
- **P0–P2 生成链**：`BlueprintPipeline` 一次生成全书蓝图、人物/势力/世界规则与连续章卡；落盘 `outline/blueprint.yaml`、`plans/`、`ledger_entity`，章节推进 P2；指挥台可触发。
- **单章生成**：稿件台“生成这一章”复用已有章卡，执行 P3–P9（初稿/评审/摘要/门控/归档），支持一次自动修订；真实模型调用并回写 review/state。
- **P5/P6/P7/P8 人工阶段**：按 review issues 修订、P6 一致性校验、模型抽取账本 delta 并事务写入实体/物品/伏笔/时间线/势力/能力/称谓，按键落 `ledger/chNNN.delta.yaml`；P8 生成摘要卡与交接并跑 P9 门控归档。
- **P5 建议模式**：修订先返回建议，按 Markdown 段落做 LCS diff，逐段勾选接受或全部拒绝；接受后一次写入草稿并推进 P5，拒绝不改正文。
- **G-C 归档抽查**：项目级 `checkpoint-settings.yaml` 配置开关与间隔（默认每 10 章）；归档后自动挂起，指挥台可查看该章摘要卡、交接、账本计数与最近门控，再带备注一键通过；未通过前禁止提交门控、迁移、归档与继续夜航。
- **锁定字段与自动保存**：`locked_json` 按眼睛 / 年龄 / 身份归类后参与 R-C-03；正文自动保存为 800ms 防抖、失焦立即保存、连续输入最长 2s 落盘。
- **P4 独立评审**：稿件台可单独对当前稿调用评审模型，写 `reviews/chNNN.review.yaml` 并跑 P4 门控，不必整章重生成。
- **P1 世界规则与 P6 语义校验**：P1 生成 `plans/chNNN.world.yaml`；P6 可对正文做 5 项语义连续性检查，注入八类账本快照，写 `checks/chNNN.check.yaml`；SEM-01..05 必须唯一，失败项引文必须能在正文定位，失败项以 `SEM-*` 阻断 PG-06。
- **任务书 digest 与 G-A/G-B**：提交阶段门控必须携带当前 `briefTemplate + rulepackVersion + stylePack + projectSeed` 的 digest，不匹配返回 `INK_BRIEF_STALE`；开书第 3 步必须确认并锁定风格包（G-A），蓝图生成后必须接受后才允许 P1/P2 提交（G-B）。
- **revision 命名快照**：稿件台版本下拉读取不可变 `revision` 历史，任意版本可另存到 `snapshots/`，快照不参与门控。
- **P0–P9 人工编排板**：指挥台按章读取 `pipeline_state`，显示动态阶段轨、阻断数与评分；支持逐阶段提交门控、合法迁移、跨阶段回退（必填原因）和 P9 归档，归档后状态落 `done`。
- **账本对账与冲突检测**：`submitStage` 注入八类账本快照，P6 起真实触发 R-C-01..12；设定集可逐章扫描连续性冲突，并在实体卡显示“冲突 ×N”。
- **稿件台实体联动**：按本章正文匹配账本实体名称与别称，在右侧栏显示“本章涉及实体”。
- **指挥台伏笔看板**：读取 `ledger_foreshadow`，实时统计未回收伏笔与逾期数量。
- **插件生态 M4+**：本地 / 市场安装改为 G-E 逐项权限授权，权限升级重新询问；支持卸载已安装插件、生命周期日志（安装/启停/卸载/拒绝）、来源与同名覆盖提示；插件台“权限详情 / 查看日志”接真实数据。
- **插件运行时**：主进程通过 Cordis 沙箱装载启用插件，注册 gate/agent/tool/stage/ui 贡献点；`--unsafe-dev` / `INKCUBE_UNSAFE_DEV=1` 加载示例插件并监听目录热重载；安装包携带 `plugins/`、`examples/plugins/`、SDK 与 `runner.js`（asar.unpacked）。
- **多 Provider**：新增 OpenAI-compatible（Chat Completions / Responses）、Anthropic-compatible（Messages API 2026-10-21，默认不发 temperature）、OpenCode Inference（OpenAI / Responses / Anthropic 三种接口族，自动携带 `x-opencode-session` 稳定会话头）；设置页可配 Base URL、模型、Key 并测试连接。
- **市场扩充**：官方市场新增 3 个社区插件（视角守卫、对话节奏、势力关系提醒），市场索引共 6 条可直接安装。
- **E2E 扩展**：25 个 Playwright 测试，新增蓝图生成、单章生成、P5/P6/P7/P8 阶段按钮、P4→P6 人工推进、账本对账、插件详情/日志、书架导入预览、投稿包与历史版本交互。
- **轨迹报告**：`trace.report` 导出 run 元数据 + 完整事件表，轨迹台可下载 Markdown。
- **Electron 冒烟**：Playwright `_electron` 启动真实主进程/preload/窗口，校验 `window.ink.app.info()` 并输出真实窗口截图；CI 独立 Linux job 重建 native ABI 后运行。
- **修复打包运行**：主进程改为把 `@inkcube/*` workspace 包打进 bundle，preload 改为 sandbox 兼容的 CJS `.cjs`；真实 Electron 冒烟验证 `window.ink` 桥可用。
- **修复原生 SQLite 打包**：`better-sqlite3` 改为 Electron 外置依赖，构建 bundle 不再内联原生模块；`.node` 与 `runner.js` 从 asar 解包，真实页面测试验证安装后能读取项目库。
- **真实窗口截图**：Electron 冒烟用 `webContents.capturePage()` 输出截图；CI 安装中文字体，侧栏版本号改为读取 `app.info()`，不再写死。
- **安装包冒烟**：`electron-builder --dir` 产出 `linux-unpacked`，CI 直接启动打包产物并输出 `packaged-smoke.png`，验证 asar、依赖与 native 模块。
- **AppImage / deb 安装级 E2E**：CI 构建 AppImage 与 deb；启动 AppImage，安装 deb 后启动已安装应用、截图，再卸载并确认包已移除。
- **macOS / Windows 安装级 E2E**：CI 构建 DMG 与 NSIS；挂载 DMG 复制 `.app` 到 `/Applications` 后启动、截图、移除；静默安装 NSIS 后启动已安装程序、截图，再静默卸载并确认可执行文件已删。
- **稿件台**：Tiptap 3 + `@tiptap/markdown` Markdown 存储、800ms 防抖自动保存、字符级 diff（红删绿增）。
- **开书向导**：目录选择、真实 `project.create`、8 个根条目落盘。
- **质量台 / 轨迹台**：真实章节质量行、`reviews/chNNN.review.yaml` 15 维雷达、run 列表、事件流、回放/分叉。
- **插件台**：读取 20 个示例插件清单；启用/禁用状态真实切换。
- **门控灯带**：提交评审后按 GateReport 实时更新 15 条门控状态。
- **设置页**：模型/预算/自动保存/夜航开关 localStorage 持久化。
- **稿件锚点**：issue 引文实时解析，正文变更后显示“锚点失效”。
- **M3 核心**：`CostService` reserve/settle + cost_ledger 预算硬闸；Agent 工具调用循环、`allowedTools` 白名单、参数 schema 校验、缺失/异常回灌、子代理 dispatch；`NightRunService` 章数/预算/质量下限/自动修订/异常暂停。
- **导出与 CLI**：Markdown / TXT / DOCX / EPUB 3（含 nav、NCX、spine、XML 转义）；`inkcube export <项目目录>` 读取 SQLite + `chapters/*.md` 真实导出；章节标题自动去重。
- **M3 夜航闭环**：`NightChapterPipeline` 章卡 → 初稿 → 评审 → 摘要/交接 → P9 门控 → 归档；不通过不归档；`NightRunService` 章数/预算/质量下限/自动修订/异常挂起；夜航控制台、进度、日报；日报写入 `state/nightrun-*.json`；DeepSeek 密钥写入系统钥匙串。
- **M4 数据管理**：项目级 `VACUUM INTO` 备份（保留 5 份）；`.inkproject` 整项目打包/原子还原（文件 + DB 快照 + manifest）；全部数据 zip；诊断包（版本/插件/完整性/事件元数据，脱敏无正文）；CLI `bundle` / `restore`。
- **M4 投稿包**：13 项 SC-01..13 自查（machine 硬门槛 + 加权 19 分 / 通过线 16），平台章节命名、简介、标签、更新节奏、AI 声明、自查 Markdown；CLI `inkcube submission`。
- **M4 插件安装**：本地目录 / `.inkpkg` zip、入口 checksum 校验、敏感权限确认、安装目录隔离；启用状态持久化到 `plugins.json`。
- **M4 插件市场**：`plugins.inkcube.app/index/v1.json` 索引（`INKCUBE_PLUGIN_REGISTRY` 可换源），JSON 校验、tar/zip checksum、远端下载安装；索引不可达时回退内置官方目录，插件台可直接安装。
- **M4 既有稿导入**：`.txt/.md` 按“第N章 / 楔子 / 序章 / 尾声 / 后记 / 番外”切分预览；`--commit` 落盘为 P3，`revision.actor = human:import`，写 `state/import.json` 与 `ledger/import-pending.yaml` 待复核。
- **M4 统一检索**：正文 / 设定 / 账本 / 摘要跨目录检索，中文 bigram 近似、片段高亮、来源与路径；Ctrl+K 命令面板实时搜索并跳转章节。
- **QA-04 审稿报告**：逐章得分 / A-B-C / 阻断项、未解决 issue、伏笔逾期、结论；`inkcube report` 与质量台“导出审稿报告”。

## [0.3.0] - 2026-12-03

### Added

- **67 条机检码检测器**：R-F / R-L / R-P / R-C / R-X / R-S 全组实现，逐码夹具 67 条。
- **15 条门控求值器**：PG-01…PG-15，D5 一次返回全部失败项；**15 × 4 = 60 条门控夹具**。
- **15 维评分**：5 个机检维度 R-W-08/10/13/14/15 完整算法，与模型分合成总分/A/B/C。
- **七步归档事务**：staging → validate → backup → pending(journal.jsonl fsync) → rename+DB → readback → committed；`archive_digest` 幂等；complete/untouched/partial 崩溃恢复。
- **轨迹服务**：append-only `run_event`、INV-TRACE 请求重建、INV-SEQ 序列校验、replay/fork。
- **工具链统一**：TypeScript 6.0.3，移除 TS6 兼容-wrapper 与 `@typescript/typescript6`。
- **数据层**：新增 `plugin_audit`、`archive_digest`，共 **26 张表 / 5 个显式索引**。

## [0.2.0] - 2026-12-03

### Added

- **M0 插件内核**：`plugin.yaml` 全字段校验、10 种 kind、semver engines、权限编译、路径/网络/DB/密钥守卫、`plugin_audit` 审计、`inkcube.yml` + patch + profiles 配置层、Cordis 生命周期。
- **独立沙箱进程**：`child_process` 沙箱、权限 RPC、工具调用代理、崩溃隔离、5s 卸载超时、连续 3 次失败禁用。
- **20 个示例插件**：覆盖 10 个 kind，20 × 3 轮装卸零残留。
- **项目服务**：FR-PRJ-01/02 创建 8 个根条目、SQLite 落库、单实例锁。
- **模型与密钥**：`models.yaml` 能力表/角色映射、`SecretService`、`EncryptedFileKeychain` + Electron safeStorage 加密落盘。
- **质量门**：覆盖率 85% per-file；CI 增加 Linux/macOS/Windows 测试矩阵、三平台构建、覆盖率门禁与报告上传。

### Planned

- M1：10 阶段状态机、15 门控、15 维评分、七步归档事务、轨迹不变量。
- M2：五区工作台完整交互、稿件台锚点与 diff、质量台、轨迹台。
- M3：8 角色 Agent Runtime、子代理、夜航、预算守卫。
- M4：插件市场、官方插件 10 个、EPUB/DOCX 导出。

## [0.1.0-alpha] - 2026-12-03

### Added

- 四册规范基线（需求 / 设计 / 架构 / 规则）与跨册一致性修正（C.0 R18–R24）。
- pnpm monorepo 骨架：`apps/desktop`、`apps/cli`、12 个 `packages/*`、`plugins/*`、`resources/*`、`migrations/*`、`tests/*`。
- 领域纯函数：`countChars`、10 阶段迁移表、15 维 150 分评分算术。
- 规则层：67 条机检码注册表（29 blocking / 38 advisory）、基础 lint 与门控报告结构。
- 数据层：24 张表 + 4 个显式索引的 SQLite 迁移与内存库校验。
- 桌面壳：Electron 主进程 / preload 白名单 / Vue 3 五区工作台 / 10 条路由 / 门控灯带。
- 插件 SDK、3 个官方示例插件、8 个 agent YAML、8 个风格包、10 份阶段任务书。
- 工程化：ESLint、Prettier、Vitest、TypeScript 三端类型检查、文档/迁移/契约/规模检查脚本、GitHub Actions CI、MIT 许可证。

### Notes

- SQLite 驱动使用 `better-sqlite3@13.2.0`；Electron 运行时需先执行 `pnpm rebuild:electron` 重建原生 ABI（单测/CI 使用 Node ABI）。
- `pnpm dev` 需要 Electron 二进制；CI 使用 `--ignore-scripts` 时只做类型检查与单测。

[Unreleased]: https://github.com/ThzxxArt/InkCube/compare/v0.1.50...HEAD
[0.1.50]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.50
[0.1.49]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.49
[0.1.48]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.48
[0.1.47]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.47
[0.1.46]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.46
[0.1.45]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.45
[0.1.44]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.44
[0.1.43]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.43
[0.1.42]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.42
[0.1.41]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.41
[0.1.40]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.40
[0.1.39]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.39
[0.1.38]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.38
[0.1.37]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.37
[0.1.36]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.36
[0.1.35]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.35
[0.1.34]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.34
[0.1.33]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.33
[0.1.32]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.32
[0.1.31]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.31
[0.1.30]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.30
[0.1.29]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.29
[0.1.28]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.28
[0.1.27]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.27
[0.1.26]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.26
[0.1.25]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.25
[0.1.24]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.24
[0.1.23]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.23
[0.1.22]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.22
[0.1.21]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.21
[0.1.20]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.20
[0.1.19]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.19
[0.1.18]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.18
[0.1.17]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.17
[0.1.16]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.16
[0.1.15]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.15
[0.1.14]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.14
[0.1.13]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.13
[0.1.12]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.12
[0.1.11]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.11
[0.1.10]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.10
[0.1.9]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.9
[0.1.8]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.8
[0.1.7]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.7
[0.1.6]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.6
[0.1.5]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.5
[0.1.4]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.4
[0.1.3]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.3
[0.1.2]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.2
[0.1.1]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.1
[0.1.0]: https://github.com/ThzxxArt/InkCube/releases/tag/v0.1.0
[0.1.0-alpha]: https://github.com/ThzxxArt/InkCube/commits/main

