# 发布到 GitHub 并安装到 Magpie

## 首次发布

在 GitHub 创建公开空仓库，例如 `magpie-xingchi-90-autocompact`。仓库根目录直接放置本项目的 `package.json`、`src/`、说明文档和许可证。

当前项目从参考仓库克隆而来，`origin` 仍指向原作者。先核实地址，再改成自己的新仓库。

以下命令由发布者在确认仓库归属和公开内容后执行。把 `YOUR_NAME` 替换为 GitHub 用户名。

```powershell
Set-Location "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95"
npm run check
npm run pack:check
git remote -v
git remote set-url origin "https://github.com/YOUR_NAME/magpie-xingchi-90-autocompact.git"
git add .gitignore .github package.json src test scripts docs examples README.md README.zh-CN.md CHANGELOG.md LICENSE
git commit -m "Signal compaction at 90 history rounds and tolerate dashboard port conflicts"
git push -u origin HEAD:main
```

GitHub CLI 已登录时，也可以创建空仓库，然后执行上面的 remote、commit、push 命令。

```powershell
gh repo create YOUR_NAME/magpie-xingchi-90-autocompact --public --description "Magpie API-origin scoped Codex compaction guard"
```

检查 GitHub 上的 Actions 是否通过。可添加仓库 topic `magpie-plugin`，供 Magpie 的非官方插件发现功能检索。

## 从 GitHub 安装

在 Magpie 的插件添加框中填写下面的来源，或使用 CLI。

```powershell
magpie plugin add github:YOUR_NAME/magpie-xingchi-90-autocompact
```

仓库代码即可安装，npm 发布和 GitHub Release 都不是这个安装方式的前提。若要固定某个 Git ref，可以在来源后加 `#v0.1.0` 或提交号，前提是仓库存在该 ref。

v0.2.3 安装后默认启用，达到 90 轮后发送 950001 tokens 压缩信号，并在面板端口占用时继续加载压缩中间件。若一轮响应中包含工具调用，会等工具链完成后发送信号。下面的 Options 命令仅在需要覆盖默认值时执行。

```powershell
magpie plugin options github:YOUR_NAME/magpie-xingchi-90-autocompact '{"enabled":true,"apiUrl":"https://api.xingchiapi.com/v1","roundLimit":90,"contextWindowTokens":1000000,"compactionRatio":0.95}'
magpie plugin list --json
```

界面中应看到 `magpie-xingchi-90-autocompact` 和 `onProvider`、`onEvent`、`onResponse`。旧版轮次保护插件若同时作用于这条请求，应在启用新版前停用。

## 后续更新

将修改提交推送到默认分支后，在 Magpie 插件页面点击更新。也可以运行 `magpie plugin update`，该命令会更新已安装插件。GitHub 来源的自动更新可通过下面的命令设置。

```powershell
magpie plugin autoupdate github:YOUR_NAME/magpie-xingchi-90-autocompact on
```

## 来源

- Magpie 官方插件文档中的安装、Git ref、自动更新和中间件说明，https://usemagpie.ai/docs/zh/plugins
- 原始 MIT 项目，https://github.com/Moonofweisheng/magpie-save-xingchi-100
