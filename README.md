# agy-tuibar

给 **Antigravity CLI (`agy`)** TUI 用的轻量自定义 `statusLine` 插件（零外部依赖、纯 Node.js ESM、`>= 18`）。

## 预览效果

```text
# 切到 Gemini 模型
● READY │ Gemini Helium (M) │ CTX  ━━────── 14%  88.3k / 1M │ agy-tuibar ⎇ main │ 会话标题 #d57fa2
CACHE  20.9k (24%)  +4.1k │ Gemini │ 5h ━━━━━━ 99% (4h50m) │ wk ━━━━━━ 100% (6d23h) │ $0.421

# 切到 Claude 模型
● READY │ Claude Opus 5.5 (M) │ CTX  -- │ agy-tuibar ⎇ main │ new session
CACHE  -- │ Claude │ 5h ━━━━━━ 100% │ wk ━━━━━━ 100%
```

## 特性

- **按当前模型自动切换配额与标签**：
  - 切到 **Claude** 模型（`claude` / `anthropic` / `opus` / `sonnet` / `haiku`）时，优先展示 Claude 配额桶，若无则自动匹配 `3p-*`（如 `3p-5h`、`3p-weekly`）共享桶，并把第 2 行徽标切换为 `Claude`。
  - 切到 **Gemini** 模型（`gemini` / `argon` / `helium` / `neon` / `carbon` / `hydrogen`）时，展示 `gemini-*` 配额桶，并把徽标切换为 `Gemini`。
  - 仅在未匹配到已知配额分组时回退显示 `plan_tier`。
  - 同一分组内按剩余比例升序、重置时间升序排列，优先显示最紧迫的配额桶。
- **真实上下文 Token 计算**：直接使用 `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` 统计当前上下文占用（排除 `output_tokens`），不再用 `used_percentage * context_window_size` 反推。
- **真实项目名与 Git 分支**：自动从 `~/.gemini/antigravity-cli/conversation_summaries.db` 与 `~/.gemini/config/projects/*.json` 解析 `agy` 项目名（匹配不到时回退目录名）；直接读取 `.git/HEAD` 获取分支名，不派生子进程。
- **终端宽度自适应**：
  - 宽终端（`≥ 68` 列）：2 行紧凑布局，左对齐 `│` 分隔，带水平进度条（上下文使用率越高越红，剩余配额越低越红）。
  - 窄终端（`< 68` 列）：自动折叠为单行并按可用宽度动态裁剪字段，避免折行。
- **安全兜底**：解析异常或空输入时始终以退出码 `0` 输出 `● READY`，避免触发 `agy` 的连续失败自动禁用。

## 显示字段

| 行 | 内容 |
| --- | --- |
| 第 1 行 | Agent 状态（`READY`/`WORK`/`TOOL`/`REVIEW`/`AUTH`/`INIT`/`ERR`） · 模型名 · 上下文进度条与 Token 数（`CTX`） · 项目名与 Git 分支 · 会话标题与短 ID |
| 第 2 行 | 缓存读取量与命中率（`CACHE`） · 配额分组徽标（`Gemini` / `Claude` / `3P` 或 `plan_tier`） · 剩余配额条与重置倒计时（`5h` / `wk`） · 预估费用 · 状态标记（`CONFIRM` / `SBX` / `>200k` / `S` 子代理 / `T` 任务 / `A` 产物 / `Q` 排队消息） |

## 快速开始

```bash
# 运行单元测试
npm test

# 预览多种终端宽度与负载场景的渲染效果
npm run preview

# 启用到 ~/.gemini/antigravity-cli/settings.json（会自动生成时间戳备份）
npm run install-bar

# 如需保留 agy 自带状态栏并堆叠在下方
node install.mjs --enable --stack

# 临时关闭 / 完全清除配置
npm run disable-bar
npm run uninstall-bar
```

修改 `settings.json` 后重启 `agy` 或在 TUI 内执行 `/statusline enable` 即可生效。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `NO_COLOR=1` 或 `AGY_TUIBAR_COLOR=0` | 禁用 ANSI 彩色输出 |
| `AGY_SETTINGS_PATH` | 覆盖 `install.mjs` 默认操作的 `~/.gemini/antigravity-cli/settings.json` 路径 |

## 许可证

MIT
