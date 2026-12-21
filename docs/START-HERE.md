# 启动手册（脱敏版）

2026-12-21 实测装通：只读验证（状态/输入框/读屏）与发任务验证（无害任务闭环回报）均通过。

## 链路

Muse（云端虚拟机）→ 自定义连接器 custom.antigravity-bridge → Tailscale serve HTTPS（仅 tailnet）→ Windows 本地桥（127.0.0.1:17321，token 鉴权）→ Antigravity App CDP 调试端口（随机端口，只绑 127.0.0.1）。

任务走文件：桥把任务写进 inbox 文件，在 Antigravity 聊天框输入一行指令，Antigravity 把结果写进 outbox 文件并附一次性完成码。完成与否以完成码为准，不靠读屏猜。桥不点 Allow/Run/Approve，权限弹窗归用户本人点。一次只跑一个任务。

## 全部路径

Windows 侧：

- 桥代码目录：`C:\tools\muse-antigravity-bridge`（本仓库 `windows/` 里的 4 个文件放这里）
- 桥数据目录：`C:\Users\<your-user>\.muse-antigravity-bridge\`
  - `token.txt`：桥 token 原文。只经 Muse 安全表单存入，不发聊天、不进本包
  - `port`：当前 Antigravity CDP 调试端口（随机，每次启动变）
  - `inbox\`、`outbox\`：任务与结果文件
- Antigravity 程序：`C:\Users\<your-user>\AppData\Local\Programs\antigravity\Antigravity.exe`（v2.42.0）
- 当前项目目录：`D:\path\to\your-project`
- Tailscale 机器名：`<your-machine>`，tailnet IP `<tailnet-ip>`
- serve 地址：`https://<your-machine>.<your-tailnet>.ts.net/`（代理 `http://127.0.0.1:17321`，仅 tailnet，禁止用 Funnel）

Muse 侧：

- 连接器文档：`~/workspace/custom-connectors/custom.antigravity-bridge/CONNECTOR.md`（本仓库 `examples/muse/` 内有示例）
- 调用脚本：`~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py`（本仓库 `examples/muse/` 内有示例）
- 桥源码即本仓库 `windows/`，Muse 侧示例在 `examples/muse/`

## 仓库内容

- `docs/START-HERE.md`：本文件
- `docs/WORKFLOW.md`：Drive 审核闭环流程与实测教训
- `windows/bridge.mjs`：桥服务（Node 22+，零依赖，只绑 127.0.0.1:17321，Bearer token 鉴权；接口 /ping /status /diagnose /screen /send /result /tasks /stop）
- `windows/start-antigravity.ps1`：带随机 CDP 调试端口启动 Antigravity，校验只绑 127.0.0.1，端口写入 port 文件
- `windows/start-bridge.ps1`：启动桥，首次自动生成 token
- `windows/README.md`：桥原始说明
- `scripts/start-window-A-antigravity.ps1`：一键启动 Antigravity 并验端口（整段命令的脚本版）
- `scripts/start-window-B-bridge.ps1`：一键启动桥（项目路径需改成自己的）
- `examples/muse/agy.py`：Muse 侧调用脚本示例
- `examples/muse/CONNECTOR.md`、`examples/muse/connector.yaml`：Muse 自定义连接器文档与描述示例

## 前提（已装好，换机重装时才需要）

- Windows 装 Node 22 以上：`winget install OpenJS.NodeJS.LTS`
- Windows 装 Tailscale 并登录：`winget install --id Tailscale.Tailscale --exact`
- Muse 虚拟机已加入同一 tailnet（Muse 侧 <tailnet-ip>），serve 已启用
- Muse 自定义连接器已注册：provider `antigravity-bridge`，api_key，Bearer header，host `<your-machine>.<your-tailnet>.ts.net`，token 经安全表单存入

## 日常启动（两窗口，顺序不能乱）

### 窗口 A：启动 Antigravity

新开 PowerShell，整段粘贴（或右键运行 `scripts/start-window-A-antigravity.ps1`）：

```powershell
Stop-Process -Name Antigravity -Force -ErrorAction SilentlyContinue
try { Get-NetTCPConnection -LocalPort 17321 -State Listen -ErrorAction Stop | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force } } catch {}
Start-Sleep 2
cd C:\tools\muse-antigravity-bridge
powershell -ExecutionPolicy Bypass -File .\start-antigravity.ps1
$p = Get-Content $HOME\.muse-antigravity-bridge\port
"CDP port=$p"
Invoke-RestMethod "http://127.0.0.1:$p/json/version" | Select-Object Browser
```

看到 `OK Antigravity started, CDP on 127.0.0.1:<端口> (local-only).` 和 Browser 版本行，算成功。之后这个窗口别再动：不要重跑 start-antigravity.ps1（会把 port 文件改成无人监听的新随机端口，桥随即连死端口），不要按 Ctrl+C（可能停掉 Antigravity），不要在这个窗口启动桥（Antigravity 日志占住该控制台，桥起不来）。窗口里的 [DSH] 日志是 Antigravity 自己的，忽略。

然后在 Antigravity 里打开目标项目和 agent 对话，聊天输入框保持可见。桥只能操作当前打开的对话，不能自己切换项目。

### 窗口 B：启动桥

再新开一个 PowerShell（或运行 `scripts/start-window-B-bridge.ps1`）：

```powershell
cd C:\tools\muse-antigravity-bridge
powershell -ExecutionPolicy Bypass -File .\start-bridge.ps1 -ProjectDir "D:\path\to\your-project"
```

看到 `muse-antigravity-bridge listening on http://127.0.0.1:17321 (loopback only)` 算成功，这个窗口保持开着。换项目时改 -ProjectDir 的路径，并与 Antigravity 里打开的项目一致。

serve 已常驻后台，不用每次重跑。若 serve 被关过，任一窗口跑：

```powershell
tailscale serve --bg --https=443 http://127.0.0.1:17321
tailscale serve status
```

### 验证

告诉 Muse「好了」，Muse 侧跑：

```bash
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py status
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py diagnose
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py screen
```

status 返回 `reachable: true` 且 windows 含 `Antigravity`，diagnose 找到可见输入框，即可派任务：

```bash
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py send "<任务内容>"
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py result <任务id>
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py tasks
python3 ~/workspace/custom-connectors/custom.antigravity-bridge/bin/agy.py stop
```

send 返回任务 id，轮询 result 到 status 为 done 后读 report。stop 未实测。任务上限 20000 字，桥拒绝疑似密钥的任务文本，结果做密钥样式脱敏。

## 故障恢复

- Muse 侧 HTTP 502：serve 在、桥没在跑。按窗口 B 步骤启动桥。
- status `reachable: false` / `fetch failed`：桥在、Antigravity 调试端口死了或 port 文件过期。常见原因是 Antigravity 普通方式启动没带调试端口，或已在运行时重跑了 start-antigravity.ps1。按窗口 A 整段重来，再开窗口 B 启动桥。
- 桥启动报 EADDRINUSE 17321：旧桥还占着端口。先杀占用者再启动：

```powershell
try { Get-NetTCPConnection -LocalPort 17321 -State Listen -ErrorAction Stop | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force } } catch {}
```

- send 返回 manual_pending：往聊天框打字失败。Muse 会把要粘贴的那一行发给用户手动粘贴发送。
- 任务长时间 running：可能卡在 Antigravity 权限弹窗，等用户在 Antigravity 里点 Allow/Run。

## 关闭

- 桥窗口按 Ctrl+C
- Antigravity 关掉后正常重开，调试端口即关闭
- 可选关 serve：`tailscale serve --https=443 off`

## 安全边界

- 调试端口开启期间，本机同一用户下任何程序都能控制 Antigravity。用完按上面关闭。
- 桥只绑 127.0.0.1 且要 token；serve 只暴露给 tailnet，禁止 Funnel 公开。
- token 不进聊天、不进仓库、不进日志。换 token 时删 token.txt 重启桥生成新的，再经 Muse 安全表单重新存入。
