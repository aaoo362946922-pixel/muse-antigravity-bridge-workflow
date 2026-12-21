# muse-antigravity-bridge-workflow

云端 Agent 经 Tailscale 桥操控桌面 Antigravity App，再经 Google Drive 同步盘与网页端模型双审闭环。2026-12-21 全链路实测装通。

*Let a cloud agent drive the Antigravity **desktop app** on your Windows PC through a Tailscale-only bridge, then close the loop with web-model review via Google Drive sync. Verified end-to-end on 2026-12-21.*

## 这是什么 / What this is

- **桥（bridge）**：Windows 本地零依赖 Node 服务，封装 Antigravity App 的 CDP 调试端口，只绑 `127.0.0.1:17321`、Bearer token 鉴权；`tailscale serve` 以 HTTPS 暴露给 tailnet（仅 tailnet）。云端 Agent 因此能发任务、读结果、读屏。
- **任务协议**：任务写进 `inbox/<id>.md`，桥在 Antigravity 聊天框输入一行指令；Agent 把结果写进 `outbox/<id>.md` 并附一次性完成码。完成与否以完成码为准，**不靠读屏猜**。一次只跑一个任务，桥不代点 Allow/Run 权限弹窗。
- **审核闭环**：成果复制进 Google Drive 同步盘自动上传 → 网页端 Gemini 与 GPT 双审 → 审核意见回 Drive → Antigravity 读回按方案改下一轮。改者不自审，每轮 MD5 对账验文件本体。详见 [docs/WORKFLOW.md](docs/WORKFLOW.md)。

## 与同类项目区别 / How it differs

- 连的是 **Antigravity 桌面 App 本身**，不是 IDE 扩展、不是 `agy` CLI 委托——能操作 App 里已打开的项目与对话。
- 调用方在**云端**（经 Tailscale），不是只能本机 stdio 的本地 Agent。
- 完成判定靠 **inbox/outbox 文件 + 一次性完成码**，有硬证据，不靠 DOM 猜界面状态。
- 带完整**审核闭环纪律**：改者不自审（Antigravity 是 Gemini 系，GPT 必须在审核侧）、新文件不覆盖旧版、每轮大小/MD5 对账。

## 架构 / Architecture

```text
Cloud Agent
  │  HTTPS + Bearer token
  ▼
tailscale serve  https://<your-machine>.<your-tailnet>.ts.net   (tailnet only, never Funnel)
  ▼
Windows bridge   127.0.0.1:17321   (windows/bridge.mjs, token auth)
  ▼
Antigravity App  CDP debug port     (random port, loopback only)
  │
  ├─ inbox/<id>.md  ── task ──▶  agent works in your project folder
  └─ outbox/<id>.md + <id>.done (one-time code) ── result

Deliverables ──▶ Google Drive sync folder (G:\...) ──▶ Drive
Review opinions ◀── Drive ◀── Gemini web + GPT web (independent review)
```

## 前提 / Prerequisites

- Windows，Node.js 22+（`winget install OpenJS.NodeJS.LTS`）
- Tailscale，云端 Agent 与 Windows 在同一 tailnet（`winget install --id Tailscale.Tailscale --exact`）
- Antigravity 桌面 App（实测 v2.42.0）
- Google Drive 桌面同步（串流模式即可），审核闭环用
- 云端 Agent 能发带 Bearer token 的 HTTPS 请求到你的 tailnet 地址

## 快速开始 / Quick start

1. 把 `windows/` 四个文件放到 `C:\tools\muse-antigravity-bridge`。
2. **窗口 A**（新 PowerShell）：运行 `scripts/start-window-A-antigravity.ps1`，看到 `OK Antigravity started` 与 Browser 版本行后**这个窗口别再动**（不重跑、不 Ctrl+C、不在 A 启动桥）。然后在 Antigravity 打开目标项目与对话，输入框保持可见。
3. **窗口 B**（再新开 PowerShell）：运行 `scripts/start-window-B-bridge.ps1`（先把里面的项目路径改成自己的），看到 `listening on http://127.0.0.1:17321`。
4. 暴露到 tailnet（常驻，一次即可）：`tailscale serve --bg --https=443 http://127.0.0.1:17321`
5. 云端 Agent 带 token 调 `GET /status`，`reachable: true` 即可 `POST /send` 派任务，轮询 `GET /result?id=<id>` 到 `done`。

完整手册、故障恢复（502 / fetch failed / EADDRINUSE）见 [docs/START-HERE.md](docs/START-HERE.md)。Muse 自定义连接器示例在 [examples/muse/](examples/muse/)，其他 Agent 保留 HTTPS+Bearer 调用、替换凭证注入层即可。

## 安全警告 / Security

- **调试端口风险**：Antigravity 调试端口开启期间，本机同一用户下任何程序都能控制该 App。用完关闭桥、正常重开 Antigravity 关掉调试端口。
- **serve 只给 tailnet**：只用 `tailscale serve`，**禁止 Funnel** 公开暴露。
- **桥不代点权限弹窗**：Allow/Run/Approve 永远归用户本人点。
- **token 不入聊天、不入仓库**：首次启动在 `%USERPROFILE%\.muse-antigravity-bridge\token.txt` 自动生成，经安全通道交给调用方；`.gitignore` 已排除 token/port/inbox/outbox。

## 实测教训 / Lessons from testing

- 大文件别走 Antigravity 自带 gdrive 插件：25MB 上传两次撞 Drive API 403 每分钟配额（插件所用 Google 项目配额），22MB 级文件必撞；**大文件一律走 Drive 同步盘**，25MB 已实测大小/MD5 与本地一致。
- Drive 同步**按钮不能关**：初装后台同步未启用时文件复制进同步盘不上服务器（日志 `Background syncing is not enabled`）。
- Antigravity 已在运行时**不要重跑**启动脚本：会把 port 文件改成无人监听的新随机端口，桥随即连死端口。
- 桥必须在**新窗口**启动：Antigravity 日志占住启动它的控制台，桥在同一窗口起不来。

## 未实测项 / Untested

- `stop` 命令未实测。
- `manual_pending`（打字失败降级为手动粘贴一行）的真实 App 粘贴路径未实测。

## License

MIT，见 [LICENSE](LICENSE)。
