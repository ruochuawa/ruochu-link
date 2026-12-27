import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeQrMatrix,
  renderQrSvg,
  reedSolomonRemainder,
  gfMul,
} from '../src/qr.js';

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

function at(modules, size, x, y) {
  return modules[y * size + x];
}

function assertFinder(modules, size, ox, oy) {
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      const onBorder = dx === 0 || dx === 6 || dy === 0 || dy === 6;
      const inCore = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
      const expect = onBorder || inCore ? 1 : 0;
      assert.equal(at(modules, size, ox + dx, oy + dy), expect, `定位图案 (${ox + dx},${oy + dy}) 不符`);
    }
  }
  for (let i = 0; i < 8; i++) {
    if (ox === 0 && oy === 0) {
      if (ox + 7 < size) assert.equal(at(modules, size, 7, i), 0);
      if (oy + 7 < size) assert.equal(at(modules, size, i, 7), 0);
    }
  }
}

function buildReserved(version) {
  const size = 17 + 4 * version;
  const reserved = new Uint8Array(size * size);
  const mark = (x, y) => {
    if (x >= 0 && y >= 0 && x < size && y < size) reserved[y * size + x] = 1;
  };

  const markFinder = (ox, oy) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) mark(ox + dx, oy + dy);
    }
  };
  markFinder(0, 0);
  markFinder(size - 7, 0);
  markFinder(0, size - 7);

  for (let i = 8; i < size - 8; i++) {
    mark(i, 6);
    mark(6, i);
  }

  const aligns = ALIGNMENT_POS[version];
  for (const cy of aligns) {
    for (const cx of aligns) {
      const overlap =
        (cx === 6 && cy === 6) ||
        (cx === 6 && cy === size - 7) ||
        (cx === size - 7 && cy === 6);
      if (overlap) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
      }
    }
  }

  mark(8, size - 8);
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      mark(8, i);
      mark(i, 8);
    }
  }
  for (let i = 0; i < 8; i++) {
    mark(size - 1 - i, 8);
    mark(8, size - 1 - i);
  }
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      mark(a, b);
      mark(b, a);
    }
  }
  return reserved;
}

function readFormat(modules, size) {
  const bits = [];
  for (let i = 0; i <= 5; i++) bits[i] = at(modules, size, 8, i);
  bits[6] = at(modules, size, 8, 7);
  bits[7] = at(modules, size, 8, 8);
  bits[8] = at(modules, size, 7, 8);
  for (let i = 9; i < 15; i++) bits[i] = at(modules, size, 14 - i, 8);
  let raw = 0;
  for (let i = 0; i < 15; i++) raw |= (bits[i] & 1) << i;
  raw ^= 0x5412;
  const data5 = raw >>> 10;
  return { ecl: data5 >>> 3, mask: data5 & 7, raw };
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

function extractCodewords(modules, size, version, mask) {
  const reserved = buildReserved(version);
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (reserved[y * size + x]) continue;
        let bit = at(modules, size, x, y);
        if (maskBit(mask, x, y)) bit ^= 1;
        bits.push(bit);
      }
    }
  }
  const rem = REMAINDER_BITS[version] || 0;
  const usable = bits.length - rem;
  const codewords = [];
  for (let i = 0; i + 8 <= usable; i += 8) {
    let v = 0;
    for (let k = 0; k < 8; k++) v = (v << 1) | bits[i + k];
    codewords.push(v);
  }
  return Uint8Array.from(codewords);
}

function deinterleave(codewords, version) {
  const groups = ECC_L_BLOCKS[version];
  const blocks = [];
  for (const g of groups) {
    for (let i = 0; i < g.count; i++) {
      blocks.push({ data: new Uint8Array(g.dataCodewords), ecc: new Uint8Array(g.eccCodewords) });
    }
  }
  let idx = 0;
  const maxData = Math.max(...blocks.map((b) => b.data.length));
  const maxEcc = Math.max(...blocks.map((b) => b.ecc.length));
  for (let i = 0; i < maxData; i++) {
    for (const b of blocks) {
      if (i < b.data.length) b.data[i] = codewords[idx++];
    }
  }
  for (let i = 0; i < maxEcc; i++) {
    for (const b of blocks) {
      if (i < b.ecc.length) b.ecc[i] = codewords[idx++];
    }
  }
  return blocks;
}

function decodeQrText(text) {
  const { version, size, modules } = encodeQrMatrix(text);
  const fmt = readFormat(modules, size);
  assert.equal(fmt.ecl, 0b01, '纠错等级应为 L');
  const codewords = extractCodewords(modules, size, version, fmt.mask);
  const blocks = deinterleave(codewords, version);
  const data = [];
  for (const b of blocks) {
    const expectEcc = reedSolomonRemainder(b.data, b.ecc.length);
    assert.deepEqual([...b.ecc], [...expectEcc], '数据块 Reed-Solomon 校验失败，矩阵不合规范');
    data.push(...b.data);
  }

  const bits = [];
  for (const cw of data) {
    for (let k = 7; k >= 0; k--) bits.push((cw >>> k) & 1);
  }
  let p = 0;
  const take = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | bits[p++];
    return v;
  };
  const mode = take(4);
  assert.equal(mode, 0b0100, '应为 Byte 模式');
  const countBits = version <= 9 ? 8 : 16;
  const len = take(countBits);
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = take(8);
  return new TextDecoder().decode(bytes);
}

test('GF(256) 本原多项式 0x11D 与 ISO/IEC 18004 Reed-Solomon 已知向量一致', () => {
  assert.equal(gfMul(0x80, 2), 0x1d);
  assert.equal(gfMul(0, 123), 0);
  assert.equal(gfMul(1, 0x8d), 0x8d);

  // ISO/IEC 18004 附录示例：Version 1-M，数字 01234567 的数据码字与纠错码字
  const data = Uint8Array.from([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]);
  const ecc = [...reedSolomonRemainder(data, 10)];
  assert.deepEqual(ecc, [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('短网址与 90 字节级零知识密信链接均可编码，定位图案与定时线符合规范', () => {
  const samples = [
    'https://link.ruochu.wiki/fpga',
    'https://link.ruochu.wiki/v/18aca58e94158fb4d1#ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopq',
  ];
  assert.ok(new TextEncoder().encode(samples[1]).length >= 89);

  for (const text of samples) {
    const { version, size, modules } = encodeQrMatrix(text);
    assert.equal(size, 17 + 4 * version);
    assert.equal(modules.length, size * size);

    assertFinder(modules, size, 0, 0);
    assertFinder(modules, size, size - 7, 0);
    assertFinder(modules, size, 0, size - 7);

    for (let i = 8; i < size - 8; i++) {
      const expect = i % 2 === 0 ? 1 : 0;
      assert.equal(at(modules, size, i, 6), expect, `第 6 行定时线 x=${i} 不符`);
      assert.equal(at(modules, size, 6, i), expect, `第 6 列定时线 y=${i} 不符`);
    }

    assert.equal(at(modules, size, 8, size - 8), 1, '暗模块缺失');
    assert.equal(decodeQrText(text), text, `往返解码失败: ${text}`);
  }
});

test('Version 6/7/10 边界长度可编码并往返还原，覆盖多块交织与版本信息', () => {
  const cases = [
    'A'.repeat(100),
    'B'.repeat(140),
    'C'.repeat(200),
    '零知识密信-' + '测'.repeat(20),
  ];
  for (const text of cases) {
    const { version, size, modules } = encodeQrMatrix(text);
    assert.equal(size, 17 + 4 * version);
    assert.equal(modules.length, size * size);
    assert.equal(decodeQrText(text), text);
  }
});

test('renderQrSvg 输出合法 SVG，并对空字符串与超长输入抛出中文错误', () => {
  const svg = renderQrSvg('https://link.ruochu.wiki/fpga', {
    size: 192,
    margin: 4,
    dark: '#111111',
    light: '#ffffff',
  });
  assert.equal(svg.startsWith('<svg'), true);
  assert.equal(svg.includes('<path'), true);
  assert.equal(svg.includes('xmlns="http://www.w3.org/2000/svg"'), true);
  assert.equal(svg.trim().endsWith('</svg>'), true);

  const injected = renderQrSvg('safe', { dark: '"><script>alert(1)</script>' });
  assert.equal(injected.includes('<script>'), false);

  assert.throws(() => encodeQrMatrix(''), /[\u4e00-\u9fff]/);
  assert.throws(() => renderQrSvg(''), /不能为空/);
  assert.throws(() => encodeQrMatrix('Z'.repeat(400)), /超出|过长|容量/);
});
