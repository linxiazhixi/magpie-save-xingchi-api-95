# Magpie Save Xingchi API 95

当 Magpie 实际选中的上游 API 地址匹配 `https://api.xingchiapi.com/v1` 时，在 Codex Responses 会话每个上下文窗口达到 95 个助手/工具响应轮次后触发 Codex 原生自动压缩。压缩请求本身不计入轮次；压缩后从新上下文窗口重新计数，因此会话继续到下一组 95 轮时再次触发。

插件按上游 API 来源识别，不依赖模型名称。默认关闭，启用前需要设置 Codex 当前生效的上下文容量。

## API 匹配方式

插件在 Magpie 的 `onProvider` 阶段读取 `ctx.provider.origin`，并比较 URL 的协议、主机名和端口。配置中的 `/v1` 路径会被忽略，因为该 hook 提供的是 origin，不含 API 路径。若同一主机上还有其他 API 路径，它们也会被视为匹配；换成其他主机或端口则不会匹配。若 Magpie 的某种 provider 插件不提供 `origin`，插件会跳过该请求。

## 安装和配置

在 Magpie 插件页面添加本地项目目录，或在 PowerShell 中运行：

```powershell
magpie plugin add "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95"
```

然后在 **插件 → 已安装 → Save Xingchi API 95 → Options** 中填写以下配置。将 `contextWindowTokens` 替换为 Codex/Magpie 对该模型实际使用的上下文容量：

```json
{
  "enabled": true,
  "apiUrl": "https://api.xingchiapi.com/v1",
  "agents": ["codex"],
  "protocols": ["responses"],
  "roundLimit": 95,
  "contextWindowTokens": 256000,
  "compactionRatio": 0.95
}
```

也可以通过 Magpie CLI 设置：

```powershell
magpie plugin options "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95" '{"enabled":true,"apiUrl":"https://api.xingchiapi.com/v1","agents":["codex"],"protocols":["responses"],"roundLimit":95,"contextWindowTokens":256000,"compactionRatio":0.95}'
```

确保 `floor(contextWindowTokens × compactionRatio) + 1` 高于 Codex 当前自动压缩阈值，否则轮次到达时客户端可能收不到压缩信号。示例 `256000` 与 `0.95` 会发出 `243201` tokens 的客户端信号。该数字只用于触发客户端行为；真实回复内容和上游模型响应不被改写。

如果旧的 `magpie-save-xingchi-100` 也已启用，请先关闭它，避免两套插件重复触发压缩。

## 轮次和验证

插件只从当前请求的 `input` 历史计算助手消息和工具调用数量，再加上当前请求。推理条目沿用参考项目的保守校正逻辑。没有跨请求共享计数器，因此 session A 的 50 轮和 session B 的 45 轮不会相加，即使共用一个 API Key、模型名称或窗口 ID 也是如此。压缩后，后续请求携带摘要和缩短后的历史，计数也随历史重新开始。重复发送同一份历史不会增加计数。

这里的“95 轮”是助手/工具历史守卫计数，可能受一条响应中多个工具调用影响。它与用户消息条数、累计 HTTP 请求次数有区别，也不能证明星驰所有通道的实际限制都固定为 100。插件适用于携带完整 Responses 历史的 Codex 请求。仅使用 `previous_response_id`、只发送增量历史时，无法从当前请求准确恢复轮数，应采用完整历史重放模式后再使用。

可先运行本地测试：

```powershell
npm test
npm run pack:check
```

在 Windows 上使用 Magpie `0.1.5655` 已完成独立配置目录和本地模拟上游的宿主验证，共 11 项检查。检查覆盖 A/B 会话分别携带 50/45 轮历史、94/95 边界、流式与 JSON 信号、压缩请求排除、两次缩短历史后的恢复和其他 API 隔离。真实 Codex 客户端是否执行 compact 还受自动压缩阈值控制，未进行星驰账户连续 95 轮与真实 Codex 两次压缩的端到端验收。详见 [验证记录](docs/VERIFICATION.md)。

## 选项

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `enabled` | `false` | 设为 `true` 后启用 |
| `apiUrl` | `https://api.xingchiapi.com/v1` | 用于匹配上游 API origin；路径不参与匹配 |
| `agents` | `["codex"]` | 默认只匹配 Codex |
| `protocols` | `["responses"]` | 默认只匹配 Responses |
| `roundLimit` | `95` | 每个压缩后上下文窗口的响应轮次阈值 |
| `contextWindowTokens` | `0` | 必须设置为 Codex 当前生效的上下文容量 |
| `compactionRatio` | `0.95` | 客户端压缩信号比例 |
| `compactionPrompt` | Codex 默认压缩提示 | 识别并排除已发出的原生压缩请求 |

插件检查请求历史和完成回复，但不持久化它们，也不读取 API Key。它没有额外联网请求。达到阈值时会提高发给 Codex 的 `usage.total_tokens`，并把原值保存在 `usage.x_magpie_context_guard.actual_total_tokens`，输入和输出 token 字段保持上游值。

## GitHub 发布与安装

仓库根目录应包含 `package.json` 和 `src/`。发布到自己的仓库后，在 Magpie 插件页面填写 `github:你的用户名/magpie-save-xingchi-api-95`，或使用 `magpie plugin add` 安装。完整的首次发布、更新和配置命令见 [GitHub 发布指南](docs/PUBLISHING.zh-CN.md)。

代码改编自 [Moonofweisheng/magpie-save-xingchi-100](https://github.com/Moonofweisheng/magpie-save-xingchi-100)，保留 MIT 许可证。中间件结构依据 [Magpie 官方插件文档](https://usemagpie.ai/docs/zh/plugins)，使用 `onProvider`、`onEvent` 和 `onResponse`。宿主中间件使用同步纯 JavaScript，每个请求有自己的 `ctx.state`。
