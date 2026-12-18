# InkCube 文档导航

> 文档基线：**v1.1.1** ｜ 最近修订：**2026-12-18** ｜ 状态：规范基线 + 9 条已批准偏离 + 2 条已关闭，与 0.1.70 实现对齐

## 先读哪一本

| 顺序 | 文档 | 回答什么问题 | 主要读者 |
| --- | --- | --- | --- |
| 1 | [需求书](./InkCube-需求书.md) | 做什么、做到什么程度算完成、按什么顺序做 | 产品、测试、项目管理 |
| 2 | [设计书](./InkCube-设计书.md) | 给谁用、长什么样、怎么用 | 产品、交互、前端 |
| 3 | [架构书](./InkCube-架构书.md) | 系统边界、进程、服务契约、数据层、安全 | 架构、后端、Electron、插件开发 |
| 4 | [规则书](./InkCube-规则书.md) | 怎么判定、判定不过怎么办（唯一判定权威） | 全体工程、测试、规则包作者 |

## 效力顺序

冲突时：

```text
《规则书》 > 《架构书》 > 《设计书》
```

《需求书》只引用前三册，不重定义规范细节。任何代码、文档、提示词与规则书冲突，以规则书为准。

## 一句话结构

```text
设计书定体验 → 架构书定实现 → 规则书定裁决 → 需求书定验收
```

## 关键数字速查

| 项 | 数值 |
| --- | --- |
| 流水线 | 10 阶段 P0–P9；主链 **P4 → P6 → P7 → P8 → P9**，P5 是修订回路；P5 修订后先重新评审 P4，P6–P9 手动迁移与提交统一守卫 |
| 阶段守卫 | P4 评审必须绑定当前正文 `subjectHash` 且 P4/P5 门控通过；P7 校验账本 delta 与 P7 门控；P9 校验 P8 定稿与 P8 门控；缺失快照不再跳过 |
| 账本 delta | 解析期校验 7 类 op 必填字段/枚举；`timeline.add` 必须含非空 `storyTime`/`summary`；一次定向修复，失败不写账本 |
| 伏笔 | `planted/advanced → paid/abandoned` 单向状态机；`plannedPayoff` 绝对计划回收章（缺省埋设章+30章）；P2–P8 `foreshadow_focus` 显式注入本章到期/已逾期/已回收清单；P8 摘要/交接按 FS 编号独立 token 点名并校验；P7 账本 delta 编号统一大写 |
| 人工闸门 | 5 个：G-A 风格、G-B 蓝图、G-C 归档、G-D 重开、G-E 插件权限；G-C 抽查弹框字段化展示摘要卡与格式化交接 JSON，指挥台/单章流水线/夜航共用；夜航遇 G-C 立即挂起，人工通过后可继续剩余章 |
| 门控 | 15 条 PG-01…PG-15 + 可扩展 XG；夹具 15 × 4 = 60 |
| 评分 | 15 维 / 150 分（A 90 / B 45 / C 15）；机检 5 维 29 分 |
| 规则码 | 67 条（R-F 12 / R-L 14 / R-P 12 / R-C 12 / R-X 9 / R-S 8）；blocking 26；R-S 由 P4 评审 |
| 规则包版本 | **1.1.1**（R-X-01/02 降为 advisory，平台合规交由编辑复核；N-25 反文青病加深，新增 N-37 反 AI 腔 / N-38 生活毛边；R-L-13 改结构模式） |
| 投稿自查 | 13 项 SC-01…SC-13；权重满分 19，通过线 16 |
| 风格包 | 8 个 + `none`；每个包含定性文风说明 + 参考指标 |
| 错误码 | 44 个 / 19 个 DOMAIN |
| 账本 | 8 本 |
| 数据表 | 26 张表 + 5 个显式索引（8 张账本表） |
| 归档事务 | 七步：staging → validate → backup → pending → rename → readback → committed |
| UI 插槽 | 16 个（规则书 §12.4 为唯一权威） |
| 智能体 | 8 角色（执笔/评审/连续性/归档/章卡/世界观/总编/人物）+ humanizer 定点精修提示角色（复用 drafter 模型配置，不新增 YAML/工具权限） |
| 去 AI 味精修 | humanizer 提示角色 + 最多 12 条逐字 search/replace 修改对；稿件台逐条确认 / CLI `polish`；数字/专名/格式/相邻重复确定性守卫；只改表达层、不改门控与规则包 `1.1.1` |
| 应用更新 | 应用内更新中心（非原生弹框）+ Release Notes 双模式安全渲染（Markdown / GitHub Atom HTML 白名单）：标题/引用/表格/列表/任务项/代码块/行内格式/安全链接，脚本与危险属性过滤、图片不加载外链；发布资产信息 + 下载进度/安装时机；Windows NSIS / Linux AppImage 自动更新，macOS / deb / 源码手动下载 |
| Headless 入口 | `inkcube init` / `generate`；与桌面同一 P0–P9 / 门控 / 账本；支持 DeepSeek / OpenAI / Anthropic / OpenCode、流式、非流式、思考与 effort |
| 需求规模 | 100 FR（M 89 / S 11）、42 NFR、7 DR、15 AC、16 条工程 ADR |

## 治理

- **变更记录**：规则书附录 C.0 记录 v1.0.0 编制期修订（R1–R28）。
- **ADR**：[docs/adr](./adr/) 记录不可逆工程决策（当前 16 条）；架构书 §18 另列 10 条产品级 ADR，编号体系独立。新增决策请复制 `0001` 的格式。
- **偏离**：任何偏离规范的行为必须记入 [deviations.md](./deviations.md)，写明理由、影响与回滚方案。
- **发布后**：一旦打 tag 或交付，规则书任何阈值/级别/阻断集合变更必须升 `rulepackVersion`，不得再援引编制期豁免。

## 相关入口

- 与实现不一致的行为：[deviations.md](./deviations.md)
- 版本发布说明：[release/](./release/)
- 仓库首页：[../README.md](../README.md)
- 第三方插件开发与 GitHub 发布：[plugin-publishing.md](./plugin-publishing.md)
- Provider 真实接口实测：[provider-compatibility.md](./provider-compatibility.md)
- 去 AI 味调研与落地映射：[de-ai-writing-research.md](./de-ai-writing-research.md)
- 贡献指南：[../CONTRIBUTING.md](../CONTRIBUTING.md)
- 安全策略：[../SECURITY.md](../SECURITY.md)
