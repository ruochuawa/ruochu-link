// 纯原生离线 QR Code 编码器（ISO/IEC 18004，Byte 模式，纠错等级 L，Version 1~10）
// 零依赖，无 DOM/Canvas，浏览器与 Node 均可直接生成矩阵或 SVG 字符串。

function createQrEncoder() {
const ECC_LEVEL_L_BITS = 0b01;
const FORMAT_MASK = 0x5412;
const FORMAT_GENERATOR = 0x537;
const VERSION_GENERATOR = 0x1f25;
const PAD_BYTES = [0xec, 0x11];

/** Version 1~10、纠错等级 L 的分块参数：[{ count, dataCodewords, eccCodewords }] */
const ECC_L_BLOCKS = {
  1: [{ count: 1, dataCodewords: 19, eccCodewords: 7 }],
  2: [{ count: 1, dataCodewords: 34, eccCodewords: 10 }],
  3: [{ count: 1, dataCodewords: 55, eccCodewords: 15 }],
  4: [{ count: 1, dataCodewords: 80, eccCodewords: 20 }],
  5: [{ count: 1, dataCodewords: 108, eccCodewords: 26 }],
  6: [{ count: 2, dataCodewords: 68, eccCodewords: 18 }],
  7: [{ count: 2, dataCodewords: 78, eccCodewords: 20 }],
  8: [{ count: 2, dataCodewords: 97, eccCodewords: 24 }],
  9: [{ count: 2, dataCodewords: 116, eccCodewords: 30 }],
  10: [
    { count: 2, dataCodewords: 68, eccCodewords: 18 },
    { count: 2, dataCodewords: 69, eccCodewords: 18 },
  ],
};

const ALIGNMENT_POS = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

const REMAINDER_BITS = {
  1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0,
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGf256() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (!a || !b) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(eccLen) {
  let poly = [1];
  for (let i = 0; i < eccLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

/** 计算 Reed-Solomon 余数多项式（纠错码字） */
function reedSolomonRemainder(dataBytes, eccLen) {
  const data = dataBytes instanceof Uint8Array ? dataBytes : Uint8Array.from(dataBytes || []);
  const gen = rsGeneratorPoly(eccLen);
  const rem = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[eccLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < eccLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function totalDataCodewords(version) {
  return ECC_L_BLOCKS[version].reduce((s, g) => s + g.count * g.dataCodewords, 0);
}

function byteCapacity(version) {
  const countBits = version <= 9 ? 8 : 16;
  const avail = totalDataCodewords(version) * 8 - 4 - countBits;
  return Math.floor(avail / 8);
}

function chooseVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    if (byteLen <= byteCapacity(v)) return v;
  }
  return 0;
}

function utf8Bytes(text) {
  return new TextEncoder().encode(String(text));
}

function buildDataCodewords(bytes, version) {
  const dataCw = totalDataCodewords(version);
  const bits = [];
  const put = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  put(0b0100, 4);
  put(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) put(bytes[i], 8);

  const capacityBits = dataCw * 8;
  const terminator = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let k = 0; k < 8; k++) v = (v << 1) | bits[i + k];
    codewords.push(v);
  }
  let padIdx = 0;
  while (codewords.length < dataCw) {
    codewords.push(PAD_BYTES[padIdx % 2]);
    padIdx++;
  }
  return Uint8Array.from(codewords);
}

function splitBlocks(dataCodewords, version) {
  const groups = ECC_L_BLOCKS[version];
  const blocks = [];
  let offset = 0;
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) {
      const data = dataCodewords.subarray(offset, offset + g.dataCodewords);
      offset += g.dataCodewords;
      blocks.push({
        data,
        ecc: reedSolomonRemainder(data, g.eccCodewords),
      });
    }
  }
  return blocks;
}

function interleaveBlocks(blocks) {
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  const maxEcc = Math.max(...blocks.map((b) => b.ecc.length));
  const out = [];
  for (let i = 0; i < maxData; i++) {
    for (const b of blocks) {
      if (i < b.data.length) out.push(b.data[i]);
    }
  }
  for (let i = 0; i < maxEcc; i++) {
    for (const b of blocks) {
      if (i < b.ecc.length) out.push(b.ecc[i]);
    }
  }
  return Uint8Array.from(out);
}

function createGrid(size) {
  return {
    size,
    modules: new Uint8Array(size * size),
    reserved: new Uint8Array(size * size),
  };
}

function idx(size, x, y) {
  return y * size + x;
}

function setFn(grid, x, y, dark) {
  if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) return;
  const i = idx(grid.size, x, y);
  grid.modules[i] = dark ? 1 : 0;
  grid.reserved[i] = 1;
}

function drawFinder(grid, ox, oy) {
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const x = ox + dx;
      const y = oy + dy;
      if (x < 0 || y < 0 || x >= grid.size || y >= grid.size) continue;
      const inFinder = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      let dark = 0;
      if (inFinder) {
        const onBorder = dx === 0 || dx === 6 || dy === 0 || dy === 6;
        const inCore = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        dark = onBorder || inCore ? 1 : 0;
      }
      setFn(grid, x, y, dark);
    }
  }
}

function drawAlignment(grid, cx, cy) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setFn(grid, cx + dx, cy + dy, dist !== 1 ? 1 : 0);
    }
  }
}

function drawFunctionPatterns(grid, version) {
  const size = grid.size;
  drawFinder(grid, 0, 0);
  drawFinder(grid, size - 7, 0);
  drawFinder(grid, 0, size - 7);

  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0 ? 1 : 0;
    setFn(grid, i, 6, dark);
    setFn(grid, 6, i, dark);
  }

  const aligns = ALIGNMENT_POS[version];
  for (const cy of aligns) {
    for (const cx of aligns) {
      const overlapFinder =
        (cx === 6 && cy === 6) ||
        (cx === 6 && cy === size - 7) ||
        (cx === size - 7 && cy === 6);
      if (!overlapFinder) drawAlignment(grid, cx, cy);
    }
  }

  setFn(grid, 8, size - 8, 1);

  // 预留格式信息区
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      grid.reserved[idx(size, 8, i)] = 1;
      grid.reserved[idx(size, i, 8)] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    grid.reserved[idx(size, size - 1 - i, 8)] = 1;
    grid.reserved[idx(size, 8, size - 1 - i)] = 1;
  }

  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      grid.reserved[idx(size, a, b)] = 1;
      grid.reserved[idx(size, b, a)] = 1;
    }
  }
}

function maskBit(mask, x, y) {
  switch (mask) {
    case 0: return ((x + y) & 1) === 0;
    case 1: return (y & 1) === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return ((Math.floor(y / 2) + Math.floor(x / 3)) & 1) === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return ((((x * y) % 2) + ((x * y) % 3)) & 1) === 0;
    case 7: return ((((x + y) & 1) + ((x * y) % 3)) & 1) === 0;
    default: return false;
  }
}

function placeDataBits(grid, codewords, version) {
  const size = grid.size;
  const bits = [];
  for (let i = 0; i < codewords.length; i++) {
    for (let k = 7; k >= 0; k--) bits.push((codewords[i] >>> k) & 1);
  }
  const rem = REMAINDER_BITS[version] || 0;
  for (let i = 0; i < rem; i++) bits.push(0);

  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        const i = idx(size, x, y);
        if (grid.reserved[i]) continue;
        const bit = bitIndex < bits.length ? bits[bitIndex] : 0;
        bitIndex++;
        grid.modules[i] = bit;
      }
    }
  }
}

function applyMask(grid, mask) {
  const size = grid.size;
  const out = grid.modules.slice();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = idx(size, x, y);
      if (!grid.reserved[i] && maskBit(mask, x, y)) out[i] ^= 1;
    }
  }
  return out;
}

function penaltyScore(modules, size) {
  const get = (x, y) => modules[y * size + x];
  let score = 0;

  const runScore = (line) => {
    let runColor = line[0];
    let runLen = 1;
    let s = 0;
    for (let i = 1; i < line.length; i++) {
      if (line[i] === runColor) runLen++;
      else {
        if (runLen >= 5) s += 3 + (runLen - 5);
        runColor = line[i];
        runLen = 1;
      }
    }
    if (runLen >= 5) s += 3 + (runLen - 5);
    return s;
  };

  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) row.push(get(x, y));
    score += runScore(row);
  }
  for (let x = 0; x < size; x++) {
    const col = [];
    for (let y = 0; y < size; y++) col.push(get(x, y));
    score += runScore(col);
  }

  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = get(x, y);
      if (v === get(x + 1, y) && v === get(x, y + 1) && v === get(x + 1, y + 1)) score += 3;
    }
  }

  const finderLike = (line) => {
    let s = 0;
    const n = line.length;
    for (let i = 0; i <= n - 7; i++) {
      const a = line[i] === 1 && line[i + 1] === 0 && line[i + 2] === 1 && line[i + 3] === 1
        && line[i + 4] === 1 && line[i + 5] === 0 && line[i + 6] === 1;
      if (!a) continue;
      const leftClear = i >= 4 && line[i - 1] === 0 && line[i - 2] === 0 && line[i - 3] === 0 && line[i - 4] === 0;
      const rightClear = i + 10 < n && line[i + 7] === 0 && line[i + 8] === 0 && line[i + 9] === 0 && line[i + 10] === 0;
      if (leftClear || rightClear) s += 40;
    }
    return s;
  };

  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) row.push(get(x, y));
    score += finderLike(row);
  }
  for (let x = 0; x < size; x++) {
    const col = [];
    for (let y = 0; y < size; y++) col.push(get(x, y));
    score += finderLike(col);
  }

  let dark = 0;
  for (let i = 0; i < modules.length; i++) dark += modules[i];
  const percent = (dark * 100) / modules.length;
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return score;
}

function bchFormat(data5) {
  let rem = data5;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >>> 9) & 1) * FORMAT_GENERATOR);
  return ((data5 << 10) | rem) ^ FORMAT_MASK;
}

function bchVersion(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >>> 11) & 1) * VERSION_GENERATOR);
  return (version << 12) | rem;
}

function drawFormatBits(modules, size, mask) {
  const bits = bchFormat((ECC_LEVEL_L_BITS << 3) | mask);
  const getBit = (i) => ((bits >>> i) & 1);

  for (let i = 0; i <= 5; i++) modules[idx(size, 8, i)] = getBit(i);
  modules[idx(size, 8, 7)] = getBit(6);
  modules[idx(size, 8, 8)] = getBit(7);
  modules[idx(size, 7, 8)] = getBit(8);
  for (let i = 9; i < 15; i++) modules[idx(size, 14 - i, 8)] = getBit(i);

  for (let i = 0; i < 8; i++) modules[idx(size, size - 1 - i, 8)] = getBit(i);
  for (let i = 8; i < 15; i++) modules[idx(size, 8, size - 15 + i)] = getBit(i);
  modules[idx(size, 8, size - 8)] = 1;
}

function drawVersionBits(modules, size, version) {
  if (version < 7) return;
  const bits = bchVersion(version);
  for (let i = 0; i < 18; i++) {
    const bit = (bits >>> i) & 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[idx(size, a, b)] = bit;
    modules[idx(size, b, a)] = bit;
  }
}

function encodeInternal(text) {
  if (text === undefined || text === null || String(text).length === 0) {
    throw new Error('二维码内容不能为空');
  }
  const bytes = utf8Bytes(text);
  if (bytes.length === 0) throw new Error('二维码内容不能为空');

  const version = chooseVersion(bytes.length);
  if (!version) {
    const max = byteCapacity(10);
    throw new Error(`内容过长，超出二维码最大容量（Version 10-L 最多 ${max} 字节，当前 ${bytes.length} 字节）`);
  }

  const dataCw = buildDataCodewords(bytes, version);
  const blocks = splitBlocks(dataCw, version);
  const interleaved = interleaveBlocks(blocks);

  const size = 17 + 4 * version;
  const grid = createGrid(size);
  drawFunctionPatterns(grid, version);
  placeDataBits(grid, interleaved, version);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestModules = null;
  for (let mask = 0; mask < 8; mask++) {
    const masked = applyMask(grid, mask);
    drawFormatBits(masked, size, mask);
    drawVersionBits(masked, size, version);
    const score = penaltyScore(masked, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = masked;
    }
  }

  return { version, size, modules: bestModules, mask: bestMask };
}

/**
 * 将任意 UTF-8 字符串编码为标准 QR Code 矩阵（ISO/IEC 18004）
 * @param {string} text
 * @returns {{ version: number, size: number, modules: Uint8Array }}
 */
function encodeQrMatrix(text) {
  const { version, size, modules } = encodeInternal(text);
  return { version, size, modules };
}

function escapeXmlAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeColor(value, fallback) {
  const s = String(value == null ? fallback : value).trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
  if (/^[a-zA-Z]{1,32}$/.test(s)) return s;
  if (/^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*[\d.]+)?\s*\)$/.test(s)) return s;
  return fallback;
}

/**
 * 渲染紧凑安全的矢量 SVG 字符串
 * @param {string} text
 * @param {{ size?: number, margin?: number, dark?: string, light?: string }} [options]
 * @returns {string}
 */
function renderQrSvg(text, options = {}) {
  const { version, size, modules } = encodeQrMatrix(text);
  const margin = Number.isFinite(Number(options.margin)) ? Math.max(0, Math.floor(Number(options.margin))) : 4;
  const dimModules = size + margin * 2;
  const px = Number.isFinite(Number(options.size)) && Number(options.size) > 0
    ? Math.floor(Number(options.size))
    : dimModules * 8;
  const dark = sanitizeColor(options.dark, '#000000');
  const light = sanitizeColor(options.light, '#ffffff');

  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y * size + x]) {
        path += `M${x + margin} ${y + margin}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dimModules} ${dimModules}" width="${px}" height="${px}" shape-rendering="crispEdges" data-qr-version="${version}"><rect width="100%" height="100%" fill="${escapeXmlAttr(light)}"/><path fill="${escapeXmlAttr(dark)}" d="${path}"/></svg>`;
}

return { gfMul, reedSolomonRemainder, encodeQrMatrix, renderQrSvg };
}

const qrApi = createQrEncoder();
export const { gfMul, reedSolomonRemainder, encodeQrMatrix, renderQrSvg } = qrApi;
export const QR_CLIENT_MODULE_JS = `// 浏览器本地离线二维码模块（ISO/IEC 18004，零外部请求）\nconst { gfMul, reedSolomonRemainder, encodeQrMatrix, renderQrSvg } = (${createQrEncoder.toString()})();\nexport { gfMul, reedSolomonRemainder, encodeQrMatrix, renderQrSvg };\n`;
