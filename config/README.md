# 用户配置示例

这些文件是**示例**，不是运行时配置。桌面应用的实际路径由 Electron `app.getPath('userData')` 决定（例如 Linux `~/.config/InkCube/`、macOS `~/Library/Application Support/InkCube/`、Windows `%APPDATA%\\InkCube\\`；以设置页“打开数据目录”为准）：

```text
<userData>/
├─ settings.json             # 应用设置（主题/预算/自动修订/无人值守）
├─ llm.json                  # Provider、模型、认证、请求策略、模型覆盖
├─ model-capabilities.json   # 实时目录快照（含 .bak）
├─ shelf.json                # 书架索引（含 .bak）
├─ secrets.json              # safeStorage 加密密钥
├─ plugins/                  # 已安装插件（id@version）
├─ plugins.json              # 禁用插件集合
├─ plugin-approvals.json     # G-E 权限授权
├─ plugin-audit.jsonl        # 插件生命周期审计
├─ config/
│  └─ models.yaml            # 可选：用户模型能力表
└─ exports/ diagnostics/
```

规则：

- 桌面启动读取 `settings.json` / `llm.json` / `model-capabilities.json` / `shelf.json`；主文件损坏时回退 `.bak`。
- `config/models.yaml` 是可选能力表；设置页“刷新模型目录”的实时探测结果写入 `model-capabilities.json`，并覆盖示例值。
- `inkcube.yml`、`inkcube.patch.yml` 与 `profiles/` 由 `packages/kernel/src/config.ts` 解析，当前用于内核测试/嵌入式宿主；**桌面 0.1.34 启动尚未加载这套组合根**。
- `inkcube.patch.yml` 按 `id` 覆盖整行 `config`，**替换而非深合并**。
- YAML 组合根、插件清单与内置市场目录必须过对应 schema，非法即拒绝加载；GitHub Release 的 `inkplugin.json` 由市场发现器按 `inkcube/plugin-release@1` 校验。桌面 `settings.json` / `llm.json` 采用“归一化 + `.bak` 回退”，主文件与备份都损坏时才回到安全默认值。
