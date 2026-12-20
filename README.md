# agy-tuibar

给 **Antigravity CLI (`agy`)** TUI 用的轻量自定义 `statusLine` 插件（零外部依赖、纯 Node.js ESM）。

## 显示内容

宽终端（≥ 68 列）默认 **2 行紧凑布局**（左对齐 `│` 分隔，保留水平进度条，已移除 Vim/交互模式标签）：

- **第 1 行**：Agent 状态 · 模型名 · 上下文进度条（`CTX ━───────`） · **agy 项目名**与 Git 分支（自动从 `conversation_summaries.db` + `~/.gemini/config/projects/*.json` 解析真实项目名，匹配不到时回退目录名） · 会话标题与短 ID
- **第 2 行**：缓存读取量与命中率（`CACHE`） · 套餐等级与水平剩余配额条（`5h` / `wk`） · 预估费用 · 子代理/任务/产物/待确认标记

窄终端（< 68 列）自动切换为单行紧凑模式，并按终端宽度动态裁剪字段，避免折行。

## 快速使用

```bash
# 运行测试
npm test

# 预览不同场景的渲染效果
npm run preview

# 启用到 ~/.gemini/antigravity-cli/settings.json（会自动备份原配置）
npm run install-bar

# 如需保留 agy 自带状态栏并堆叠在下方
node install.mjs --enable --stack

# 临时关闭 / 完全清除
npm run disable-bar
npm run uninstall-bar
```

修改 `settings.json` 后重启 `agy` 或在 TUI 内执行 `/statusline enable` 即可生效。

## 环境变量

- `NO_COLOR=1` 或 `AGY_TUIBAR_COLOR=0`：禁用 ANSI 彩色输出
- `AGY_SETTINGS_PATH`：覆盖默认的 `~/.gemini/antigravity-cli/settings.json` 路径
