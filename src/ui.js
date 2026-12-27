function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SHARED_CSS = `
:root {
  --bg: #070e1a;
  --panel: #0e192b;
  --border: rgba(130, 175, 230, 0.18);
  --text: #e2e8f0;
  --muted: #8ea4c0;
  --accent: #38bdf8;
  --emerald: #34d399;
  --amber: #fbbf24;
  --rose: #fb7185;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body {
  margin: 0;
  background: radial-gradient(circle at 20% 0%, #10233f 0%, var(--bg) 58%);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  line-height: 1.55;
  min-height: 100vh;
}
.wrap { max-width: 1120px; margin: 0 auto; padding: 22px 18px 44px; }
.card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px 20px;
  margin-bottom: 16px;
}
h1, h2, h3 { margin: 0 0 8px; }
.muted { color: var(--muted); font-size: 13px; }
input, textarea, select {
  width: 100%;
  background: #07101d;
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 9px 11px;
  font-size: 13.5px;
  font-family: inherit;
}
input:focus, textarea:focus, select:focus {
  outline: none;
  border-color: var(--accent);
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: #142640;
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  text-decoration: none;
  white-space: nowrap;
  flex-shrink: 0;
}
.btn:hover { border-color: rgba(56, 189, 248, 0.55); }
.btn-primary {
  background: linear-gradient(135deg, #0284c7, #2563eb);
  border-color: transparent;
  color: #fff;
}
.btn-danger {
  background: rgba(251, 113, 133, 0.14);
  border-color: rgba(251, 113, 133, 0.35);
  color: #fda4af;
}
.badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}
.badge-ok { background: rgba(52, 211, 153, 0.15); color: var(--emerald); }
.badge-warn { background: rgba(251, 191, 36, 0.16); color: var(--amber); }
.badge-off { background: rgba(148, 163, 184, 0.16); color: var(--muted); }
pre.code-box {
  background: #060c16;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 13px 14px;
  overflow-x: auto;
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-word;
}
`;

export function renderNotFoundHtml(reason) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>链接不可用 · Ruochu Link</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap" style="max-width:520px;padding-top:90px;text-align:center;">
    <div class="card">
      <h2 style="font-size:20px;">这个链接暂时不可用</h2>
      <p class="muted" style="margin:10px 0 18px;">${escapeHtml(reason)}</p>
      <a class="btn" href="/">返回首页</a>
    </div>
  </div>
</body>
</html>`;
}

export function renderVaultViewHtml(vaultId) {
  const safeId = escapeHtml(vaultId);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>加密密信拆封 · Ruochu Link</title>
  <style>${SHARED_CSS}</style>
</head>
<body>
  <div class="wrap" style="max-width:680px;padding-top:48px;">
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <h1 style="font-size:19px;">零知识端到端加密密信</h1>
        <span id="v-badge" class="badge badge-warn">正在核对状态...</span>
      </div>
      <p class="muted" style="margin-top:0;">
        密钥保存在你浏览器地址栏 <code>#</code> 号后面，从未发送给服务器。为防止微信或聊天软件自动预览误毁密信，需手动点击下方按钮才会真正取回密文并在你本机浏览器里解密。
      </p>

      <div id="v-missing" hidden style="padding:16px 0;color:var(--rose);font-weight:600;">
        这封密信已阅读销毁或已过有效期，服务器上已不留任何密文副本。
      </div>

      <div id="v-gate" hidden>
        <div id="v-pass-wrap" hidden style="margin:12px 0;">
          <label class="muted" style="display:block;margin-bottom:5px;">发送者设置了附加取件口令：</label>
          <input id="v-pass" type="password" placeholder="输入附加口令后拆封" />
        </div>
        <button id="btn-open-vault" class="btn btn-primary" type="button" style="width:100%;margin-top:10px;padding:11px;">
          拆封并在本机解密阅读
        </button>
      </div>

      <div id="v-result" hidden style="margin-top:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong id="v-title" style="color:#7dd3fc;"></strong>
          <button id="btn-copy-plain" class="btn" type="button">复制内容</button>
        </div>
        <pre id="v-plain" class="code-box"></pre>
        <p id="v-burn-tip" class="muted" style="margin-bottom:0;"></p>
      </div>
      <p id="v-err" style="color:var(--rose);font-size:13px;margin:10px 0 0;" hidden></p>
    </div>
  </div>

  <script type="module">
    const VAULT_ID = ${JSON.stringify(vaultId)};
    const $ = (id) => document.getElementById(id);

    function b64urlToBytes(str) {
      const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
      const bin = atob(padded);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }

    async function deriveFinalKey(urlKeyBytes, passphrase, saltB64) {
      if (!saltB64) {
        return crypto.subtle.importKey('raw', urlKeyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
      }
      const enc = new TextEncoder();
      const combined = new Uint8Array(urlKeyBytes.length + enc.encode(passphrase).length);
      combined.set(urlKeyBytes, 0);
      combined.set(enc.encode(passphrase), urlKeyBytes.length);
      const baseKey = await crypto.subtle.importKey('raw', combined, 'PBKDF2', false, ['deriveKey']);
      return crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: b64urlToBytes(saltB64), iterations: 150000, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['decrypt']
      );
    }

    let cachedEnvelope = null;

    async function checkMeta() {
      const hashKey = location.hash.slice(1).trim();
      if (!hashKey) {
        $('v-badge').textContent = '缺少解密密钥';
        $('v-err').textContent = '网址末尾缺少 #密钥 部分，服务器没有密钥，无法解密。请检查链接是否复制完整。';
        $('v-err').hidden = false;
        return;
      }
      const res = await fetch('/api/vault/' + encodeURIComponent(VAULT_ID) + '/meta');
      if (!res.ok) {
        $('v-badge').textContent = '已销毁或不存在';
        $('v-badge').className = 'badge badge-off';
        $('v-missing').hidden = false;
        return;
      }
      const meta = await res.json();
      $('v-badge').textContent = meta.remainingViews !== null
        ? '剩余可拆封 ' + meta.remainingViews + ' 次'
        : '限时有效';
      $('v-badge').className = 'badge badge-ok';
      $('v-gate').hidden = false;
      if (meta.hasPassphrase) $('v-pass-wrap').hidden = false;
    }

    $('btn-open-vault').addEventListener('click', async () => {
      $('v-err').hidden = true;
      const hashKey = location.hash.slice(1).trim();
      const pass = $('v-pass').value;
      try {
        if (!cachedEnvelope) {
          const res = await fetch('/api/vault/' + encodeURIComponent(VAULT_ID) + '/open', { method: 'POST' });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || '密信已销毁');
          cachedEnvelope = data;
        }
        const key = await deriveFinalKey(b64urlToBytes(hashKey), pass, cachedEnvelope.hasPassphrase ? cachedEnvelope.salt : '');
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: b64urlToBytes(cachedEnvelope.iv) },
          key,
          b64urlToBytes(cachedEnvelope.ciphertext)
        );
        const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
        $('v-title').textContent = parsed.title || '解密成功';
        $('v-plain').textContent = parsed.content || '';
        $('v-result').hidden = false;
        $('v-gate').hidden = true;
        $('v-badge').textContent = cachedEnvelope.burnedNow ? '服务器密文已彻底焚毁' : ('剩余 ' + cachedEnvelope.remainingViews + ' 次');
        $('v-burn-tip').textContent = cachedEnvelope.burnedNow
          ? '注意：这是最后一次阅读机会，服务器上的加密副本刚刚已被物理删除，关闭本页后将无法再次打开。'
          : '已在你的浏览器本地完成解密。';
      } catch (err) {
        $('v-err').textContent = cachedEnvelope && cachedEnvelope.hasPassphrase
          ? '附加口令不正确（密文已暂存在当前页面内存，可重新输入口令再点拆封，不要刷新网页）'
          : ('解密失败：' + (err.message || '密钥不匹配'));
        $('v-err').hidden = false;
      }
    });

    $('btn-copy-plain').addEventListener('click', () => {
      navigator.clipboard?.writeText($('v-plain').textContent);
      $('btn-copy-plain').textContent = '已复制';
      setTimeout(() => { $('btn-copy-plain').textContent = '复制内容'; }, 1500);
    });

    checkMeta();
  </script>
</body>
</html>`;
}

export function renderDashboardHtml(siteDomain) {
  const safeDomain = escapeHtml(siteDomain);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='15' fill='%23091426'/%3E%3Cpath d='M26 38l12-12m-4-4l4-4a8 8 0 0 1 11 11l-4 4m-15 5l-4 4a8 8 0 0 1-11-11l4-4' fill='none' stroke='%2338bdf8' stroke-width='5' stroke-linecap='round'/%3E%3C/svg%3E" />
  <title>若初短链与加密密信 · ${safeDomain}</title>
  <style>
    ${SHARED_CSS}
    .topbar {
      display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
      margin-bottom: 18px;
    }
    .top-actions { display: flex; gap: 8px; }
    .grid-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; }
    .form-2col { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; }
    .vault-opts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .form-row { display: grid; grid-template-columns: 150px 1fr 150px auto; gap: 10px; align-items: end; }
    .link-block { border-top: 1px solid var(--border); padding: 13px 0; }
    .link-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .link-main {
      flex: 1 1 240px;
      min-width: min(100%, 220px);
    }
    .qr-inline-box {
      margin-top: 10px;
      padding: 12px 14px;
      background: #060c16;
      border: 1px solid var(--border);
      border-radius: 10px;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
    }
    .qr-inline-box svg {
      display: block;
      border-radius: 8px;
      max-width: 100%;
      height: auto;
    }
    .link-slug { font-family: ui-monospace, Consolas, monospace; color: var(--accent); font-weight: 700; font-size: 15px; text-decoration: none; }
    .trend-scroll { overflow-x: auto; padding-bottom: 4px; }
    .trend-bars {
      display: grid; grid-template-columns: repeat(14, minmax(30px, 1fr)); gap: 6px; align-items: end;
      min-width: 460px; min-height: 108px; padding-top: 10px;
    }
    .bar-col { display: flex; flex-direction: column; align-items: center; gap: 4px; height: 96px; justify-content: flex-end; }
    .bar-fill { width: 100%; background: linear-gradient(180deg, #38bdf8, #2563eb); border-radius: 4px 4px 0 0; min-height: 2px; }
    .bar-lbl { font-size: 10.5px; color: var(--muted); font-family: ui-monospace, monospace; white-space: nowrap; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
    th { color: var(--muted); font-weight: 600; }
    @media (max-width: 820px) {
      .grid-2, .form-row { grid-template-columns: 1fr; }
      .link-item { align-items: stretch; }
      .link-main { flex-basis: 100%; min-width: 0; }
    }
    @media (max-width: 560px) {
      .form-2col, .vault-opts { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="topbar">
      <div>
        <h1 style="font-size:20px;">若初短链中枢与零知识密信</h1>
        <p class="muted" style="margin:0;">专属短链访问统计（自动区分真人点击与聊天软件预览） + 浏览器端 AES-GCM-256 阅后即焚密信</p>
      </div>
      <div id="top-user" class="top-actions" hidden>
        <button id="btn-refresh" class="btn" type="button">刷新数据</button>
        <button id="btn-logout" class="btn" type="button">退出登录</button>
      </div>
    </header>

    <!-- 登录卡片 -->
    <section id="login-view" class="card" style="max-width:440px;margin:50px auto;" hidden>
      <h2 style="font-size:17px;">输入主密码进入控制台</h2>
      <p class="muted">连续输错 5 次将自动锁定 15 分钟。已生成的公开短链与密信链接无需登录即可供收件人打开。</p>
      <form id="login-form" style="display:flex;flex-direction:column;gap:10px;margin-top:12px;">
        <input id="login-pwd" type="password" placeholder="主密码" autocomplete="current-password" required />
        <button class="btn btn-primary" type="submit">解锁进入</button>
        <p id="login-err" style="color:var(--rose);font-size:13px;margin:0;" hidden></p>
      </form>
    </section>

    <!-- 主控台 -->
    <main id="app-view" hidden>
      <div class="grid-2">
        <!-- 左：新建短链 -->
        <section class="card">
          <h2 style="font-size:16px;">新建专属短链</h2>
          <p class="muted" style="margin-top:0;">适合放进作品集或发给他人，后台能看什么时间被真人打开了几次。</p>
          <form id="link-form" style="display:flex;flex-direction:column;gap:10px;">
            <div>
              <label class="muted">目标长网址（必填）</label>
              <input id="l-url" type="url" placeholder="https://github.com/ruochuawa/fpga-player" required />
            </div>
            <div class="form-2col">
              <div>
                <label class="muted">自定义短名（留空随机生成）</label>
                <input id="l-slug" type="text" placeholder="例如 fpga 或 hall" />
              </div>
              <div>
                <label class="muted">有效期</label>
                <select id="l-ttl">
                  <option value="0">永久有效</option>
                  <option value="24">24 小时</option>
                  <option value="168">7 天</option>
                  <option value="720">30 天</option>
                </select>
              </div>
            </div>
            <div>
              <label class="muted">私密备注（仅自己后台可见，访客看不到）</label>
              <input id="l-note" type="text" placeholder="例如：作品集里的项目短链" />
            </div>
            <button class="btn btn-primary" type="submit">生成短链</button>
            <p id="l-msg" class="muted" style="margin:0;" hidden></p>
          </form>
        </section>

        <!-- 右：新建零知识端到端加密密信 -->
        <section class="card">
          <h2 style="font-size:16px;">发送零知识端到端加密密信</h2>
          <p class="muted" style="margin-top:0;">内容在当前浏览器用 AES-GCM-256 加密后再上传，密钥只留在网址 <code>#</code> 后面，连服务器数据库也无法解密。</p>
          <form id="vault-form" style="display:flex;flex-direction:column;gap:10px;">
            <input id="v-new-title" type="text" placeholder="标题或文件名（一并加密，如：服务器临时密钥）" />
            <textarea id="v-new-body" rows="3" placeholder="输入要加密传送的文字、配置或代码片段..." required></textarea>
            <div class="vault-opts">
              <div>
                <label class="muted">销毁条件</label>
                <select id="v-max-views">
                  <option value="1">看 1 次即焚</option>
                  <option value="3">最多看 3 次</option>
                  <option value="5">最多看 5 次</option>
                  <option value="0">期内不限次</option>
                </select>
              </div>
              <div>
                <label class="muted">自动过期销毁</label>
                <select id="v-ttl-min">
                  <option value="60">1 小时</option>
                  <option value="1440" selected>24 小时</option>
                  <option value="10080">7 天</option>
                </select>
              </div>
              <div>
                <label class="muted">附加口令（可选）</label>
                <input id="v-new-pass" type="password" placeholder="留空则免口令" />
              </div>
            </div>
            <button class="btn btn-primary" type="submit">在浏览器加密并生成私密链接</button>
          </form>
          <div id="v-created-box" hidden style="margin-top:10px;background:#060c16;border:1px solid var(--border);border-radius:9px;padding:10px;">
            <div class="muted" style="font-size:12px;margin-bottom:4px;">已生成一次性解密链接（<code>#</code> 后面的密钥服务器没有存档，请立即复制）：</div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <input id="v-share-url" type="text" readonly style="min-width:0;flex:1;" />
              <button id="btn-copy-vurl" class="btn" type="button">复制</button>
              <button id="btn-toggle-vqr" class="btn" type="button">收起二维码</button>
            </div>
            <div id="v-qr-wrap" style="margin-top:10px;display:flex;flex-direction:column;align-items:center;gap:6px;">
              <div id="v-qr-svg" class="qr-inline-box" style="margin-top:0;"></div>
              <span class="muted" style="font-size:12px;color:#7dd3fc;">浏览器本地离线生成二维码，# 后密钥未发往任何服务器</span>
            </div>
          </div>
        </section>
      </div>

      <!-- 最近 14 天真人点击趋势 -->
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px;">
          <h2 style="font-size:15.5px;">最近 14 天短链真人访问趋势</h2>
          <span id="summary-stats" class="muted"></span>
        </div>
        <div class="trend-scroll">
          <div id="trend-chart" class="trend-bars"></div>
        </div>
      </section>

      <!-- 短链列表 -->
      <section class="card">
        <h2 style="font-size:16px;margin-bottom:10px;">短链列表与访问统计</h2>
        <div id="links-list"></div>
      </section>

      <!-- 单条短链点击明细抽屉 -->
      <section id="clicks-drawer" class="card" hidden>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 id="drawer-title" style="font-size:15.5px;">访问明细</h3>
          <button id="btn-close-drawer" class="btn" type="button">收起</button>
        </div>
        <div style="overflow-x:auto;">
          <table>
            <thead>
              <tr>
                <th>访问时间</th>
                <th>类型</th>
                <th>设备与打开环境</th>
                <th>来源页面</th>
                <th>地区</th>
                <th>匿名访客指纹</th>
              </tr>
            </thead>
            <tbody id="drawer-tbody"></tbody>
          </table>
        </div>
      </section>

      <!-- 尚未销毁的密信信封列表 -->
      <section class="card">
        <h2 style="font-size:16px;margin-bottom:4px;">待拆封的加密密信信封</h2>
        <p class="muted" style="margin-top:0;">服务器只存密文长度与过期时间，看不到标题、正文与密钥；你可以随时手动提前销毁。</p>
        <div id="vaults-list"></div>
      </section>
    </main>
  </div>

  <script type="module">
    import { renderQrSvg } from '/assets/qr.js';

    const $ = (id) => document.getElementById(id);

    function esc(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function bytesToB64url(bytes) {
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    }

    function fmtTime(ms) {
      if (!ms) return '从未';
      const d = new Date(ms);
      return d.toLocaleString('zh-CN', { hour12: false });
    }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        ...opts,
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    }

    async function boot() {
      const me = await api('/api/auth/me');
      if (me.data.authenticated) {
        $('login-view').hidden = true;
        $('app-view').hidden = false;
        $('top-user').hidden = false;
        await refreshAll();
      } else {
        $('login-view').hidden = false;
        $('app-view').hidden = true;
        $('top-user').hidden = true;
      }
    }

    $('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('login-err').hidden = true;
      const res = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ password: $('login-pwd').value }),
      });
      if (!res.ok) {
        $('login-err').textContent = res.data.error || '登录失败';
        $('login-err').hidden = false;
        return;
      }
      $('login-pwd').value = '';
      await boot();
    });

    $('btn-logout').addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' });
      await boot();
    });

    $('btn-refresh').addEventListener('click', refreshAll);

    async function refreshAll() {
      const [lRes, vRes] = await Promise.all([api('/api/links'), api('/api/vaults')]);
      if (lRes.status === 401) return boot();
      renderLinks(lRes.data.links || [], lRes.data.trend14d || []);
      renderVaults(vRes.data.vaults || []);
    }

    function renderLinks(links, trend) {
      const totalHuman = links.reduce((s, x) => s + (x.human_clicks || 0), 0);
      const totalBot = links.reduce((s, x) => s + (x.bot_hits || 0), 0);
      $('summary-stats').textContent = '共 ' + links.length + ' 条短链 · 累计真人点击 ' + totalHuman + ' 次（另拦下聊天预览/爬虫 ' + totalBot + ' 次）';

      const maxDay = Math.max(1, ...trend.map((d) => d.human));
      $('trend-chart').innerHTML = trend.map((d) => {
        const hPct = Math.max(4, Math.round((d.human / maxDay) * 64));
        const humanCount = Number(d.human) || 0;
        const botCount = Number(d.bot) || 0;
        return '<div class="bar-col" title="' + esc(d.date + ': 真人 ' + humanCount + ' 次，预览/爬虫 ' + botCount + ' 次') + '">'
          + '<span style="font-size:10px;color:#7dd3fc;">' + (humanCount || '') + '</span>'
          + '<div class="bar-fill" style="height:' + (humanCount ? hPct : 2) + 'px;opacity:' + (humanCount ? 1 : 0.25) + '"></div>'
          + '<span class="bar-lbl">' + esc(String(d.date || '').slice(5)) + '</span>'
          + '</div>';
      }).join('');

      if (!links.length) {
        $('links-list').innerHTML = '<p class="muted">还没有创建短链，在上方填一个目标网址即可生成。</p>';
        return;
      }

      $('links-list').innerHTML = links.map((l) => {
        const fullUrl = location.origin + '/' + l.slug;
        const expired = l.expires_at > 0 && l.expires_at <= Date.now();
        const statusBadge = !l.enabled
          ? '<span class="badge badge-off">已暂停</span>'
          : (expired ? '<span class="badge badge-warn">已过期</span>' : '<span class="badge badge-ok">启用中</span>');
        return '<div class="link-block">'
          + '<div class="link-item">'
          + '<div class="link-main">'
          + '  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">'
          + '    <a class="link-slug" href="/' + encodeURIComponent(l.slug) + '" target="_blank" rel="noopener">/' + esc(l.slug) + '</a>'
          +      statusBadge
          +      (l.note ? '<span class="muted">· ' + esc(l.note) + '</span>' : '')
          + '  </div>'
          + '  <div class="muted" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:620px;">目标：' + esc(l.target_url) + '</div>'
          + '  <div class="muted" style="font-size:12px;">真人点击 <strong style="color:#e2e8f0">' + Number(l.human_clicks || 0) + '</strong> 次（独立访客 ' + Number(l.unique_visitors || 0) + ' 人） · 聊天预览/爬虫 ' + Number(l.bot_hits || 0) + ' 次 · 最近点击：' + esc(fmtTime(l.last_clicked_at)) + '</div>'
          + '</div>'
          + '<div style="display:flex;gap:6px;flex-wrap:wrap;">'
          + '  <button class="btn" type="button" data-copy="' + esc(fullUrl) + '">复制短链</button>'
          + '  <button class="btn" type="button" data-qr="' + esc(fullUrl) + '" data-qr-slug="' + esc(l.slug) + '">二维码</button>'
          + '  <button class="btn" type="button" data-detail="' + esc(l.slug) + '">访问明细</button>'
          + '  <button class="btn" type="button" data-toggle="' + esc(l.slug) + '" data-en="' + esc(l.enabled) + '">' + (l.enabled ? '暂停' : '恢复') + '</button>'
          + '  <button class="btn btn-danger" type="button" data-del="' + esc(l.slug) + '">删除</button>'
          + '</div>'
          + '</div>'
          + '<div class="link-qr-holder" data-qr-holder="' + esc(l.slug) + '" hidden></div>'
          + '</div>';
      }).join('');
    }

    $('links-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.copy) {
        await navigator.clipboard?.writeText(btn.dataset.copy);
        const orig = btn.textContent;
        btn.textContent = '已复制';
        setTimeout(() => { btn.textContent = orig; }, 1200);
      } else if (btn.dataset.qr) {
        const block = btn.closest('.link-block');
        const holder = block ? block.querySelector('.link-qr-holder') : null;
        if (!holder) return;
        if (!holder.hidden) {
          holder.hidden = true;
          btn.textContent = '二维码';
          return;
        }
        try {
          const svg = renderQrSvg(btn.dataset.qr, { size: 156, margin: 3, dark: '#070e1a', light: '#ffffff' });
          holder.innerHTML = '<div class="qr-inline-box">'
            + svg
            + '<span class="muted" style="font-size:11.5px;">本地离线生成 · 扫码打开 /' + esc(btn.dataset.qrSlug || '') + '</span>'
            + '</div>';
          holder.hidden = false;
          btn.textContent = '收起二维码';
        } catch (err) {
          alert(err.message || '二维码生成失败');
        }
      } else if (btn.dataset.toggle) {
        const en = btn.dataset.en !== '1';
        await api('/api/links/' + encodeURIComponent(btn.dataset.toggle), {
          method: 'PATCH',
          body: JSON.stringify({ enabled: en }),
        });
        await refreshAll();
      } else if (btn.dataset.del) {
        if (!confirm('确认删除短链 /' + btn.dataset.del + ' 及其统计记录？')) return;
        await api('/api/links/' + encodeURIComponent(btn.dataset.del), { method: 'DELETE' });
        $('clicks-drawer').hidden = true;
        await refreshAll();
      } else if (btn.dataset.detail) {
        const res = await api('/api/links/' + encodeURIComponent(btn.dataset.detail) + '/clicks');
        if (!res.ok) return;
        $('drawer-title').textContent = '短链 /' + btn.dataset.detail + ' 最近访问明细';
        const evs = res.data.events || [];
        $('drawer-tbody').innerHTML = evs.length ? evs.map((ev) => (
          '<tr>'
          + '<td>' + esc(fmtTime(ev.clicked_at)) + '</td>'
          + '<td>' + (ev.is_bot ? '<span class="badge badge-off">预览/爬虫</span>' : '<span class="badge badge-ok">真人点击</span>') + '</td>'
          + '<td>' + esc(ev.device + ' · ' + ev.browser) + '</td>'
          + '<td>' + esc(ev.referer_host) + '</td>'
          + '<td>' + esc(ev.region) + '</td>'
          + '<td style="font-family:monospace;">#' + esc(ev.visitor_hash) + '</td>'
          + '</tr>'
        )).join('') : '<tr><td colspan="6" class="muted">暂无访问记录</td></tr>';
        $('clicks-drawer').hidden = false;
        $('clicks-drawer').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    $('btn-close-drawer').addEventListener('click', () => { $('clicks-drawer').hidden = true; });

    $('link-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      $('l-msg').hidden = true;
      const res = await api('/api/links', {
        method: 'POST',
        body: JSON.stringify({
          targetUrl: $('l-url').value,
          slug: $('l-slug').value,
          note: $('l-note').value,
          ttlHours: Number($('l-ttl').value),
        }),
      });
      if (!res.ok) {
        $('l-msg').textContent = res.data.error || '创建失败';
        $('l-msg').style.color = 'var(--rose)';
        $('l-msg').hidden = false;
        return;
      }
      const shortUrl = location.origin + '/' + res.data.slug;
      navigator.clipboard?.writeText(shortUrl).catch(() => {});
      $('l-url').value = '';
      $('l-slug').value = '';
      $('l-note').value = '';
      $('l-msg').textContent = '已创建并复制到剪贴板：' + shortUrl;
      $('l-msg').style.color = 'var(--emerald)';
      $('l-msg').hidden = false;
      await refreshAll();
    });

    // 浏览器端零知识加密上传
    $('vault-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payload = JSON.stringify({
        title: $('v-new-title').value.trim() || '加密密信',
        content: $('v-new-body').value,
      });
      const pass = $('v-new-pass').value;
      const urlKeyBytes = crypto.getRandomValues(new Uint8Array(32)); // 256-bit 随机主密钥
      const ivBytes = crypto.getRandomValues(new Uint8Array(12));
      let saltB64 = '';
      let aesKey;

      if (pass) {
        const saltBytes = crypto.getRandomValues(new Uint8Array(16));
        saltB64 = bytesToB64url(saltBytes);
        const enc = new TextEncoder();
        const passBytes = enc.encode(pass);
        const combined = new Uint8Array(urlKeyBytes.length + passBytes.length);
        combined.set(urlKeyBytes, 0);
        combined.set(passBytes, urlKeyBytes.length);
        const baseKey = await crypto.subtle.importKey('raw', combined, 'PBKDF2', false, ['deriveKey']);
        aesKey = await crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: saltBytes, iterations: 150000, hash: 'SHA-256' },
          baseKey,
          { name: 'AES-GCM', length: 256 },
          false,
          ['encrypt']
        );
      } else {
        aesKey = await crypto.subtle.importKey('raw', urlKeyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
      }

      const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: ivBytes },
        aesKey,
        new TextEncoder().encode(payload)
      );

      const res = await api('/api/vault', {
        method: 'POST',
        body: JSON.stringify({
          ciphertext: bytesToB64url(new Uint8Array(cipherBuf)),
          iv: bytesToB64url(ivBytes),
          salt: saltB64,
          hasPassphrase: Boolean(pass),
          maxViews: Number($('v-max-views').value),
          ttlMinutes: Number($('v-ttl-min').value),
        }),
      });

      if (!res.ok) {
        alert(res.data.error || '上传密文失败');
        return;
      }

      const shareUrl = location.origin + '/v/' + res.data.id + '#' + bytesToB64url(urlKeyBytes);
      $('v-share-url').value = shareUrl;
      try {
        $('v-qr-svg').innerHTML = renderQrSvg(shareUrl, { size: 176, margin: 3, dark: '#070e1a', light: '#ffffff' });
        $('v-qr-wrap').hidden = false;
        $('btn-toggle-vqr').textContent = '收起二维码';
      } catch {
        $('v-qr-wrap').hidden = true;
        $('btn-toggle-vqr').textContent = '显示扫码二维码';
      }
      $('v-created-box').hidden = false;
      $('v-new-body').value = '';
      $('v-new-pass').value = '';
      navigator.clipboard?.writeText(shareUrl).catch(() => {});
      await refreshAll();
    });

    $('btn-copy-vurl').addEventListener('click', () => {
      navigator.clipboard?.writeText($('v-share-url').value);
      $('btn-copy-vurl').textContent = '已复制';
      setTimeout(() => { $('btn-copy-vurl').textContent = '复制'; }, 1200);
    });

    $('btn-toggle-vqr').addEventListener('click', () => {
      const wrap = $('v-qr-wrap');
      if (!wrap.hidden) {
        wrap.hidden = true;
        $('btn-toggle-vqr').textContent = '显示扫码二维码';
      } else {
        const shareUrl = $('v-share-url').value;
        if (shareUrl && !$('v-qr-svg').innerHTML) {
          $('v-qr-svg').innerHTML = renderQrSvg(shareUrl, { size: 176, margin: 3, dark: '#070e1a', light: '#ffffff' });
        }
        wrap.hidden = false;
        $('btn-toggle-vqr').textContent = '收起二维码';
      }
    });

    function renderVaults(vaults) {
      if (!vaults.length) {
        $('vaults-list').innerHTML = '<p class="muted">当前没有待拆封的密信信封。</p>';
        return;
      }
      $('vaults-list').innerHTML = vaults.map((v) => {
        const rem = v.max_views > 0 ? ('剩余 ' + Math.max(0, v.max_views - v.views_used) + '/' + v.max_views + ' 次') : '不限次数';
        return '<div class="link-block"><div class="link-item">'
          + '<div class="link-main">'
          + '  <strong style="font-family:monospace;color:#7dd3fc;">/v/' + esc(v.id) + '</strong> '
          +    (v.has_passphrase ? '<span class="badge badge-warn">含附加口令</span>' : '<span class="badge badge-ok">仅链接密钥</span>')
          + '  <div class="muted" style="font-size:12px;">密文体积 ' + Number(v.cipher_len || 0) + ' 字节 · ' + esc(rem) + ' · 过期时间：' + esc(fmtTime(v.expires_at)) + '</div>'
          + '</div>'
          + '<button class="btn btn-danger" type="button" data-burn="' + esc(v.id) + '">立即销毁密文</button>'
          + '</div></div>';
      }).join('');
    }

    $('vaults-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-burn]');
      if (!btn) return;
      await api('/api/vault/' + encodeURIComponent(btn.dataset.burn), { method: 'DELETE' });
      await refreshAll();
    });

    boot();
  </script>
</body>
</html>`;
}
