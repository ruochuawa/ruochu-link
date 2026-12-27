// 本机自动化测试（使用内存数据库，不联网，不碰任何线上服务）
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { createSqliteD1Adapter } from '../local-server.mjs';

function makeTestEnv() {
  const db = createSqliteD1Adapter(':memory:');
  return {
    db,
    env: {
      DB: db,
      SITE_DOMAIN: 'link.test',
      MASTER_PASSWORD: 'test-only-password-2026',
      MAX_VAULT_KB: '256',
    },
  };
}

async function call(env, path, { method = 'GET', body, ip = '10.0.0.1', ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0', cookie = '', extraHeaders = {} } = {}) {
  const headers = {
    'CF-Connecting-IP': ip,
    'User-Agent': ua,
    ...extraHeaders,
  };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const req = new Request(`https://link.test${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  return worker.fetch(req, env);
}

test('主密码防爆破：连错 5 次锁定 15 分钟，锁定期间输对也不放行，且继续试错不顺延时间；IPv6 /64 防绕过', async () => {
  const { db, env } = makeTestEnv();

  for (let i = 0; i < 4; i++) {
    const r = await call(env, '/api/auth/login', { method: 'POST', body: { password: 'wrong' }, ip: '10.1.1.9' });
    assert.equal(r.status, 401);
  }
  const fifth = await call(env, '/api/auth/login', { method: 'POST', body: { password: 'wrong' }, ip: '10.1.1.9' });
  assert.equal(fifth.status, 429);

  // 第 6 次就算密码正确也处于锁定期
  const lockedOk = await call(env, '/api/auth/login', { method: 'POST', body: { password: env.MASTER_PASSWORD }, ip: '10.1.1.9' });
  assert.equal(lockedOk.status, 429);

  // 锁定期内继续试错，expires_at 不往后推
  const beforeExp = (await db.prepare('SELECT expires_at FROM rate_limits').first()).expires_at;
  await call(env, '/api/auth/login', { method: 'POST', body: { password: 'wrong' }, ip: '10.1.1.9' });
  const afterExp = (await db.prepare('SELECT expires_at FROM rate_limits').first()).expires_at;
  assert.equal(beforeExp, afterExp);

  // 另一个网络不受影响
  const otherIp = await call(env, '/api/auth/login', { method: 'POST', body: { password: env.MASTER_PASSWORD }, ip: '10.1.1.10' });
  assert.equal(otherIp.status, 200);

  // IPv6 同一 /64 前缀换后缀也算同一网络
  for (let i = 0; i < 5; i++) {
    await call(env, '/api/auth/login', { method: 'POST', body: { password: 'bad' }, ip: `2001:db8:abcd:1234::${i + 1}` });
  }
  const ipv6Bypass = await call(env, '/api/auth/login', {
    method: 'POST',
    body: { password: env.MASTER_PASSWORD },
    ip: '2001:db8:abcd:1234:9999:8888:7777:6666',
  });
  assert.equal(ipv6Bypass.status, 429);
});

test('短链创建、危险协议拦截、真人点击 vs 聊天预览爬虫分流统计、独立访客去重与暂停跳转', async () => {
  const { db, env } = makeTestEnv();
  const loginRes = await call(env, '/api/auth/login', { method: 'POST', body: { password: env.MASTER_PASSWORD } });
  const cookie = loginRes.headers.get('Set-Cookie').split(';')[0];

  // 拦截 javascript: 伪协议防止跨站脚本
  const badProto = await call(env, '/api/links', {
    method: 'POST',
    cookie,
    body: { slug: 'xss', targetUrl: 'javascript:alert(1)' },
  });
  assert.equal(badProto.status, 400);

  // 创建专属项目短链 /fpga
  const createRes = await call(env, '/api/links', {
    method: 'POST',
    cookie,
    body: { slug: 'fpga', targetUrl: 'https://github.com/ruochuawa/fpga-player', note: '项目链接' },
  });
  assert.equal(createRes.status, 201);

  // 1. 聊天软件链接预览爬虫访问 -> 正常 302 跳转，但只计入 bot_hits，不污染真人点击数
  const botHit = await call(env, '/fpga', { ua: 'TelegramBot (like TwitterBot)', ip: '203.0.113.5' });
  assert.equal(botHit.status, 302);
  assert.equal(botHit.headers.get('Location'), 'https://github.com/ruochuawa/fpga-player');

  // 2. 浏览器预取 Prefetch -> 也计入 bot_hits
  await call(env, '/fpga', { extraHeaders: { 'Sec-Purpose': 'prefetch' }, ip: '203.0.113.8' });

  // 3. 真人访客 A 连续点两次，真人访客 B 用手机微信点一次 -> 真人点击 3 次，独立访客 2 人，且数据库不存明文 IP
  await call(env, '/fpga', { ip: '198.51.100.22', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0' });
  await call(env, '/fpga', { ip: '198.51.100.22', ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/131.0' });
  await call(env, '/fpga', {
    ip: '198.51.100.99',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50',
  });

  const listRes = await call(env, '/api/links', { cookie });
  const listData = await listRes.json();
  const fpga = listData.links.find((x) => x.slug === 'fpga');
  assert.equal(fpga.human_clicks, 3);
  assert.equal(fpga.bot_hits, 2);
  assert.equal(fpga.unique_visitors, 2);

  // 核实数据库里完全没有存访客明文 IP
  const rawDump = JSON.stringify((await db.prepare('SELECT * FROM click_events').all()).results);
  assert.equal(rawDump.includes('198.51.100.22'), false);
  assert.equal(rawDump.includes('198.51.100.99'), false);

  // 暂停短链后返回 410
  await call(env, '/api/links/fpga', { method: 'PATCH', cookie, body: { enabled: false } });
  const pausedHit = await call(env, '/fpga');
  assert.equal(pausedHit.status, 410);
});

test('零知识端到端加密密信：数据库无明文、GET 预览不烧毁、POST 拆封 1 次后彻底物理删除', async () => {
  const { db, env } = makeTestEnv();
  const loginRes = await call(env, '/api/auth/login', { method: 'POST', body: { password: env.MASTER_PASSWORD } });
  const cookie = loginRes.headers.get('Set-Cookie').split(';')[0];

  // 模拟浏览器端 Web Crypto AES-GCM-256 加密
  const secretPlain = JSON.stringify({ title: '私有配置', content: 'SSH_TOKEN=super-secret-value-999' });
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBytes }, aesKey, new TextEncoder().encode(secretPlain));

  const toB64url = (u8) => Buffer.from(u8).toString('base64url');
  const createVault = await call(env, '/api/vault', {
    method: 'POST',
    cookie,
    body: {
      ciphertext: toB64url(new Uint8Array(cipherBuf)),
      iv: toB64url(ivBytes),
      salt: '',
      hasPassphrase: false,
      maxViews: 1,
      ttlMinutes: 60,
    },
  });
  assert.equal(createVault.status, 201);
  const { id } = await createVault.json();

  // 数据库里绝不含任何明文字样
  const dbRow = await db.prepare('SELECT * FROM vaults WHERE id = ?').bind(id).first();
  assert.ok(dbRow);
  assert.equal(JSON.stringify(dbRow).includes('super-secret-value-999'), false);

  // 微信/QQ 预抓取连续 GET /v/:id 和 GET /api/vault/:id/meta 多次，阅读次数依然是 0，不会被误烧毁！
  for (let i = 0; i < 3; i++) {
    assert.equal((await call(env, `/v/${id}`, { ua: 'MicroMessenger Preview' })).status, 200);
    const meta = await (await call(env, `/api/vault/${id}/meta`)).json();
    assert.equal(meta.remainingViews, 1);
  }

  // 真人点击“拆封”触发 POST /open：取回密文并触发阅后即焚物理删除
  const open1 = await call(env, `/api/vault/${id}/open`, { method: 'POST' });
  assert.equal(open1.status, 200);
  const openData = await open1.json();
  assert.equal(openData.burnedNow, true);

  // 本地用 keyBytes 解密还原，一字不差
  const decBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: Buffer.from(openData.iv, 'base64url') },
    aesKey,
    Buffer.from(openData.ciphertext, 'base64url')
  );
  assert.equal(new TextDecoder().decode(decBuf), secretPlain);

  // 数据库里该行已被彻底物理删除，第二次拆封返回 410
  const afterRow = await db.prepare('SELECT * FROM vaults WHERE id = ?').bind(id).first();
  assert.equal(afterRow, null);
  const open2 = await call(env, `/api/vault/${id}/open`, { method: 'POST' });
  assert.equal(open2.status, 410);
});
