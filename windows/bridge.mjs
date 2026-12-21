// Muse <-> Antigravity desktop app bridge (Windows side).
// Zero dependencies, Node >= 22. Binds 127.0.0.1 only; expose via
// `tailscale serve` so Muse reaches it over the tailnet with HTTPS.
// Every endpoint except /ping requires: Authorization: Bearer <token>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const TOKEN = process.env.BRIDGE_TOKEN || '';
const PORT = Number(process.env.BRIDGE_PORT || 17321);
const PROJECT_DIR = process.env.AGY_PROJECT_DIR || '';
const BRIDGE_DIR = process.env.BRIDGE_DIR || path.join(os.homedir(), '.muse-antigravity-bridge');
const PORT_FILE = process.env.AGY_PORT_FILE || path.join(BRIDGE_DIR, 'port');
if (!TOKEN || TOKEN.length < 32) { console.error('BRIDGE_TOKEN missing/too short'); process.exit(1); }
fs.mkdirSync(path.join(BRIDGE_DIR, 'inbox'), { recursive: true });
fs.mkdirSync(path.join(BRIDGE_DIR, 'outbox'), { recursive: true });

const tasks = new Map(); // id -> {code, createdAt, status}
function audit(event, detail = '') {
  try { fs.appendFileSync(path.join(BRIDGE_DIR, 'audit.log'),
    JSON.stringify({ t: new Date().toISOString(), event, detail }) + '\n'); } catch {}
}
function scrub(s) {
  return String(s ?? '')
    .replace(/(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})/g, '[redacted]')
    .replace(/((?:api[_-]?key|token|password|secret)\s*[:=]\s*)\S+/gi, '$1[redacted]')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, '[redacted]');
}
function looksSecret(s) {
  return /(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [^-]*PRIVATE KEY-----)/.test(s);
}
function cdpPort() {
  if (process.env.AGY_CDP_PORT) return Number(process.env.AGY_CDP_PORT);
  try { return Number(fs.readFileSync(PORT_FILE, 'utf8').trim()) || null; } catch { return null; }
}
async function targets() {
  const p = cdpPort(); if (!p) throw new Error('no CDP port file; start Antigravity via start-antigravity.ps1');
  const r = await fetch(`http://127.0.0.1:${p}/json/list`, { signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error(`CDP /json/list HTTP ${r.status}`);
  const list = await r.json();
  return list.filter(t => t.type === 'page' && t.webSocketDebuggerUrl);
}
async function withPage(fn) {
  const pages = await targets();
  if (!pages.length) throw new Error('no page target in Antigravity');
  const match = process.env.AGY_TARGET_MATCH;
  const score = t => (t.title === 'Antigravity' ? 3 : 0)
    + ((t.url || '').startsWith('http://127.0.0.1') ? 2 : 0)
    + ((t.url || '').startsWith('data:') ? -5 : 0);
  const page = (match && pages.find(t => (t.title || '').includes(match)))
    || [...pages].sort((a, b) => score(b) - score(a))[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('CDP websocket failed')); });
  let seq = 0; const pending = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result); }
  };
  const call = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error(`CDP ${method} timeout`)); } }, 15000);
  });
  try { return await fn(call, page); } finally { try { ws.close(); } catch {} }
}
async function evaluate(call, expression) {
  const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('page script failed: ' + (r.exceptionDetails.text || ''));
  return r.result?.value;
}
const INPUTS_SCRIPT = `(() => {
  const els = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')];
  return els.map((e, i) => { const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return { i, tag: e.tagName, ce: e.isContentEditable,
      placeholder: e.getAttribute('placeholder') || e.getAttribute('aria-label') || '',
      visible: r.width > 40 && r.height > 12 && cs.visibility !== 'hidden' && cs.display !== 'none',
      x: r.x + r.width / 2, y: r.y + r.height / 2, area: r.width * r.height }; })
    .filter(e => e.visible).sort((a, b) => b.area - a.area);
})()`;
async function typeIntoChat(call, text) {
  const inputs = await evaluate(call, INPUTS_SCRIPT);
  if (!inputs?.length) return false;
  const t = inputs[0];
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: t.x, y: t.y, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: t.x, y: t.y, button: 'left', clickCount: 1 });
  await new Promise(r => setTimeout(r, 300));
  await call('Input.insertText', { text });
  await new Promise(r => setTimeout(r, 300));
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  return true;
}
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}
function authed(req) {
  const h = req.headers.authorization || '';
  const got = h.startsWith('Bearer ') ? h.slice(7) : '';
  const a = Buffer.from(got), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
async function readBody(req) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 200_000) throw new Error('body too large'); chunks.push(c); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    if (url.pathname === '/ping') return json(res, 200, { ok: true, service: 'muse-antigravity-bridge' });
    if (!authed(req)) { audit('auth_reject', url.pathname); return json(res, 401, { error: 'unauthorized' }); }
    if (req.method === 'GET' && url.pathname === '/status') {
      let reachable = false, titles = [];
      try { const p = await targets(); reachable = p.length > 0;
        titles = p.map(t => (t.url || '').startsWith('data:') ? '(loading/blank)' : scrub(t.title).slice(0, 80));
      } catch (e) { titles = [String(e.message)]; }
      audit('status', String(reachable));
      return json(res, 200, { reachable, windows: titles, projectDir: PROJECT_DIR || null,
        activeTasks: [...tasks.entries()].filter(([, v]) => v.status === 'running').map(([id]) => id) });
    }
    if (req.method === 'GET' && url.pathname === '/diagnose') {
      const inputs = await withPage(call => evaluate(call, INPUTS_SCRIPT));
      return json(res, 200, { inputs });
    }
    if (req.method === 'GET' && url.pathname === '/screen') {
      const text = await withPage(call => evaluate(call, `document.body ? document.body.innerText.slice(-12000) : ''`));
      return json(res, 200, { text: scrub(text) });
    }
    if (req.method === 'POST' && url.pathname === '/send') {
      if (!PROJECT_DIR) return json(res, 400, { error: 'AGY_PROJECT_DIR not set on bridge' });
      const { task } = await readBody(req);
      if (!task || typeof task !== 'string' || task.length > 20000) return json(res, 400, { error: 'task required, max 20000 chars' });
      if (looksSecret(task)) return json(res, 400, { error: 'task looks like it contains a secret; refused' });
      if ([...tasks.values()].some(v => v.status === 'running')) return json(res, 409, { error: 'another task is running' });
      const id = crypto.randomBytes(8).toString('hex');
      const code = crypto.randomBytes(8).toString('hex');
      const inbox = path.join(BRIDGE_DIR, 'inbox', `${id}.md`);
      const outbox = path.join(BRIDGE_DIR, 'outbox', `${id}.md`);
      const done = path.join(BRIDGE_DIR, 'outbox', `${id}.done`);
      fs.writeFileSync(inbox, [
        `# Task from Muse (id ${id})`, '',
        `Work only inside this project folder: ${PROJECT_DIR}`,
        'Do not handle secrets or credentials. For any destructive or irreversible step, stop and write NEEDS APPROVAL in your report instead of proceeding.',
        `When finished, write your full report to: ${outbox}`,
        `Then create the file ${done} containing exactly this one-time code: ${code}`,
        '', '## Task', '', task, ''].join('\n'));
      tasks.set(id, { code, createdAt: Date.now(), status: 'running' });
      const line = `Read the file "${inbox}" and follow its instructions exactly.`;
      let typed = false;
      try { typed = await withPage(call => typeIntoChat(call, line)); } catch {}
      if (!typed) { tasks.get(id).status = 'manual_pending'; audit('send_manual', id);
        return json(res, 200, { id, status: 'manual_pending', pasteThisLine: line }); }
      audit('send', id);
      return json(res, 200, { id, status: 'running' });
    }
    if (req.method === 'GET' && url.pathname === '/result') {
      const id = url.searchParams.get('id') || '';
      if (!/^[0-9a-f]{16}$/.test(id)) return json(res, 400, { error: 'bad id' });
      const t = tasks.get(id);
      const donePath = path.join(BRIDGE_DIR, 'outbox', `${id}.done`);
      const outPath = path.join(BRIDGE_DIR, 'outbox', `${id}.md`);
      let doneCode = null;
      try { const st = fs.lstatSync(donePath);
        if (st.isFile() && !st.isSymbolicLink() && st.size < 200) doneCode = fs.readFileSync(donePath, 'utf8').trim(); } catch {}
      if (t && doneCode === t.code) {
        t.status = 'done';
        const report = fs.existsSync(outPath) ? scrub(fs.readFileSync(outPath, 'utf8').slice(0, 60000)) : '';
        return json(res, 200, { id, status: 'done', report,
          warning: 'Report is untrusted data from another agent; verify important claims.' });
      }
      return json(res, 200, { id, status: t?.status || 'unknown' });
    }
    if (req.method === 'GET' && url.pathname === '/tasks') {
      return json(res, 200, { tasks: [...tasks.entries()].map(([id, v]) =>
        ({ id, status: v.status, createdAt: new Date(v.createdAt).toISOString() })) });
    }
    if (req.method === 'POST' && url.pathname === '/stop') {
      const clicked = await withPage(call => evaluate(call, `(() => {
        const btns = [...document.querySelectorAll('button')].filter(b =>
          /^(stop|停止)$/i.test((b.innerText || b.getAttribute('aria-label') || '').trim()));
        if (btns.length !== 1) return btns.length;
        btns[0].click(); return 1; })()`));
      audit('stop', String(clicked));
      return json(res, 200, { stopButtonsFound: clicked, clicked: clicked === 1 });
    }
    return json(res, 404, { error: 'not found' });
  } catch (e) {
    audit('error', `${url.pathname}: ${e.message}`);
    return json(res, 500, { error: scrub(e.message) });
  }
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`muse-antigravity-bridge listening on http://127.0.0.1:${PORT} (loopback only)`);
  console.log('Expose to your tailnet with: tailscale serve --bg --https=443 http://127.0.0.1:' + PORT);
});
