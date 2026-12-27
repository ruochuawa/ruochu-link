import { renderDashboardHtml, renderVaultViewHtml, renderNotFoundHtml } from './ui.js';
import { QR_CLIENT_MODULE_JS } from './qr.js';

const enc = new TextEncoder();
const COOKIE_NAME = 'ruochu_link_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 3600;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILS = 5;
const MAX_BODY_BYTES = 512 * 1024;
const RESERVED_SLUGS = new Set(['api', 'v', 'assets', 'qr.js', 'favicon.ico', 'robots.txt', 'login', 'admin']);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

let schemaReadyDb = new WeakSet();

async function ensureSchema(db) {
  if (schemaReadyDb.has(db)) return;
  const stmts = [
    `CREATE TABLE IF NOT EXISTS short_links (
      slug TEXT PRIMARY KEY,
      target_url TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      human_clicks INTEGER NOT NULL DEFAULT 0,
      bot_hits INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL DEFAULT 0,
      last_clicked_at INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_links_created ON short_links(created_at DESC)`,
    `CREATE TABLE IF NOT EXISTS click_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL,
      clicked_at INTEGER NOT NULL,
      is_bot INTEGER NOT NULL DEFAULT 0,
      device TEXT NOT NULL DEFAULT '',
      browser TEXT NOT NULL DEFAULT '',
      referer_host TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL DEFAULT '',
      visitor_hash TEXT NOT NULL DEFAULT ''
    )`,
    `CREATE INDEX IF NOT EXISTS idx_clicks_slug_time ON click_events(slug, clicked_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_clicks_time ON click_events(clicked_at DESC)`,
    `CREATE TABLE IF NOT EXISTS vaults (
      id TEXT PRIMARY KEY,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      salt TEXT NOT NULL DEFAULT '',
      has_passphrase INTEGER NOT NULL DEFAULT 0,
      syntax_hint TEXT NOT NULL DEFAULT 'plain',
      max_views INTEGER NOT NULL DEFAULT 1,
      views_used INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_vaults_expires ON vaults(expires_at)`,
    `CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
  ];
  for (const sql of stmts) {
    await db.prepare(sql).run();
  }
  schemaReadyDb.add(db);
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function html(markup, status = 200) {
  return new Response(markup, {
    status,
    headers: {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomSlug(len = 6) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

function randomVaultId() {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

function b64urlEncode(str) {
  const bytes = enc.encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

async function signSession(secret) {
  const payload = b64urlEncode(JSON.stringify({ role: 'owner', exp: Date.now() + SESSION_MAX_AGE_SEC * 1000 }));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return `${payload}.${toHex(sig)}`;
}

async function verifySession(token, secret) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = toHex(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
  if (!constantTimeEqual(sig, expected)) return false;
  try {
    const data = JSON.parse(b64urlDecode(payload));
    return Boolean(data && data.role === 'owner' && data.exp > Date.now());
  } catch {
    return false;
  }
}

function parseCookies(request) {
  const raw = request.headers.get('Cookie') || '';
  const map = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        map[k] = decodeURIComponent(v);
      } catch {
        map[k] = v;
      }
    }
  }
  return map;
}

async function isAuthenticated(request, env) {
  const secret = env.SESSION_SECRET || env.MASTER_PASSWORD;
  if (!secret) return false;
  const cookies = parseCookies(request);
  if (cookies[COOKIE_NAME] && (await verifySession(cookies[COOKIE_NAME], secret))) return true;
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return verifySession(auth.slice(7).trim(), secret);
  return false;
}

/** 归一化网络地址（IPv6 取前 4 段 /64 前缀，防止换后半段绕过限次） */
function normalizeNetworkKey(rawIp) {
  const ip = String(rawIp || 'unknown').trim().toLowerCase();
  if (!ip.includes(':')) return ip;
  const parts = ip.split('::');
  let left = parts[0] ? parts[0].split(':') : [];
  let right = parts.length > 1 && parts[1] ? parts[1].split(':') : [];
  const fill = Math.max(0, 8 - left.length - right.length);
  const full = [...left, ...Array(fill).fill('0'), ...right].map((x) => x.padStart(4, '0'));
  return full.slice(0, 4).join(':');
}

function getClientIp(request, env = {}) {
  const mode = String(env.IP_MODE || 'cloudflare').trim().toLowerCase();
  if (mode === 'caddy') {
    const xff = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
    const xri = (request.headers.get('X-Real-IP') || '').trim();
    return xff || xri || '0.0.0.0';
  }
  if (mode === 'local') {
    const cf = (request.headers.get('CF-Connecting-IP') || '').trim();
    const xff = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
    const xri = (request.headers.get('X-Real-IP') || '').trim();
    return cf || xff || xri || '127.0.0.1';
  }
  return (request.headers.get('CF-Connecting-IP') || '').trim() || '0.0.0.0';
}

function isHttpsRequest(request, env = {}) {
  const url = new URL(request.url);
  if (url.protocol === 'https:') return true;
  if (env.TRUST_FORWARDED_PROTO === '1') {
    const proto = (request.headers.get('X-Forwarded-Proto') || '').split(',')[0].trim().toLowerCase();
    return proto === 'https';
  }
  return false;
}

async function checkRateLimit(db, key) {
  const now = Date.now();
  const row = await db.prepare('SELECT count, expires_at FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || row.expires_at <= now) return { blocked: false };
  if (row.count >= RATE_MAX_FAILS) {
    const mins = Math.max(1, Math.ceil((row.expires_at - now) / 60000));
    return { blocked: true, waitMinutes: mins };
  }
  return { blocked: false };
}

async function recordFail(db, key) {
  const now = Date.now();
  const nextExp = now + RATE_WINDOW_MS;
  const row = await db.prepare(
    `INSERT INTO rate_limits (key, count, expires_at)
     VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE
         WHEN rate_limits.expires_at <= ? THEN 1
         WHEN rate_limits.count >= ? THEN rate_limits.count
         ELSE rate_limits.count + 1
       END,
       expires_at = CASE
         WHEN rate_limits.expires_at <= ? THEN excluded.expires_at
         ELSE rate_limits.expires_at
       END
     RETURNING count, expires_at`
  ).bind(key, nextExp, now, RATE_MAX_FAILS, now).first();
  return row ? Number(row.count) : 1;
}

async function clearRateLimit(db, key) {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}

/** 识别聊天软件预抓取爬虫 vs 真人浏览器设备 */
function classifyVisitor(request) {
  const ua = request.headers.get('User-Agent') || '';
  const purpose = (request.headers.get('Sec-Purpose') || request.headers.get('Purpose') || request.headers.get('X-Moz') || '').toLowerCase();

  if (purpose.includes('prefetch') || purpose.includes('preview')) {
    return { isBot: true, device: '预加载探测', browser: '链接预取' };
  }

  const botRegex = /bot|spider|crawler|slurp|facebookexternalhit|twitterbot|slackbot|telegrambot|discordbot|whatsapp|curl\/|wget\/|python-requests|go-http-client|headlesschrome|dingtalkbot|larkurlpreview/i;
  if (!ua || botRegex.test(ua)) {
    return { isBot: true, device: '自动预览/爬虫', browser: ua.slice(0, 28) || '未知程序' };
  }

  let device = '电脑';
  if (/ipad|tablet/i.test(ua)) device = '平板';
  else if (/iphone|ipod/i.test(ua)) device = '苹果手机';
  else if (/android/i.test(ua)) device = '安卓设备';

  let browser = '浏览器';
  if (/micromessenger/i.test(ua)) browser = '微信内打开';
  else if (/qq\//i.test(ua)) browser = 'QQ 内打开';
  else if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) browser = 'Chrome';
  else if (/firefox\//i.test(ua)) browser = 'Firefox';
  else if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) browser = 'Safari';

  return { isBot: false, device, browser };
}

async function computeAnonymousVisitorHash(request, env) {
  const ipKey = normalizeNetworkKey(getClientIp(request, env));
  const ua = (request.headers.get('User-Agent') || '').slice(0, 120);
  const salt = (env.SESSION_SECRET || env.MASTER_PASSWORD || 'ruochu-anon').slice(0, 16);
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${salt}::${ipKey}::${ua}`));
  return toHex(digest).slice(0, 10);
}

function extractRefererHost(request) {
  const ref = request.headers.get('Referer') || '';
  if (!ref) return '直接打开';
  try {
    return new URL(ref).hostname || '直接打开';
  } catch {
    return '直接打开';
  }
}

function validateTargetUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

async function purgeExpired(db) {
  const now = Date.now();
  await db.prepare('DELETE FROM vaults WHERE expires_at <= ?').bind(now).run();
  await db.prepare('DELETE FROM rate_limits WHERE expires_at <= ?').bind(now).run();
}

export default {
  async fetch(request, env) {
    const contentLength = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return json({ error: '请求体过大' }, 413);
    }

    const db = env.DB;
    if (!db) return json({ error: '未绑定数据库 DB' }, 500);
    await ensureSchema(db);

    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    // ==================== 公开页面与静态离线模块 ====================
    if (method === 'GET' && path === '/') {
      return html(renderDashboardHtml(env.SITE_DOMAIN || url.host));
    }

    if (method === 'GET' && (path === '/assets/qr.js' || path === '/qr.js')) {
      return new Response(QR_CLIENT_MODULE_JS, {
        status: 200,
        headers: {
          ...SECURITY_HEADERS,
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (method === 'GET' && path === '/robots.txt') {
      return new Response('User-agent: *\nDisallow: /\n', {
        status: 200,
        headers: {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (method === 'GET' && path.startsWith('/v/')) {
      const id = path.slice(3).trim();
      if (!/^[a-zA-Z0-9_-]{6,40}$/.test(id)) return html(renderNotFoundHtml('密信编号格式无效'), 404);
      return html(renderVaultViewHtml(id));
    }

    // ==================== 公开密信查询与拆封接口 ====================
    if (path.startsWith('/api/vault/') && (path.endsWith('/meta') || path.endsWith('/open'))) {
      await purgeExpired(db);
      const parts = path.split('/').filter(Boolean); // ['api', 'vault', id, action]
      const id = parts[2] || '';
      const action = parts[3] || '';

      if (method === 'GET' && action === 'meta') {
        const row = await db.prepare(
          'SELECT id, has_passphrase, syntax_hint, max_views, views_used, expires_at FROM vaults WHERE id = ?'
        ).bind(id).first();
        if (!row || row.expires_at <= Date.now() || (row.max_views > 0 && row.views_used >= row.max_views)) {
          return json({ exists: false }, 404);
        }
        return json({
          exists: true,
          hasPassphrase: Boolean(row.has_passphrase),
          syntaxHint: row.syntax_hint,
          maxViews: row.max_views,
          remainingViews: row.max_views > 0 ? Math.max(0, row.max_views - row.views_used) : null,
          expiresAt: row.expires_at,
        });
      }

      if (method === 'POST' && action === 'open') {
        const now = Date.now();
        const row = await db.prepare(
          `UPDATE vaults
              SET views_used = views_used + 1
            WHERE id = ?
              AND expires_at > ?
              AND (max_views = 0 OR views_used < max_views)
            RETURNING ciphertext, iv, salt, has_passphrase, syntax_hint, max_views, views_used`
        ).bind(id, now).first();
        if (!row) {
          return json({ error: '这封密信已销毁或已过期' }, 410);
        }

        const burnedNow = row.max_views > 0 && row.views_used >= row.max_views;
        if (burnedNow) {
          await db.prepare('DELETE FROM vaults WHERE id = ? AND max_views > 0 AND views_used >= max_views').bind(id).run();
        }
        return json({
          ciphertext: row.ciphertext,
          iv: row.iv,
          salt: row.salt,
          hasPassphrase: Boolean(row.has_passphrase),
          syntaxHint: row.syntax_hint,
          burnedNow,
          remainingViews: row.max_views > 0 ? Math.max(0, row.max_views - row.views_used) : null,
        });
      }
    }

    // ==================== 登录与防爆破限次 ====================
    if (path === '/api/auth/me' && method === 'GET') {
      return json({ authenticated: await isAuthenticated(request, env) });
    }

    if (path === '/api/auth/login' && method === 'POST') {
      const master = env.MASTER_PASSWORD;
      if (!master) return json({ error: '服务端尚未设置主密码 MASTER_PASSWORD' }, 500);

      const rateKey = `login:${normalizeNetworkKey(getClientIp(request, env))}`;
      const limit = await checkRateLimit(db, rateKey);
      if (limit.blocked) {
        return json({ error: `试错次数太多，请 ${limit.waitMinutes} 分钟后再试` }, 429);
      }

      let body = {};
      try { body = await request.json(); } catch {}
      const pwd = String(body.password || '');

      if (!constantTimeEqual(pwd, master)) {
        const fails = await recordFail(db, rateKey);
        if (fails >= RATE_MAX_FAILS) {
          return json({ error: '试错次数太多，请 15 分钟后再试' }, 429);
        }
        return json({ error: '主密码不正确' }, 401);
      }

      await clearRateLimit(db, rateKey);
      const token = await signSession(env.SESSION_SECRET || master);
      const secureFlag = isHttpsRequest(request, env) ? '; Secure' : '';
      return json(
        { ok: true },
        200,
        { 'Set-Cookie': `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_MAX_AGE_SEC}; HttpOnly; SameSite=Lax${secureFlag}` }
      );
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      const secureFlag = isHttpsRequest(request, env) ? '; Secure' : '';
      return json(
        { ok: true },
        200,
        { 'Set-Cookie': `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secureFlag}` }
      );
    }

    // ==================== 需要主人登录的管理接口 ====================
    if (path.startsWith('/api/')) {
      if (!(await isAuthenticated(request, env))) {
        return json({ error: '请先输入主密码登录' }, 401);
      }
      await purgeExpired(db);

      // 1. 短链列表与 14 天趋势
      if (path === '/api/links' && method === 'GET') {
        const linksRes = await db.prepare(
          `SELECT l.*,
            (SELECT COUNT(DISTINCT visitor_hash) FROM click_events c WHERE c.slug = l.slug AND c.is_bot = 0) AS unique_visitors
           FROM short_links l
           ORDER BY l.created_at DESC`
        ).all();
        const links = linksRes.results || [];

        const since = Date.now() - 14 * 24 * 3600 * 1000;
        const recentRes = await db.prepare(
          'SELECT clicked_at, is_bot FROM click_events WHERE clicked_at >= ?'
        ).bind(since).all();

        const dayMap = {};
        for (let d = 13; d >= 0; d--) {
          const dayStr = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
          dayMap[dayStr] = { date: dayStr, human: 0, bot: 0 };
        }
        for (const ev of (recentRes.results || [])) {
          const dayStr = new Date(ev.clicked_at).toISOString().slice(0, 10);
          if (dayMap[dayStr]) {
            if (ev.is_bot) dayMap[dayStr].bot++;
            else dayMap[dayStr].human++;
          }
        }

        return json({ links, trend14d: Object.values(dayMap) });
      }

      // 2. 新建短链
      if (path === '/api/links' && method === 'POST') {
        let body = {};
        try { body = await request.json(); } catch {}
        const targetUrl = validateTargetUrl(body.targetUrl);
        if (!targetUrl) return json({ error: '目标网址必须以 http:// 或 https:// 开头，且不得包含用户名或密码' }, 400);

        let slug = String(body.slug || '').trim();
        if (!slug) {
          for (let attempt = 0; attempt < 6; attempt++) {
            const candidate = randomSlug(5);
            const exists = await db.prepare('SELECT slug FROM short_links WHERE slug = ?').bind(candidate).first();
            if (!exists) { slug = candidate; break; }
          }
        }
        if (!/^[a-zA-Z0-9_-]{1,48}$/.test(slug) || RESERVED_SLUGS.has(slug.toLowerCase())) {
          return json({ error: '短链别名只能用字母、数字、横线或下划线（1~48 位），且不能用系统保留词' }, 400);
        }

        const existing = await db.prepare('SELECT slug FROM short_links WHERE slug = ?').bind(slug).first();
        if (existing) return json({ error: `短链 /${slug} 已经存在，请换一个名字` }, 409);

        const note = String(body.note || '').trim().slice(0, 160);
        const ttlHours = Number(body.ttlHours || 0);
        const now = Date.now();
        const expiresAt = ttlHours > 0 ? now + Math.round(ttlHours * 3600 * 1000) : 0;

        await db.prepare(
          'INSERT INTO short_links (slug, target_url, note, enabled, created_at, expires_at) VALUES (?, ?, ?, 1, ?, ?)'
        ).bind(slug, targetUrl, note, now, expiresAt).run();

        return json({ ok: true, slug, targetUrl, note, expiresAt }, 201);
      }

      // 3. 单条短链启停/删除/访问明细
      if (path.startsWith('/api/links/')) {
        const parts = path.split('/').filter(Boolean); // ['api', 'links', slug, maybe 'clicks']
        let slug = '';
        try {
          slug = decodeURIComponent(parts[2] || '');
        } catch {
          return json({ error: '短链路径编码无效' }, 404);
        }
        const sub = parts[3] || '';

        if (sub === 'clicks' && method === 'GET') {
          const link = await db.prepare('SELECT * FROM short_links WHERE slug = ?').bind(slug).first();
          if (!link) return json({ error: '短链不存在' }, 404);
          const evRes = await db.prepare(
            'SELECT clicked_at, is_bot, device, browser, referer_host, region, visitor_hash FROM click_events WHERE slug = ? ORDER BY clicked_at DESC LIMIT 80'
          ).bind(slug).all();
          return json({ link, events: evRes.results || [] });
        }

        if (!sub && method === 'PATCH') {
          let body = {};
          try { body = await request.json(); } catch {}
          const link = await db.prepare('SELECT * FROM short_links WHERE slug = ?').bind(slug).first();
          if (!link) return json({ error: '短链不存在' }, 404);

          const nextEnabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : link.enabled;
          const nextNote = typeof body.note === 'string' ? body.note.trim().slice(0, 160) : link.note;
          let nextUrl = link.target_url;
          if (body.targetUrl !== undefined) {
            const valid = validateTargetUrl(body.targetUrl);
            if (!valid) return json({ error: '目标网址无效' }, 400);
            nextUrl = valid;
          }

          await db.prepare(
            'UPDATE short_links SET enabled = ?, note = ?, target_url = ? WHERE slug = ?'
          ).bind(nextEnabled, nextNote, nextUrl, slug).run();
          return json({ ok: true });
        }

        if (!sub && method === 'DELETE') {
          await db.prepare('DELETE FROM click_events WHERE slug = ?').bind(slug).run();
          await db.prepare('DELETE FROM short_links WHERE slug = ?').bind(slug).run();
          return json({ ok: true });
        }
      }

      // 4. 创建零知识加密密信（服务器只收密文，不收密钥与明文）
      if (path === '/api/vault' && method === 'POST') {
        let body = {};
        try { body = await request.json(); } catch {}
        const ciphertext = String(body.ciphertext || '');
        const iv = String(body.iv || '');
        const salt = String(body.salt || '');
        const maxKb = Number(env.MAX_VAULT_KB || 256);

        if (!ciphertext || !iv) return json({ error: '缺少浏览器端加密密文或初始向量' }, 400);
        if (ciphertext.length > maxKb * 1400) {
          return json({ error: `密文体积超过上限（最大 ${maxKb} KB）` }, 413);
        }

        const maxViews = [0, 1, 3, 5, 10].includes(Number(body.maxViews)) ? Number(body.maxViews) : 1;
        const ttlMinutes = Math.max(5, Math.min(30 * 24 * 60, Number(body.ttlMinutes) || 1440));
        const syntaxHint = String(body.syntaxHint || 'plain').slice(0, 24);
        const hasPassphrase = body.hasPassphrase ? 1 : 0;
        const id = randomVaultId();
        const now = Date.now();
        const expiresAt = now + ttlMinutes * 60 * 1000;

        await db.prepare(
          `INSERT INTO vaults (id, ciphertext, iv, salt, has_passphrase, syntax_hint, max_views, views_used, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        ).bind(id, ciphertext, iv, salt, hasPassphrase, syntaxHint, maxViews, now, expiresAt).run();

        return json({ ok: true, id, expiresAt, maxViews }, 201);
      }

      // 5. 查看尚未销毁的密信信封列表（不含任何明文）与手动销毁
      if (path === '/api/vaults' && method === 'GET') {
        const res = await db.prepare(
          'SELECT id, has_passphrase, syntax_hint, max_views, views_used, created_at, expires_at, LENGTH(ciphertext) AS cipher_len FROM vaults ORDER BY created_at DESC'
        ).all();
        return json({ vaults: res.results || [] });
      }

      if (path.startsWith('/api/vault/') && method === 'DELETE') {
        const id = path.slice('/api/vault/'.length).trim();
        await db.prepare('DELETE FROM vaults WHERE id = ?').bind(id).run();
        return json({ ok: true });
      }

      return json({ error: '未知接口' }, 404);
    }

    // ==================== 短链跳转与访问记录 ====================
    if (method === 'GET' && path.length > 1 && !path.includes('/', 1)) {
      let slug = '';
      try {
        slug = decodeURIComponent(path.slice(1));
      } catch {
        return html(renderNotFoundHtml('短链路径编码无效'), 404);
      }
      const link = await db.prepare('SELECT * FROM short_links WHERE slug = ?').bind(slug).first();

      if (!link) return html(renderNotFoundHtml(`短链 /${slug} 不存在`), 404);
      if (!link.enabled) return html(renderNotFoundHtml(`短链 /${slug} 已被主人暂停`), 410);
      if (link.expires_at > 0 && link.expires_at <= Date.now()) {
        return html(renderNotFoundHtml(`短链 /${slug} 已过有效期`), 410);
      }

      const now = Date.now();
      const { isBot, device, browser } = classifyVisitor(request);
      const visitorHash = await computeAnonymousVisitorHash(request, env);
      const refererHost = extractRefererHost(request);
      const country = request.headers.get('CF-IPCountry') || request.cf?.country || '';
      const city = request.cf?.city || '';
      const region = [country, city].filter(Boolean).join(' ') || '本机/未知';

      await db.prepare(
        `INSERT INTO click_events (slug, clicked_at, is_bot, device, browser, referer_host, region, visitor_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(slug, now, isBot ? 1 : 0, device, browser, refererHost, region, visitorHash).run();

      if (isBot) {
        await db.prepare('UPDATE short_links SET bot_hits = bot_hits + 1 WHERE slug = ?').bind(slug).run();
      } else {
        await db.prepare('UPDATE short_links SET human_clicks = human_clicks + 1, last_clicked_at = ? WHERE slug = ?')
          .bind(now, slug).run();
      }

      return new Response(null, {
        status: 302,
        headers: {
          ...SECURITY_HEADERS,
          Location: link.target_url,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }

    return html(renderNotFoundHtml('没有找到这个页面'), 404);
  },

  async scheduled(_event, env) {
    if (env.DB) {
      await ensureSchema(env.DB);
      await purgeExpired(env.DB);
    }
  },
};
