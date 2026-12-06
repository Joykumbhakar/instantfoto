/**
 * Pure state, geometry, free-crop, rotation, white-background expansion,
 * and export-descriptor helpers for the Any File -> JPEG/JPG/PNG Carousel Studio.
 */

export const SUPPORTED_EXPORT_FORMATS = ['jpg', 'jpeg', 'png'];

export const ENHANCE_PRESETS = {
  original: { label: 'Original', brightness: 100, contrast: 100, saturation: 100, sharpness: 0, grayscale: false },
  auto: { label: 'Auto Enhance', brightness: 106, contrast: 116, saturation: 112, sharpness: 25, grayscale: false },
  vivid: { label: 'Vivid', brightness: 104, contrast: 120, saturation: 135, sharpness: 20, grayscale: false },
  doc_clean: { label: 'Doc Clean', brightness: 112, contrast: 138, saturation: 90, sharpness: 35, grayscale: false },
  bw_crisp: { label: 'B&W Crisp', brightness: 110, contrast: 155, saturation: 0, sharpness: 40, grayscale: true }
};

export function createDefaultCrop() {
  return { left: 0, top: 0, right: 1, bottom: 1 };
}

export function createDefaultExpand() {
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

export function createItemState(meta = {}) {
  const name = String(meta.name || 'Document').trim() || 'Document';
  const baseName = name.replace(/\.[^/.]+$/, '') || 'Document';
  const extMatch = name.includes('.') ? name.split('.').pop().toUpperCase() : '';
  const sourceExt = String(meta.sourceExt || extMatch || 'FILE').toUpperCase();
  const isImage = Boolean(meta.isImage);

  return {
    id: meta.id || `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    baseName,
    sourceExt,
    sourceSizeBytes: Number(meta.sourceSizeBytes) || 0,
    isImage,
    pageLabel: meta.pageLabel || '',
    // Independent visual adjustments
    enhancePreset: 'original',
    brightness: 100,
    contrast: 100,
    saturation: 100,
    sharpness: 0,
    grayscale: false,
    // Independent free-size crop (normalized 0..1 on the rotated+expanded canvas)
    crop: createDefaultCrop(),
    // Independent rotation & flips
    rotation: 0,
    flipH: false,
    flipV: false,
    // Independent white background & canvas expansion (% of base dimension per side)
    whiteBgEnabled: true,
    expand: createDefaultExpand(),
    // Independent text layers (normalized x, y in 0..1)
    texts: [],
    selectedTextId: null,
    // Independent freehand draw strokes (normalized points in 0..1)
    strokes: [],
    // Independent export preferences
    outputFormat: SUPPORTED_EXPORT_FORMATS.includes(meta.outputFormat) ? meta.outputFormat : 'jpg',
    quality: 90,
    targetKB: 0
  };
}

export function clamp(val, min, max) {
  const n = Number(val);
  if (Number.isNaN(n)) return min;
  return Math.max(min, Math.min(max, n));
}

/**
 * Updates a free-size crop rectangle without any fixed aspect ratio constraint.
 * Supports independent dragging of all 4 sides ('left', 'right', 'top', 'bottom'),
 * all 4 corners ('nw', 'ne', 'sw', 'se'), or dragging the full selection ('move').
 */
export function updateFreeCropEdge(crop, handle, deltaX, deltaY, minSize = 0.08) {
  const safeMin = clamp(minSize, 0.02, 0.5);
  let { left, top, right, bottom } = {
    left: clamp(crop?.left ?? 0, 0, 1 - safeMin),
    top: clamp(crop?.top ?? 0, 0, 1 - safeMin),
    right: clamp(crop?.right ?? 1, safeMin, 1),
    bottom: clamp(crop?.bottom ?? 1, safeMin, 1)
  };

  const dx = Number(deltaX) || 0;
  const dy = Number(deltaY) || 0;

  if (handle === 'move') {
    const w = right - left;
    const h = bottom - top;
    const nextLeft = clamp(left + dx, 0, 1 - w);
    const nextTop = clamp(top + dy, 0, 1 - h);
    return {
      left: nextLeft,
      top: nextTop,
      right: nextLeft + w,
      bottom: nextTop + h
    };
  }

  if (handle === 'left' || handle === 'nw' || handle === 'sw') {
    left = clamp(left + dx, 0, right - safeMin);
  }
  if (handle === 'right' || handle === 'ne' || handle === 'se') {
    right = clamp(right + dx, left + safeMin, 1);
  }
  if (handle === 'top' || handle === 'nw' || handle === 'ne') {
    top = clamp(top + dy, 0, bottom - safeMin);
  }
  if (handle === 'bottom' || handle === 'sw' || handle === 'se') {
    bottom = clamp(bottom + dy, top + safeMin, 1);
  }

  return { left, top, right, bottom };
}

export function clampRotation(deg) {
  let r = Number(deg) || 0;
  while (r > 180) r -= 360;
  while (r < -180) r += 360;
  return Math.round(r * 10) / 10;
}

export function stepRotation(currentDeg, deltaDeg) {
  return clampRotation((Number(currentDeg) || 0) + (Number(deltaDeg) || 0));
}

/**
 * Computes final canvas dimensions after applying arbitrary rotation
 * and white-background margin expansion (% on each of the 4 sides).
 */
export function computeExpandedDimensions(srcW, srcH, rotationDeg = 0, expand = {}) {
  const w = Math.max(1, Math.round(Number(srcW) || 1));
  const h = Math.max(1, Math.round(Number(srcH) || 1));
  const rad = ((Number(rotationDeg) || 0) * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  const rotatedW = Math.max(1, Math.round(w * absCos + h * absSin));
  const rotatedH = Math.max(1, Math.round(w * absSin + h * absCos));

  const padTop = Math.round(rotatedH * (clamp(expand.top ?? 0, 0, 100) / 100));
  const padBottom = Math.round(rotatedH * (clamp(expand.bottom ?? 0, 0, 100) / 100));
  const padLeft = Math.round(rotatedW * (clamp(expand.left ?? 0, 0, 100) / 100));
  const padRight = Math.round(rotatedW * (clamp(expand.right ?? 0, 0, 100) / 100));

  const totalW = rotatedW + padLeft + padRight;
  const totalH = rotatedH + padTop + padBottom;

  return {
    rotatedW,
    rotatedH,
    padTop,
    padRight,
    padBottom,
    padLeft,
    totalW,
    totalH,
    centerX: padLeft + rotatedW / 2,
    centerY: padTop + rotatedH / 2
  };
}

/**
 * Converts normalized crop bounds into exact pixel coordinates on the expanded canvas.
 */
export function computeCropPixelRect(canvasW, canvasH, crop = createDefaultCrop()) {
  const safeW = Math.max(1, Math.round(Number(canvasW) || 1));
  const safeH = Math.max(1, Math.round(Number(canvasH) || 1));
  const left = clamp(crop.left ?? 0, 0, 0.98);
  const top = clamp(crop.top ?? 0, 0, 0.98);
  const right = clamp(crop.right ?? 1, left + 0.02, 1);
  const bottom = clamp(crop.bottom ?? 1, top + 0.02, 1);

  const sx = Math.round(left * safeW);
  const sy = Math.round(top * safeH);
  const sw = Math.max(2, Math.round((right - left) * safeW));
  const sh = Math.max(2, Math.round((bottom - top) * safeH));

  return { sx, sy, sw: Math.min(sw, safeW - sx), sh: Math.min(sh, safeH - sy) };
}

export function resolveExportDescriptor(item, overrideFormat) {
  const rawFmt = String(overrideFormat || item?.outputFormat || 'jpg').toLowerCase();
  const format = SUPPORTED_EXPORT_FORMATS.includes(rawFmt) ? rawFmt : 'jpg';
  const mime = format === 'png' ? 'image/png' : 'image/jpeg';
  const cleanBase = String(item?.baseName || 'Document')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Document';
  const pageSuffix = item?.pageLabel ? `_${item.pageLabel.replace(/\s+/g, '')}` : '';
  return {
    format,
    mime,
    extension: format,
    filename: `${cleanBase}${pageSuffix}.${format}`
  };
}

export function clampSlideIndex(index, total) {
  if (!total || total <= 0) return 0;
  return Math.max(0, Math.min(total - 1, Math.trunc(Number(index) || 0)));
}
