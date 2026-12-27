// 使用 Node.js 26 内置的 node:sqlite 完整模拟 Cloudflare D1 接口，既可本机零依赖预览，也能直接跑在自己的服务器上
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import worker from './src/index.js';

export const MAX_BODY_BYTES = 512 * 1024;

export function createSqliteD1Adapter(dbPath = ':memory:') {
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL;');

  return {
    _raw: sqlite,
    prepare(sql) {
      let bound = [];
      const api = {
        bind(...args) {
          bound = args.map((v) => (v === undefined ? null : v));
          return api;
        },
        async first(colName) {
          const stmt = sqlite.prepare(sql);
          const row = stmt.get(...bound) || null;
          if (!row) return null;
          return colName ? row[colName] : row;
        },
        async all() {
          const stmt = sqlite.prepare(sql);
          const results = stmt.all(...bound);
          return { results, success: true };
        },
        async run() {
          const stmt = sqlite.prepare(sql);
          const info = stmt.run(...bound);
          return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
        },
      };
      return api;
    },
  };
}

export async function readBodyLimited(req, maxBytes = MAX_BODY_BYTES) {
  const declaredLen = Number(req.headers?.['content-length']);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    const err = new Error('请求体过大');
    err.statusCode = 413;
    throw err;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      const err = new Error('请求体过大');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

export function resolveStartupConfig(envVars = process.env) {
  const port = Number(envVars.PORT || 4179);
  const host = String(envVars.HOST || '127.0.0.1').trim();
  const rawMaster = String(envVars.MASTER_PASSWORD || '').trim();
  const requireMaster = envVars.REQUIRE_MASTER_PASSWORD === '1';
  const isLoopback = host === '127.0.0.1' || host === 'localhost';

  if (requireMaster && !rawMaster) {
    throw new Error('已启用 REQUIRE_MASTER_PASSWORD=1，必须通过环境变量 MASTER_PASSWORD 设置强主密码');
  }
  if (!isLoopback && !rawMaster) {
    throw new Error(`当前监听地址为 ${host}（非本机回环），拒绝使用默认预览口令，请先设置环境变量 MASTER_PASSWORD`);
  }

  return {
    port,
    host,
    masterPassword: rawMaster || 'ruochu-local-preview',
    usingDefaultPassword: !rawMaster,
    dbFile: envVars.DB_FILE || ':memory:',
    siteDomain: envVars.SITE_DOMAIN || `${host}:${port}`,
    maxVaultKb: envVars.MAX_VAULT_KB || '256',
    ipMode: envVars.IP_MODE || 'local',
    trustForwardedProto: envVars.TRUST_FORWARDED_PROTO || '0',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let cfg;
  try {
    cfg = resolveStartupConfig(process.env);
  } catch (err) {
    console.error(`[Ruochu Link 启动拒绝] ${err.message}`);
    process.exit(1);
  }

  const db = createSqliteD1Adapter(cfg.dbFile);
  const env = {
    DB: db,
    SITE_DOMAIN: cfg.siteDomain,
    MASTER_PASSWORD: cfg.masterPassword,
    SESSION_SECRET: process.env.SESSION_SECRET || '',
    MAX_VAULT_KB: cfg.maxVaultKb,
    IP_MODE: cfg.ipMode,
    TRUST_FORWARDED_PROTO: cfg.trustForwardedProto,
  };

  const server = http.createServer(async (req, res) => {
    try {
      const bodyBuf = req.method === 'GET' || req.method === 'HEAD'
        ? undefined
        : await readBodyLimited(req, MAX_BODY_BYTES);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (Array.isArray(v)) v.forEach((x) => headers.append(k, x));
        else if (v !== undefined) headers.set(k, v);
      }
      const url = `http://${req.headers.host || `${cfg.host}:${cfg.port}`}${req.url}`;
      const webReq = new Request(url, {
        method: req.method,
        headers,
        body: bodyBuf,
      });

      const webRes = await worker.fetch(webReq, env);
      res.statusCode = webRes.status;
      webRes.headers.forEach((val, key) => res.setHeader(key, val));
      const arr = Buffer.from(await webRes.arrayBuffer());
      res.end(arr);
    } catch (err) {
      if (err && err.statusCode === 413) {
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Connection', 'close');
        res.end(JSON.stringify({ error: '请求体过大' }));
        return;
      }
      console.error('[Ruochu Link 内部异常]', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify({ error: '服务器内部错误' }));
    }
  });

  server.requestTimeout = 15000;
  server.headersTimeout = 10000;

  server.listen(cfg.port, cfg.host, () => {
    const pwdHint = cfg.usingDefaultPassword ? ` (本机测试默认主密码: ${cfg.masterPassword})` : ' (已加载自定义主密码)';
    console.log(`Ruochu Link 服务已启动: http://${cfg.host}:${cfg.port}/${pwdHint}`);
  });
}
