# Magpie 90-auto-compact

当 Magpie 实际选中的上游 API 来源匹配星驰、OmniAI、APIKey Casa、ChatflowsAI 四个站点之一时，在 Codex Responses 会话每个上下文窗口达到 90 个助手/工具响应轮次后发送原生自动压缩信号。星驰地址为 `https://api.xingchiapi.com`，不带 `/v1`。压缩请求本身不计入轮次；压缩后从新上下文窗口重新计数。

插件按四个上游 API 来源识别，不依赖模型名称。默认启用，达到 90 轮时报告 `usage.total_tokens = 10000000`，作为 Codex 原生压缩信号。这个数值只是用量信号，不代表实际发送了 1000 万 tokens 的上下文或请求内容。Codex 会在下一个 turn 边界根据自身配置执行原生压缩。

## API 匹配方式

插件在 Magpie 的 `onProvider` 阶段读取 `ctx.provider.origin`，只匹配协议、主机和端口：`https://api.xingchiapi.com`、`https://sub.omniai.cc`、`https://apikey.casa`、`https://ai.chatflowsai.com`。同一 Codex 会话在不同站点的轮数分别记录。若 Magpie 的 provider 插件不提供 `origin`，插件会跳过该请求。

## 安装和配置

在 Magpie 插件页面添加本地项目目录，或在 PowerShell 中运行：

```powershell
magpie plugin add "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95"
```

新版插件身份为 `90-auto-compact`。安装并确认新版工作后，请停用旧的 `magpie-xingchi-90-autocompact`，避免旧插件也发送压缩信号。旧版保存的 `/v1` 星驰地址仍能兼容，新版默认包含四个站点。

```json
{
  "enabled": true,
  "apiUrls": ["https://api.xingchiapi.com", "https://sub.omniai.cc", "https://apikey.casa", "https://ai.chatflowsai.com"],
  "agents": ["codex"],
  "protocols": ["responses"],
  "roundLimit": 90,
  "contextWindowTokens": 1000000,
  "panelPort": 3499
}
```

可选的 Magpie CLI 覆盖命令如下：

```powershell
magpie plugin options "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95" '{"enabled":true,"apiUrls":["https://api.xingchiapi.com","https://sub.omniai.cc","https://apikey.casa","https://ai.chatflowsai.com"],"agents":["codex"],"protocols":["responses"],"roundLimit":90,"contextWindowTokens":1000000,"panelPort":3499}'
```

第 90 轮时，插件将完成回复的 `usage.total_tokens` 报告为 `10000000`。旧版保存的 `contextWindowTokens` / `compactionRatio` 不会降低这个值；请求正文、回复内容以及真实的 `input_tokens`、`output_tokens` 不变。为兼容旧配置，`contextWindowTokens: 0` 仍会关闭信号；其他正数只表示启用，不决定信号值。Codex 会在下一个 turn 边界执行原生压缩。

如果旧的 `magpie-save-xingchi-100` 也已启用，请先关闭它，避免两套插件重复触发压缩。

## 轮次和验证

插件只从当前请求的 `input` 历史计算助手消息和工具调用数量，再加上当前请求。推理条目沿用参考项目的保守校正逻辑。没有跨请求共享计数器，因此 session A 的 50 轮和 session B 的 45 轮不会相加，即使共用一个 API Key、模型名称或窗口 ID 也是如此。压缩后，后续请求携带摘要和缩短后的历史，计数也随历史重新开始。重复发送同一份历史不会增加计数。

## API 会话轮次面板

刷新旁的「清理已删除会话」会清理已删除或无法在本机匹配的旧面板记录（包括一直等待匹配的记录），保留活动和归档会话。扫描或保存失败时保留原记录并提示。每行最右侧的「删除」只移除面板记录，不删除 Codex 会话，也不改变压缩计数。继续该会话并收到成功的星驰响应后，会按该请求携带的当前完整历史轮数重新显示，不从 1 开始；如果期间发生压缩，则显示压缩后的历史轮数。

v0.3.0 的面板按 session 分行，显示站点、名称、ID、最近成功响应的 `轮数 / 90`、压缩信号状态和响应时间。顶部可按四个站点筛选并查看各自会话数。同一会话经不同站点请求时分别记录。支持按名称或 ID 搜索，每 2 秒刷新。

面板只采集本机 Codex 成功完成、且 API 匹配的请求。安装前的请求无法补录。提前压缩后，下一次相应站点的请求成功返回时更新为新的历史轮数。状态「已发出压缩信号」只表示信号已发送，不能据此认定客户端压缩已完成。

删除同步只读检查 `$CODEX_HOME`（默认 `~/.codex`）的 `state_*.sqlite` 会话表、`sessions/` 和 `archived_sessions/` 下的 rollout 文件，以及 Magpie 数据目录的 `trash/sessions/codex/` 回收站清单。在 Codex 数据库移除会话，或在 Magpie 删除会话后，对应行会在面板下一次同步时移除。仅归档会话会保留显示。数据库暂时锁定、读取失败时会提示同步失败并保留原有记录，不把故障误判为删除。其他机器或 WSL 独立目录中的会话需要对应环境中的插件实例。

这里的“90 轮”按助手响应和工具调用累计。如果第 90 轮是工具调用，插件会等调用链结束后，在最终回复发出压缩信号；此时可能已到第 91 轮或更多。它不同于用户消息条数，也不能证明上游站点服务端的计数方式。只有请求携带完整 Responses 历史时才能准确计算轮数；仅使用 `previous_response_id` 或只发增量历史时，无法恢复准确轮数。

可先运行本地测试：

```powershell
npm test
npm run test:panel
npm run pack:check
```

在 Windows 上使用 Magpie `0.1.6133` 已完成隔离配置和四个本地模拟 API 的宿主验证，共 30 项检查。检查覆盖四站的 89/90 轮边界、工具调用延迟信号、会话分站计数、删除后恢复、待匹配记录清理、压缩请求排除和面板鉴权。详见 [验证记录](docs/VERIFICATION.md)。

## 选项

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 安装后默认启用，设为 `false` 可停用 |
| `apiUrls` | 四个内置站点 | 用于匹配上游 API origin；路径不参与匹配 |
| `agents` | `["codex"]` | 默认只匹配 Codex |
| `protocols` | `["responses"]` | 默认只匹配 Responses |
| `roundLimit` | `90` | 每个压缩后上下文窗口的响应轮次阈值 |
| `contextWindowTokens` | `1000000` | 兼容旧配置；设为 `0` 会关闭信号，正数不改变 10000000 的信号值 |
| `compactionRatio` | 旧配置 | 仅为兼容保留，不再改变 10000000 的固定信号值 |
| `compactionPrompt` | Codex 默认压缩提示 | 识别并排除已发出的原生压缩请求 |
| `panelPort` | `3499` | 本机面板服务端口，端口冲突时可调整 |

压缩中间件检查请求历史和完成回复。面板回调仅持久化 API 站点 ID、session ID、名称、rollout 路径、轮数、阈值、信号状态和时间，保存在 Magpie 数据目录的 `xingchi-api-95/progress.json`，最多保留 512 条。它不保存消息正文或 API Key。只读会话目录和数据库用于核对名称及删除状态。页面服务仅监听本机回环地址，并要求临时令牌读取会话列表。

任一站点达到 90 轮时把发给 Codex 的 `usage.total_tokens` 报告为 10000000，并把原值保存在 `usage.x_magpie_context_guard.actual_total_tokens`，输入和输出 token 字段保持上游值。不会实际附加 1000 万 tokens 的上下文。达到阈值的回复若还有工具调用，会推迟到最终回复再发信号。匹配请求还包含 `usage.x_magpie_xingchi_progress` 和站点 ID，供宿主回调读取面板数据。

## GitHub 发布与安装

仓库根目录应包含 `package.json` 和 `src/`。本仓库 slug 仍为 `magpie-xingchi-90-autocompact`，新版在 Magpie 中的插件身份为 `90-auto-compact`。完整的安装和更新命令见 [GitHub 发布指南](docs/PUBLISHING.zh-CN.md)。

代码改编自 [Moonofweisheng/magpie-save-xingchi-100](https://github.com/Moonofweisheng/magpie-save-xingchi-100)，保留 MIT 许可证。中间件结构依据 [Magpie 官方插件文档](https://usemagpie.ai/docs/zh/plugins)，使用 `onProvider`、`onEvent` 和 `onResponse`。宿主中间件使用同步纯 JavaScript，每个请求有自己的 `ctx.state`。

旧的 `magpie-xingchi-90-autocompact` 不会自动变成新身份。安装并验证 `90-auto-compact` 后，停用旧插件以避免对同一响应发送重复信号。
