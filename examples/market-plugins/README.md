# 市场示例插件（不随应用打包）

这里是从 `plugins/` 移出的市场示例插件，仅用于本地开发、插件市场演示和契约测试。

应用安装包只携带 `plugins/` 下的正式内置插件；`pluginDirectories()` 不再扫描
`examples/`，`electron-builder.yml` 也不再打包本目录。
