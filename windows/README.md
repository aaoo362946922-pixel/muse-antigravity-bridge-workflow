# Muse <-> Antigravity desktop bridge

Lets Muse (cloud) drive the Antigravity desktop app on this Windows PC,
over your Tailscale tailnet only. Nothing is exposed to the public internet.

## Pieces
- `start-antigravity.ps1` — launches Antigravity with a random loopback-only
  CDP debug port, verifies it listens on 127.0.0.1 only, writes the port to
  `%USERPROFILE%\.muse-antigravity-bridge\port`.
- `bridge.mjs` — zero-dependency Node >= 22 HTTP service on 127.0.0.1:17321.
  Bearer-token auth on every endpoint except `/ping`.
  Endpoints: `/status` `/diagnose` `/screen` `/send` `/result?id=` `/tasks` `/stop`.
  Tasks are file-based: bridge writes `inbox/<id>.md`, types one line into the
  Antigravity chat, agent writes `outbox/<id>.md` + `<id>.done` with a
  one-time code. Completion is never guessed from the screen.
- `start-bridge.ps1 -ProjectDir <folder>` — generates the token on first run
  (`%USERPROFILE%\.muse-antigravity-bridge\token.txt`, never paste it in
  chat) and starts the bridge in the foreground.

## Run order (each session)
1. Close Antigravity fully, then:
   `powershell -ExecutionPolicy Bypass -File .\start-antigravity.ps1`
2. In Antigravity, open the project and its agent chat.
3. `powershell -ExecutionPolicy Bypass -File .\start-bridge.ps1 -ProjectDir "C:\path\to\project"`
4. Expose to tailnet only (once; persists):
   `tailscale serve --bg --https=443 http://127.0.0.1:17321`
   Requires MagicDNS + HTTPS certificates enabled in the Tailscale admin
   console (DNS page). `tailscale serve status` shows the
   `https://<machine>.<tailnet>.ts.net` URL Muse will use.
   This is Serve (tailnet-only), NOT Funnel (public). Never use Funnel here.
5. Give Muse the ts.net hostname; enter the token only in Muse's secure
   connector form when asked.

## Turn it off
- Ctrl+C the bridge window.
- `tailscale serve --https=443 off`
- Close Antigravity and start it normally (no debug port).

## Security notes
- While the debug port is on, any program running as your Windows user can
  control Antigravity. Keep it on only while using the bridge.
- The bridge never clicks Allow/Run/Approve; Antigravity's own permission
  prompts stay yours to answer. `/stop` only clicks a lone Stop button.
- One task at a time; tasks are confined by instruction to the project
  folder (instruction, not a sandbox). Reports are untrusted data.
