# Claude Code 本地路由透传（ccSwitch 跟随）设计

**意图**：让本工具启动的 Claude Code agent 自动跟随 ccSwitch 当前的模型路由——用户在 ccSwitch 里切模型，agent 跟着换。工具不复制、不持久化 ccSwitch 的模型/密钥，只在配置界面「感知」并只读展示当前路由，供用户确认。

**目标**
- `claude-local` 适配器新增一个「跟随本地 Claude Code 路由（ccSwitch）」开关（config 字段，如 `followLocalRouting`）。
- 开关开启时：工具不再注入默认模型（`claude-opus-5-5`），也不注入 `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_MODEL`，让 Claude Code 读它自己的 `~/.claude/settings.json`（ccSwitch 写的那份）。
- 配置界面读 `~/.claude/settings.json` 的 `env`，只读展示「当前路由」摘要（base URL / model / 是否带 auth token），让用户看到 ccSwitch 现在指向哪，但工具不存储这些值。

**非目标**
- 不复刻 ccSwitch 的 provider 预设列表 / 密钥管理。
- 不做一次性快照（B 方案）——用户已选 A。
- 首版只覆盖 `claude-local` 适配器；`codex-local` 等其它本地适配器后续按同样模式追加。

**方法（已确认）**
- 透传跟随（A）。核心机制：`claude-local` 新增 `followLocalRouting` 字段；开启时 `resolveClaudeModel` 返回空串（不落默认模型），且 launch env 不写入任何 `ANTHROPIC_*`。
- 「自动感知」= 只读读取 `~/.claude/settings.json` 的 `env`，在配置 UI 显示当前路由摘要。

**关键实现点 / 待验证**
- 确认 launch env builder 在该模式下不会从 server env 或默认值带入 `ANTHROPIC_*`（需要核对 `execute.ts` / `probe-env.ts` 的 env 组装，保证是「不注入」而非「注入默认」）。
- ccSwitch 路由模式 base URL 是本地代理 `127.0.0.1:15721`，直连模式是各 provider 真实 URL。展示层不做 provider 名推断（易碎），只展示原始 base URL + model + auth 有无。
- ACP 引擎启动时读 `ANTHROPIC_MODEL`，该模式下同样不得注入 model。

**留给实现者**
- 具体字段名、UI 文案、`settings.json` 读取路径与容错（文件不存在 / 无 `env` 块时的展示）。
- 是否在开启开关时顺带「探测一次」当前路由可达性（可选，非必须）。
- 扩展点（本期不做）：列出 ccSwitch 全部可用预设供选择，需要读 ccSwitch 自己的配置存储，较脆。
