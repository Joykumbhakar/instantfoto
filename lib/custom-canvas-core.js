/**
 * Pure unit conversion, geometry, smart snapping, and auto-tile layout engine
 * for GovPhoto Studio's Photoshop-style Custom Page & Multi-Layer Canvas.
 */

export const SUPPORTED_UNITS = ['px', 'in', 'cm', 'mm', 'pt', 'pc'];

export const UNIT_LABELS = {
  px: 'Pixels (px)',
  in: 'Inches (in)',
  cm: 'Centimeters (cm)',
  mm: 'Millimeters (mm)',
  pt: 'Points (pt)',
  pc: 'Picas (pc)'
};

export const MAX_CANVAS_PX = 8192;
export const MIN_CANVAS_PX = 16;

export const PAGE_PRESETS = [
  // Photo & ID
  { id: 'passport-in', category: 'photo', name: 'Passport photo', width: 3.5, height: 4.5, unit: 'cm', dpi: 300, meta: '3.5 × 4.5 cm · 300 DPI' },
  { id: 'us-visa', category: 'photo', name: 'US visa / 2×2', width: 2, height: 2, unit: 'in', dpi: 300, meta: '2 × 2 in · 300 DPI' },
  { id: 'photo-4x6', category: 'photo', name: '4 × 6 photo', width: 4, height: 6, unit: 'in', dpi: 300, meta: '4 × 6 in · 300 DPI' },
  { id: 'photo-5x7', category: 'photo', name: '5 × 7 photo', width: 5, height: 7, unit: 'in', dpi: 300, meta: '5 × 7 in · 300 DPI' },
  { id: 'pan-card', category: 'photo', name: 'PAN card photo', width: 2.5, height: 3.5, unit: 'cm', dpi: 300, meta: '2.5 × 3.5 cm · 300 DPI' },
  { id: 'postcard', category: 'photo', name: 'Postcard', width: 152, height: 102, unit: 'mm', dpi: 300, meta: '152 × 102 mm · 300 DPI' },

  // Print
  { id: 'print-a4', category: 'print', name: 'A4 sheet', width: 210, height: 297, unit: 'mm', dpi: 300, meta: '210 × 297 mm · 300 DPI' },
  { id: 'print-a5', category: 'print', name: 'A5 sheet', width: 148, height: 210, unit: 'mm', dpi: 300, meta: '148 × 210 mm · 300 DPI' },
  { id: 'print-a3', category: 'print', name: 'A3 poster', width: 297, height: 420, unit: 'mm', dpi: 300, meta: '297 × 420 mm · 300 DPI' },
  { id: 'print-letter', category: 'print', name: 'US Letter', width: 8.5, height: 11, unit: 'in', dpi: 300, meta: '8.5 × 11 in · 300 DPI' },
  { id: 'print-biz', category: 'print', name: 'Business card', width: 3.5, height: 2, unit: 'in', dpi: 300, meta: '3.5 × 2 in · 300 DPI' },
  { id: 'print-idcard', category: 'print', name: 'CR80 ID badge', width: 85.6, height: 53.98, unit: 'mm', dpi: 300, meta: '85.6 × 54 mm · 300 DPI' },

  // Social & Web
  { id: 'web-ig-sq', category: 'web', name: 'Instagram post', width: 1080, height: 1080, unit: 'px', dpi: 72, meta: '1080 × 1080 px · 72 DPI' },
  { id: 'web-story', category: 'web', name: 'Story / Reel', width: 1080, height: 1920, unit: 'px', dpi: 72, meta: '1080 × 1920 px · 72 DPI' },
  { id: 'web-yt', category: 'web', name: 'YouTube thumb', width: 1280, height: 720, unit: 'px', dpi: 72, meta: '1280 × 720 px · 72 DPI' },
  { id: 'web-fhd', category: 'web', name: 'Full HD 1080p', width: 1920, height: 1080, unit: 'px', dpi: 72, meta: '1920 × 1080 px · 72 DPI' }
];

export function sanitizeDpi(dpi) {
  const n = Number(dpi);
  if (!Number.isFinite(n) || n <= 0) return 300;
  return Math.min(1200, Math.max(36, Math.round(n)));
}

export function normalizeUnit(unit) {
  return SUPPORTED_UNITS.includes(unit) ? unit : 'px';
}

/**
 * Convert a measurement from any supported unit into exact pixels at the given DPI.
 * 1 in = 2.54 cm = 25.4 mm = 72 pt = 6 pc
 */
export function unitToPx(value, unit, dpi = 300) {
  const v = Number(value);
  if (!Number.isFinite(v)) return 0;
  const d = sanitizeDpi(dpi);
  switch (normalizeUnit(unit)) {
    case 'px': return v;
    case 'in': return v * d;
    case 'cm': return (v / 2.54) * d;
    case 'mm': return (v / 25.4) * d;
    case 'pt': return (v / 72) * d;
    case 'pc': return (v / 6) * d;
    default: return v;
  }
}

/**
 * Convert a pixel value into any supported unit at the given DPI.
 */
export function pxToUnit(px, unit, dpi = 300) {
  const p = Number(px);
  if (!Number.isFinite(p)) return 0;
  const d = sanitizeDpi(dpi);
  switch (normalizeUnit(unit)) {
    case 'px': return p;
    case 'in': return p / d;
    case 'cm': return (p / d) * 2.54;
    case 'mm': return (p / d) * 25.4;
    case 'pt': return (p / d) * 72;
    case 'pc': return (p / d) * 6;
    default: return p;
  }
}

/**
 * Convert directly between two units at a given DPI.
 */
export function convertUnit(value, fromUnit, toUnit, dpi = 300) {
  if (normalizeUnit(fromUnit) === normalizeUnit(toUnit)) return Number(value) || 0;
  return pxToUnit(unitToPx(value, fromUnit, dpi), toUnit, dpi);
}

/**
 * Format unit numbers cleanly for numeric inputs and rulers.
 */
export function formatUnitValue(value, unit) {
  const v = Number(value);
  if (!Number.isFinite(v)) return '0';
  const u = normalizeUnit(unit);
  if (u === 'px') return String(Math.round(v));
  const decimals = (u === 'in' || u === 'cm' || u === 'pc') ? 2 : 1;
  return String(Number(v.toFixed(decimals)));
}

/**
 * Clamp and compute safe pixel dimensions for a custom canvas document.
 */
export function resolveDocumentPixels(widthValue, heightValue, unit, dpi = 300) {
  const safeDpi = sanitizeDpi(dpi);
  const safeUnit = normalizeUnit(unit);
  const rawW = Math.round(unitToPx(widthValue, safeUnit, safeDpi));
  const rawH = Math.round(unitToPx(heightValue, safeUnit, safeDpi));
  let widthPx = Math.max(MIN_CANVAS_PX, rawW || MIN_CANVAS_PX);
  let heightPx = Math.max(MIN_CANVAS_PX, rawH || MIN_CANVAS_PX);
  let clamped = false;

  if (widthPx > MAX_CANVAS_PX || heightPx > MAX_CANVAS_PX) {
    const scale = Math.min(MAX_CANVAS_PX / widthPx, MAX_CANVAS_PX / heightPx);
    widthPx = Math.max(MIN_CANVAS_PX, Math.round(widthPx * scale));
    heightPx = Math.max(MIN_CANVAS_PX, Math.round(heightPx * scale));
    clamped = true;
  }

  return {
    widthPx,
    heightPx,
    widthMm: pxToUnit(widthPx, 'mm', safeDpi),
    heightMm: pxToUnit(heightPx, 'mm', safeDpi),
    dpi: safeDpi,
    unit: safeUnit,
    clamped
  };
}

/**
 * Compute natural ruler tick spacing (in user unit) so ticks never overlap on screen.
 */
export function computeRulerStep(pxPerUnit, unit) {
  const u = normalizeUnit(unit);
  const candidates = u === 'px'
    ? [10, 25, 50, 100, 200, 250, 500, 1000, 2000]
    : [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200];
  const minScreenGapPx = 46;
  for (const step of candidates) {
    if (step * pxPerUnit >= minScreenGapPx) return step;
  }
  return candidates[candidates.length - 1];
}

/**
 * Compute resized layer geometry when dragging one of 8 handles ('nw','n','ne','e','se','s','sw','w').
 * Supports both free resize and locked aspect ratio resize.
 */
export function resizeLayerRect(startRect, handle, dx, dy, lockAspect = true, minSizePx = 12) {
  let { x, y, width, height } = startRect;
  const aspect = startRect.height > 0 ? startRect.width / startRect.height : 1;

  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  if (!lockAspect || handle === 'n' || handle === 's' || handle === 'e' || handle === 'w') {
    if (hasE) width = Math.max(minSizePx, startRect.width + dx);
    if (hasS) height = Math.max(minSizePx, startRect.height + dy);
    if (hasW) {
      const nextW = Math.max(minSizePx, startRect.width - dx);
      x = startRect.x + (startRect.width - nextW);
      width = nextW;
    }
    if (hasN) {
      const nextH = Math.max(minSizePx, startRect.height - dy);
      y = startRect.y + (startRect.height - nextH);
      height = nextH;
    }
    if (lockAspect) {
      if (handle === 'e' || handle === 'w') {
        const nextH = Math.max(minSizePx, width / aspect);
        y = startRect.y + (startRect.height - nextH) / 2;
        height = nextH;
      } else if (handle === 'n' || handle === 's') {
        const nextW = Math.max(minSizePx, height * aspect);
        x = startRect.x + (startRect.width - nextW) / 2;
        width = nextW;
      }
    }
    return { x, y, width, height };
  }

  // Corner handle with locked aspect ratio
  const proposedW = hasE ? startRect.width + dx : startRect.width - dx;
  const proposedH = hasS ? startRect.height + dy : startRect.height - dy;
  const scaleW = proposedW / Math.max(1, startRect.width);
  const scaleH = proposedH / Math.max(1, startRect.height);
  const scale = Math.max(
    minSizePx / Math.max(1, startRect.width),
    minSizePx / Math.max(1, startRect.height),
    Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH
  );

  width = Math.max(minSizePx, startRect.width * scale);
  height = Math.max(minSizePx, startRect.height * scale);
  if (hasW) x = startRect.x + (startRect.width - width);
  if (hasN) y = startRect.y + (startRect.height - height);

  return { x, y, width, height };
}

/**
 * Compute Photoshop-style magnetic snap guides for a dragged layer against canvas edges/center,
 * optional safety margin, and other visible layers.
 */
export function computeSmartSnap(movingRect, canvasW, canvasH, otherRects = [], thresholdPx = 8, marginPx = 0) {
  const xTargets = [0, canvasW / 2, canvasW];
  const yTargets = [0, canvasH / 2, canvasH];

  if (marginPx > 0) {
    xTargets.push(marginPx, canvasW - marginPx);
    yTargets.push(marginPx, canvasH - marginPx);
  }

  for (const r of otherRects) {
    xTargets.push(r.x, r.x + r.width / 2, r.x + r.width);
    yTargets.push(r.y, r.y + r.height / 2, r.y + r.height);
  }

  let bestDx = null;
  let guideX = null;
  const movingXs = [
    { offset: 0, val: movingRect.x },
    { offset: movingRect.width / 2, val: movingRect.x + movingRect.width / 2 },
    { offset: movingRect.width, val: movingRect.x + movingRect.width }
  ];

  for (const mx of movingXs) {
    for (const tx of xTargets) {
      const diff = tx - mx.val;
      if (Math.abs(diff) <= thresholdPx && (bestDx === null || Math.abs(diff) < Math.abs(bestDx))) {
        bestDx = diff;
        guideX = tx;
      }
    }
  }

  let bestDy = null;
  let guideY = null;
  const movingYs = [
    { offset: 0, val: movingRect.y },
    { offset: movingRect.height / 2, val: movingRect.y + movingRect.height / 2 },
    { offset: movingRect.height, val: movingRect.y + movingRect.height }
  ];

  for (const my of movingYs) {
    for (const ty of yTargets) {
      const diff = ty - my.val;
      if (Math.abs(diff) <= thresholdPx && (bestDy === null || Math.abs(diff) < Math.abs(bestDy))) {
        bestDy = diff;
        guideY = ty;
      }
    }
  }

  return {
    x: movingRect.x + (bestDx || 0),
    y: movingRect.y + (bestDy || 0),
    guides: {
      x: guideX,
      y: guideY
    }
  };
}

/**
 * Compute an auto-tiled grid of exact-size copies across the canvas (e.g. tiling a 3.5x4.5 cm
 * passport overlay cleanly across an A4 or 4x6 canvas with configurable gap & margin).
 */
export function computeAutoTilePositions(canvasW, canvasH, itemW, itemH, gapPx = 12, marginPx = 24) {
  const w = Math.max(8, itemW);
  const h = Math.max(8, itemH);
  const gap = Math.max(0, gapPx);
  const margin = Math.max(0, marginPx);

  const usableW = Math.max(0, canvasW - margin * 2);
  const usableH = Math.max(0, canvasH - margin * 2);
  const cols = Math.max(1, Math.floor((usableW + gap) / (w + gap)));
  const rows = Math.max(1, Math.floor((usableH + gap) / (h + gap)));

  const totalW = cols * w + (cols - 1) * gap;
  const totalH = rows * h + (rows - 1) * gap;
  const startX = Math.max(0, (canvasW - totalW) / 2);
  const startY = Math.max(0, (canvasH - totalH) / 2);

  const positions = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      positions.push({
        x: Math.round(startX + c * (w + gap)),
        y: Math.round(startY + r * (h + gap)),
        row: r,
        col: c
      });
    }
  }
  return { cols, rows, count: positions.length, positions };
}

/**
 * Reorder an item in a layer array cleanly without mutating the source array.
 */
export function reorderLayers(layers, fromIndex, toIndex) {
  if (!Array.isArray(layers) || fromIndex === toIndex) return [...(layers || [])];
  if (fromIndex < 0 || fromIndex >= layers.length) return [...layers];
  const clampedTo = Math.max(0, Math.min(layers.length - 1, toIndex));
  const next = [...layers];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedTo, 0, moved);
  return next;
}
