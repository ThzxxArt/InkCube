# 市场示例插件（不随应用打包）

这里是从 `plugins/` 移出的市场示例插件，仅用于本地开发、插件市场演示和契约测试。

应用安装包只携带 `plugins/` 下的正式内置插件；`pluginDirectories()` 不再扫描
`examples/`，`electron-builder.yml` 也不再打包本目录。

> 这些示例**不是发布就绪包**：它们没有 `description` / `repository`，也不对应独立
> GitHub 仓库，因此 `pnpm plugin:release` 会拒绝。要发布第三方插件，请复制到独立
> 仓库，按 `docs/plugin-publishing.md` 补齐 `description`、`repository` 与 topic
> `inkcube-plugin` 后再发布 Release。
