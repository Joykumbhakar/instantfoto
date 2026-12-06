/**
 * Pure utilities for:
 * 1. Zero-dependency QR Code matrix generation (ISO/IEC 18004, Byte Mode, Level M, Versions 1..10)
 * 2. PDF Unlocker filename & page dimension helpers
 * 3. Apple-style PWA platform detection helpers
 */

// Galois Field GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    for (let j = 0; j < ecCount; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return res;
}

// Level M capacity table for Versions 1..10: [totalDataCodewords, ecPerBlock, blocksGroup1, dataPerBlock1, blocksGroup2, dataPerBlock2]
const QR_M_SPECS = {
  1: [16, 10, 1, 16, 0, 0],
  2: [28, 16, 1, 28, 0, 0],
  3: [44, 26, 1, 44, 0, 0],
  4: [64, 18, 2, 32, 0, 0],
  5: [86, 24, 2, 43, 0, 0],
  6: [108, 16, 4, 27, 0, 0],
  7: [124, 18, 4, 31, 0, 0],
  8: [154, 22, 2, 38, 2, 39],
  9: [182, 22, 3, 36, 2, 37],
  10: [216, 26, 4, 43, 1, 44]
};

const ALIGNMENT_CENTERS = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50]
};

// Format info bits for ECC Level M (00) + mask 0..7, precomputed with BCH(15,5) and XOR 0x5412
const FORMAT_INFO_M = [
  0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0
];

// Version info bits for versions 7..10 (18-bit BCH)
const VERSION_INFO = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3
};

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || 'https://instantfoto.vercel.app'));
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const capacity = QR_M_SPECS[v][0];
    const headerBytes = v >= 10 ? 3 : 2;
    if (bytes.length + headerBytes <= capacity) {
      version = v;
      break;
    }
  }
  if (!version) {
    // Truncate extremely long strings safely to max v10 capacity
    version = 10;
  }

  const [totalData, ecPerBlock, b1, d1, b2, d2] = QR_M_SPECS[version];
  const maxPayload = totalData - (version >= 10 ? 3 : 2);
  const payload = bytes.slice(0, maxPayload);

  // Build bit stream: Mode 0100 (Byte) + char count + payload + terminator + pad bytes
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(payload.length, version >= 10 ? 16 : 8);
  for (const b of payload) pushBits(b, 8);

  const totalDataBits = totalData * 8;
  const termLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = new Uint8Array(totalData);
  for (let i = 0; i < bits.length / 8; i++) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i * 8 + j];
    dataCodewords[i] = byte;
  }
  let padIdx = 0;
  const padSeq = [0xec, 0x11];
  for (let i = bits.length / 8; i < totalData; i++) {
    dataCodewords[i] = padSeq[padIdx++ % 2];
  }

  // Split into RS blocks & interleave
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < b1; i++) {
    const slice = dataCodewords.slice(offset, offset + d1);
    offset += d1;
    blocks.push({ data: slice, ec: rsComputeRemainder(slice, ecPerBlock) });
  }
  for (let i = 0; i < b2; i++) {
    const slice = dataCodewords.slice(offset, offset + d2);
    offset += d2;
    blocks.push({ data: slice, ec: rsComputeRemainder(slice, ecPerBlock) });
  }

  const finalCodewords = [];
  const maxDataLen = Math.max(d1, d2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) {
      if (i < blk.data.length) finalCodewords.push(blk.data[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of blocks) {
      finalCodewords.push(blk.ec[i]);
    }
  }

  // Create matrix
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Int8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunction[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (cr, cc) => {
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        const r = cr + dr;
        const c = cc + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFunc(r, c, dist !== 2 && dist !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(3, size - 4);
  drawFinder(size - 4, 3);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version] || [];
  for (const r of centers) {
    for (const c of centers) {
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // Dark module
  setFunc(size - 8, 8, true);

  // Reserve format info areas
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }

  // Version info areas (versions >= 7)
  if (version >= 7 && VERSION_INFO[version]) {
    const vbits = VERSION_INFO[version];
    for (let i = 0; i < 18; i++) {
      const bit = ((vbits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data bits in zigzag columns
  const allBits = [];
  for (const cw of finalCodewords) {
    for (let b = 7; b >= 0; b--) allBits.push((cw >>> b) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunction[r][c]) {
          const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          modules[r][c] = bit;
        }
      }
    }
    upward = !upward;
  }

  // Apply mask 0: (r + c) % 2 === 0 (clean, balanced, valid ISO mask)
  const maskId = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunction[r][c] && (r + c) % 2 === 0) {
        modules[r][c] ^= 1;
      }
    }
  }

  // Write format info for Level M + mask 0
  const fbits = FORMAT_INFO_M[maskId];
  const fbit = (i) => ((fbits >>> i) & 1) === 1;

  for (let i = 0; i <= 5; i++) modules[8][i] = fbit(14 - i) ? 1 : 0;
  modules[8][7] = fbit(8) ? 1 : 0;
  modules[8][8] = fbit(7) ? 1 : 0;
  modules[7][8] = fbit(6) ? 1 : 0;
  for (let i = 9; i < 15; i++) modules[14 - i][8] = fbit(14 - i) ? 1 : 0;

  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = fbit(i) ? 1 : 0;
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = fbit(i) ? 1 : 0;

  return { size, version, modules };
}

/* ============================================================================
   PDF UNLOCKER HELPERS
   ============================================================================ */

export function sanitizeUnlockedPdfName(originalName, suffix = '_unlocked', ext = 'pdf') {
  const base = String(originalName || 'document')
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'document';
  const cleanExt = String(ext || 'pdf').toLowerCase().replace(/^\./, '');
  return `${base}${suffix}.${cleanExt}`;
}

export function computePdfPageMm(viewportWidthPt, viewportHeightPt) {
  const ptToMm = 25.4 / 72;
  const wMm = Math.max(20, Math.round((Number(viewportWidthPt) || 595.28) * ptToMm * 10) / 10);
  const hMm = Math.max(20, Math.round((Number(viewportHeightPt) || 841.89) * ptToMm * 10) / 10);
  return {
    wMm,
    hMm,
    orientation: wMm > hMm ? 'l' : 'p'
  };
}

export function detectPwaPlatform(userAgent = '', isStandalone = false) {
  const ua = String(userAgent || '').toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);
  const isSafari = /safari/.test(ua) && !/chrome|crios|fxios|edg/.test(ua);
  return {
    isStandalone: Boolean(isStandalone),
    isIOS,
    isAndroid,
    isSafari,
    platformLabel: isIOS ? 'iPhone & iPad' : isAndroid ? 'Android' : 'Desktop & Web'
  };
}
