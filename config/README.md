# 用户配置示例

这些文件是**示例**，不是运行时配置。实际路径：

```text
~/.inkcube/config/
├─ inkcube.yml
├─ inkcube.patch.yml
├─ models.yaml
└─ profiles/
   ├─ author.yml
   ├─ nightrun.yml
   └─ debug.yml
```

规则：

- `inkcube.yml` 是组合根，按行装载插件。
- `inkcube.patch.yml` 按 `id` 覆盖整行 `config`，**替换而非深合并**。
- `models.yaml` 是能力表；设置页“刷新模型目录”的实时探测结果会写入用户数据目录的 `model-capabilities.json`，并覆盖示例值。
- `profiles/` 是作者模式 / 夜航模式 / 调试模式的组合预设。
- 任何配置都必须过插件自己的 `Config` schema；非法配置拒绝启动，不静默兜底。
