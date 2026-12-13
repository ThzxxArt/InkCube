# 规范资源

| 目录 | 内容 | 对应规范 |
| --- | --- | --- |
| `agents/` | 8 个内置角色定义 | 架构书 §7.1、需求书 FR-AGT-01 |
| `briefs/` | P0–P9 阶段任务书模板 | 规则书 §13.1 |
| `styles/` | 8 个内置风格包 | 规则书 §8 |
| `rulepacks/` | 主规则包 + 平台扩展 + 词表 | 规则书 §9 |
| `plugin-registry.json` | GitHub 市场不可达时的官方内置目录回退（12 个内置插件） | 架构书 §5.4 |
| `schemas/` | JSON Schema | 架构书 §10 |

约束：

- 任何 YAML 都必须带 `schema` 版本字段。
- 规则包编译期 7 条断言见规则书 §9.2；不通过即 `INK_RULEPACK_INVALID`。
- 风格包开书一次性锁定；`none` 时 PG-14 恒通过。
- 资源文件不直接被 TS import；由 loader 读取并校验。
