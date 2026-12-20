# agy-tuibar

给 **Antigravity CLI (`agy`)** TUI 用的轻量自定义 `statusLine` 插件（零外部依赖、纯 Node.js ESM）。

## 显示内容

宽终端（≥ 68 列）默认 **3 行左右分散布局**（无竖线堆叠，自动按终端宽度两端对齐）：

- **第 1 行**：左：Agent 状态 · Vim 模式 · 交互模式 · 模型名 ｜ 右：当前项目与 Git 分支 · 会话标题与短 ID
- **第 2 行**：左：上下文进度条（`CTX ━━────────`）与 token 比例 ｜ 右：缓存读取量与命中率（`CACHE`，含写入增量 `+Xk`）
- **第 3 行**：左：套餐等级与水平剩余配额条（`5h ━━━━━━── 72% (2h37m)`、`wk ━━━━━━━━ 94% (6d11h)`） ｜ 右：预估费用 · 子代理/任务/产物/待确认标记（无配额和计数时自动隐藏此行）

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
