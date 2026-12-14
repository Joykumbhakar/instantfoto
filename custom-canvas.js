import {
  SUPPORTED_UNITS,
  PAGE_PRESETS,
  sanitizeDpi,
  normalizeUnit,
  unitToPx,
  pxToUnit,
  convertUnit,
  formatUnitValue,
  resolveDocumentPixels,
  computeRulerStep,
  resizeLayerRect,
  computeSmartSnap,
  computeAutoTilePositions,
  reorderLayers
} from './lib/custom-canvas-core.js';

const SAVED_PRESETS_KEY = 'govphoto_custom_page_presets_v1';

// ======================== STATE ========================
const ccState = {
  // New Document dialog draft
  modalMode: 'new', // 'new' | 'resize'
  activeCategory: 'photo',
  selectedPresetId: 'print-a4',
  draft: {
    name: 'Untitled Document',
    width: 210,
    height: 297,
    unit: 'mm',
    dpi: 300,
    bgType: 'white', // 'white' | 'transparent' | 'black' | 'custom'
    bgColor: '#FFFFFF',
    marginMm: 5
  },
  savedPresets: loadSavedPresets(),

  // Active Studio document
  open: false,
  doc: {
    name: 'Untitled Document',
    widthPx: 2480,
    heightPx: 3508,
    unit: 'mm',
    dpi: 300,
    bgType: 'white',
    bgColor: '#FFFFFF',
    marginPx: 59
  },
  layerUnit: 'cm', // Independent unit selector for resizing overlays!
  layers: [],
  selectedId: null,
  showGrid: false,
  showMargins: true,
  snapEnabled: true,
  exportFormat: 'png',
  exportQuality: 92,
  mobilePane: 'canvas',

  // Viewport transform
  zoom: 0.25,
  panX: 0,
  panY: 0,
  spaceDown: false,

  // Active pointer interaction
  interaction: null,
  activeGuides: { x: null, y: null },

  // Undo / Redo snapshots
  history: [],
  historyIndex: -1
};

let uidCounter = 1;
const imageCache = new Map(); // src -> HTMLImageElement

function nextId(prefix = 'layer') {
  return `${prefix}_${Date.now().toString(36)}_${uidCounter++}`;
}

function loadSavedPresets() {
  try {
    const raw = localStorage.getItem(SAVED_PRESETS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedPresets() {
  try {
    localStorage.setItem(SAVED_PRESETS_KEY, JSON.stringify(ccState.savedPresets.slice(0, 18)));
  } catch {
    // ignore storage quota issues
  }
}

function notify(msg) {
  if (typeof window.showToast === 'function') {
    window.showToast(msg);
  }
}

function getSelectedLayer() {
  return ccState.layers.find((l) => l.id === ccState.selectedId) || null;
}

function ensureImageLoaded(src) {
  if (!src) return null;
  const cached = imageCache.get(src);
  if (cached) return cached;
  const img = new Image();
  img.onload = () => {
    renderStage();
    renderLayersList();
  };
  img.src = src;
  imageCache.set(src, img);
  return img;
}

// ======================== HISTORY ========================
function snapshotLayers() {
  return JSON.stringify(ccState.layers);
}

function pushHistory() {
  const snap = snapshotLayers();
  if (ccState.history[ccState.historyIndex] === snap) return;
  ccState.history = ccState.history.slice(0, ccState.historyIndex + 1);
  ccState.history.push(snap);
  if (ccState.history.length > 40) {
    ccState.history.shift();
  }
  ccState.historyIndex = ccState.history.length - 1;
  updateHistoryButtons();
}

function undoCanvas() {
  if (ccState.historyIndex <= 0) return;
  ccState.historyIndex--;
  ccState.layers = JSON.parse(ccState.history[ccState.historyIndex]);
  ccState.layers.forEach((l) => { if (l.type === 'image') ensureImageLoaded(l.src); });
  if (!getSelectedLayer()) {
    ccState.selectedId = ccState.layers.length ? ccState.layers[ccState.layers.length - 1].id : null;
  }
  updateHistoryButtons();
  renderAll();
}

function redoCanvas() {
  if (ccState.historyIndex >= ccState.history.length - 1) return;
  ccState.historyIndex++;
  ccState.layers = JSON.parse(ccState.history[ccState.historyIndex]);
  ccState.layers.forEach((l) => { if (l.type === 'image') ensureImageLoaded(l.src); });
  if (!getSelectedLayer()) {
    ccState.selectedId = ccState.layers.length ? ccState.layers[ccState.layers.length - 1].id : null;
  }
  updateHistoryButtons();
  renderAll();
}

function updateHistoryButtons() {
  const undoBtn = document.getElementById('cc-btn-undo');
  const redoBtn = document.getElementById('cc-btn-redo');
  if (undoBtn) undoBtn.disabled = ccState.historyIndex <= 0;
  if (redoBtn) redoBtn.disabled = ccState.historyIndex >= ccState.history.length - 1;
}

// ======================== DOM MOUNTING ========================
function mountCustomCanvasDOM() {
  if (document.getElementById('cc-newdoc-backdrop')) return;

  const container = document.createElement('div');
  container.id = 'cc-root';
  container.innerHTML = `
    <!-- PHOTOSHOP-STYLE NEW DOCUMENT / RESIZE PAGE MODAL -->
    <div class="cc-backdrop" id="cc-newdoc-backdrop" role="dialog" aria-modal="true" aria-labelledby="cc-newdoc-heading">
      <div class="cc-newdoc-modal">
        <div class="cc-newdoc-header">
          <div class="flex-row gap-3">
            <div class="traffic-lights" aria-hidden="true">
              <button type="button" class="tl-btn tl-close" id="cc-newdoc-tl-close" title="Close"></button>
              <span class="tl-btn tl-min"></span>
              <span class="tl-btn tl-max"></span>
            </div>
            <h2 class="cc-newdoc-title" id="cc-newdoc-heading">New document</h2>
          </div>
          <button type="button" class="btn-icon" id="cc-newdoc-close" aria-label="Close"><i class="ph-bold ph-x"></i></button>
        </div>

        <div class="cc-newdoc-body">
          <!-- Left Preset Browser -->
          <div class="cc-presets-pane">
            <div class="cc-cat-tabs" role="tablist" aria-label="Preset categories">
              <button type="button" class="cc-cat-tab active" data-cat="photo">Photo &amp; ID</button>
              <button type="button" class="cc-cat-tab" data-cat="print">Print</button>
              <button type="button" class="cc-cat-tab" data-cat="web">Social &amp; Web</button>
              <button type="button" class="cc-cat-tab" data-cat="saved">Saved</button>
            </div>
            <div class="cc-preset-cards" id="cc-preset-cards"></div>
          </div>

          <!-- Right Preset Details -->
          <div class="cc-details-pane">
            <div class="cc-field">
              <label class="cc-label" for="cc-doc-name">Document name</label>
              <input type="text" id="cc-doc-name" class="cc-num-input" value="Untitled Document" placeholder="e.g. A4 Passport Sheet">
            </div>

            <div class="cc-row-dim">
              <div class="cc-field">
                <label class="cc-label" for="cc-doc-width">Width</label>
                <input type="number" id="cc-doc-width" class="cc-num-input" step="any" min="0.1" value="210">
              </div>
              <div class="cc-field">
                <label class="cc-label" for="cc-doc-unit">Unit</label>
                <select id="cc-doc-unit" class="cc-select" aria-label="Measurement unit">
                  <option value="px">Pixels</option>
                  <option value="in">Inches</option>
                  <option value="cm">Centimeters</option>
                  <option value="mm" selected>Millimeters</option>
                  <option value="pt">Points</option>
                  <option value="pc">Picas</option>
                </select>
              </div>
            </div>

            <div class="cc-row-dim">
              <div class="cc-field">
                <label class="cc-label" for="cc-doc-height">Height</label>
                <input type="number" id="cc-doc-height" class="cc-num-input" step="any" min="0.1" value="297">
              </div>
              <div class="cc-field">
                <label class="cc-label" for="cc-doc-dpi">DPI</label>
                <input type="number" id="cc-doc-dpi" class="cc-num-input" min="36" max="1200" step="1" value="300">
              </div>
            </div>

            <div class="cc-field">
              <span class="cc-label">Orientation</span>
              <div class="cc-orient-group">
                <button type="button" class="cc-orient-btn active" id="cc-orient-portrait">
                  <i class="ph-bold ph-rectangle" style="transform: rotate(90deg);"></i> Portrait
                </button>
                <button type="button" class="cc-orient-btn" id="cc-orient-landscape">
                  <i class="ph-bold ph-rectangle"></i> Landscape
                </button>
              </div>
            </div>

            <div class="cc-row-2">
              <div class="cc-field">
                <label class="cc-label" for="cc-doc-bg">Background</label>
                <select id="cc-doc-bg" class="cc-select">
                  <option value="white">White</option>
                  <option value="transparent">Transparent</option>
                  <option value="black">Black</option>
                  <option value="custom">Custom color</option>
                </select>
              </div>
              <div class="cc-field">
                <label class="cc-label" for="cc-doc-margin">Margin guide (mm)</label>
                <input type="number" id="cc-doc-margin" class="cc-num-input" min="0" max="50" step="1" value="5">
              </div>
            </div>

            <div class="cc-field" id="cc-doc-custom-bg-wrap" style="display: none;">
              <label class="cc-label" for="cc-doc-bg-color">Custom background color</label>
              <div class="flex-row gap-2">
                <div class="color-well"><input type="color" id="cc-doc-bg-color" value="#F5F5F7"></div>
                <span class="text-xs text-muted" id="cc-doc-bg-hex">#F5F5F7</span>
              </div>
            </div>

            <div class="cc-pixel-readout" id="cc-pixel-readout">
              <span>Output size</span>
              <strong>2480 × 3508 px</strong>
            </div>
          </div>
        </div>

        <div class="cc-newdoc-footer">
          <button type="button" class="cc-tool-btn" id="cc-btn-save-preset">
            <i class="ph-bold ph-bookmark-simple"></i> Save preset
          </button>
          <div class="flex-row gap-2">
            <button type="button" class="cc-tool-btn" id="cc-newdoc-cancel">Cancel</button>
            <button type="button" class="btn btn-filled" id="cc-newdoc-create" style="height: 34px; padding: 0 18px; font-size: 13px;">
              Create canvas
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- EMBEDDED CUSTOM CANVAS & MULTI-LAYER STUDIO -->
    <div class="cc-studio-overlay" id="cc-studio-overlay" data-mobile-pane="canvas" aria-label="Custom Page Canvas Studio">
      <input type="file" id="cc-add-image-input" accept="image/*" multiple style="display: none;">

      <!-- Photoshop Options Bar -->
      <div class="cc-topbar">
        <div class="cc-topbar-left">
          <button type="button" class="cc-doc-badge" id="cc-btn-doc-settings" title="Change page dimensions, unit, or DPI">
            <i class="ph-bold ph-ruler" style="color: var(--primary);"></i>
            <span id="cc-doc-summary">210 × 297 mm</span>
            <span class="cc-doc-unit-pill" id="cc-doc-dpi-pill">300 DPI</span>
          </button>
          <button type="button" class="cc-tool-btn" id="cc-btn-top-newdoc" title="New custom document (⌘N)">
            <i class="ph-bold ph-file-plus"></i> <span class="cc-hide-sm">New page</span>
          </button>
        </div>

        <div class="cc-topbar-center">
          <button type="button" class="cc-tool-btn cc-icon-btn" id="cc-btn-undo" title="Undo (⌘Z)" disabled><i class="ph-bold ph-arrow-u-up-left"></i></button>
          <button type="button" class="cc-tool-btn cc-icon-btn" id="cc-btn-redo" title="Redo (⌘⇧Z)" disabled><i class="ph-bold ph-arrow-u-up-right"></i></button>
          <div class="cc-sep cc-hide-sm"></div>
          <button type="button" class="cc-tool-btn active cc-hide-sm" id="cc-toggle-snap" title="Magnetic smart alignment guides">
            <i class="ph-bold ph-magnet"></i> Snap
          </button>
          <button type="button" class="cc-tool-btn cc-hide-sm" id="cc-toggle-grid" title="Show unit grid">
            <i class="ph-bold ph-grid-four"></i> Grid
          </button>
          <button type="button" class="cc-tool-btn active cc-hide-sm" id="cc-toggle-margins" title="Show safety margins">
            <i class="ph-bold ph-frame-corners"></i> Margins
          </button>
        </div>

        <div class="cc-topbar-right">
          <button type="button" class="cc-tool-btn" id="cc-btn-import-photo-editor" title="Place edited photo from Photo Editor onto this canvas">
            <i class="ph-bold ph-arrow-square-in"></i> <span class="cc-hide-sm">From Photo Editor</span>
          </button>
        </div>
      </div>

      <!-- 3-Pane Workspace -->
      <div class="cc-workspace">
        <!-- Left Panel: Add Overlays & Layers Stack -->
        <aside class="cc-left-pane" aria-label="Layers">
          <div class="cc-add-grid">
            <button type="button" class="cc-add-btn cc-add-primary" id="cc-btn-add-image">
              <i class="ph-bold ph-image-square"></i> Add image overlay
            </button>
            <button type="button" class="cc-add-btn" id="cc-btn-add-text">
              <i class="ph-bold ph-text-t"></i> Add text
            </button>
            <button type="button" class="cc-add-btn" id="cc-btn-add-shape">
              <i class="ph-bold ph-shapes"></i> Add shape
            </button>
          </div>

          <div class="cc-pane-header">
            <span class="cc-pane-title">Layers</span>
            <span class="text-xs text-muted" id="cc-layers-count">0 layers</span>
          </div>

          <div class="cc-layers-list" id="cc-layers-list"></div>

          <div class="cc-layers-footer">
            <div class="flex-row gap-1">
              <button type="button" class="cc-mini-icon" id="cc-layer-up" title="Bring forward"><i class="ph-bold ph-arrow-up"></i></button>
              <button type="button" class="cc-mini-icon" id="cc-layer-down" title="Send backward"><i class="ph-bold ph-arrow-down"></i></button>
              <button type="button" class="cc-mini-icon" id="cc-layer-dup" title="Duplicate layer (⌘D)"><i class="ph-bold ph-copy"></i></button>
            </div>
            <button type="button" class="cc-mini-icon" id="cc-layer-del" title="Delete selected layer" style="color: var(--error);"><i class="ph-bold ph-trash"></i></button>
          </div>
        </aside>

        <!-- Center Interactive Canvas Stage + Dynamic Rulers -->
        <section class="cc-stage-shell" aria-label="Canvas stage">
          <div class="cc-ruler-corner" id="cc-ruler-unit-tag" title="Active ruler unit">mm</div>
          <canvas class="cc-ruler-top" id="cc-ruler-top"></canvas>
          <canvas class="cc-ruler-left" id="cc-ruler-left"></canvas>

          <div class="cc-viewport" id="cc-viewport">
            <canvas class="cc-stage-canvas" id="cc-stage-canvas"></canvas>

            <div class="cc-zoom-pill">
              <button type="button" class="cc-mini-icon" id="cc-zoom-out" title="Zoom out"><i class="ph-bold ph-minus"></i></button>
              <span id="cc-zoom-label" style="min-width: 40px; text-align: center;">25%</span>
              <button type="button" class="cc-mini-icon" id="cc-zoom-in" title="Zoom in"><i class="ph-bold ph-plus"></i></button>
              <button type="button" class="cc-mini-icon" id="cc-zoom-fit" title="Fit page to screen"><i class="ph-bold ph-corners-out"></i></button>
            </div>

            <div class="cc-live-hud" id="cc-live-hud">0 × 0 cm</div>
          </div>
        </section>

        <!-- Right Inspector & Export Panel -->
        <aside class="cc-right-pane" aria-label="Layer properties and export">
          <div class="cc-pane-header">
            <span class="cc-pane-title" id="cc-inspector-title">Properties</span>
            <select id="cc-layer-unit" class="cc-select" style="height: 26px; font-size: 11.5px; padding: 0 22px 0 8px;" title="Measurement unit for resizing overlays">
              <option value="px">px</option>
              <option value="in">in</option>
              <option value="cm" selected>cm</option>
              <option value="mm">mm</option>
              <option value="pt">pt</option>
              <option value="pc">pc</option>
            </select>
          </div>

          <div class="cc-inspector-scroll" id="cc-inspector-scroll"></div>

          <div class="cc-export-bar">
            <div class="cc-row-2" style="grid-template-columns: minmax(0, 1fr) 88px;">
              <select id="cc-export-format" class="cc-select" aria-label="Export format">
                <option value="png">PNG (Lossless)</option>
                <option value="jpg">JPG (Compressed)</option>
                <option value="webp">WebP (Modern)</option>
                <option value="pdf">Print PDF (1:1 Scale)</option>
              </select>
              <input type="number" id="cc-export-quality" class="cc-num-input" min="10" max="100" value="92" title="JPG/WebP Quality (%)" style="display: none;">
              <div class="cc-pixel-readout" id="cc-export-dims-mini" style="height: 34px; padding: 0 8px; justify-content: center; font-size: 11px;">
                <strong>2480×3508</strong>
              </div>
            </div>
            <button type="button" class="cc-export-btn" id="cc-btn-export">
              <i class="ph-bold ph-download-simple"></i> <span id="cc-export-btn-label">Export PNG</span>
            </button>
          </div>
        </aside>
      </div>

      <!-- Mobile Pane Switcher -->
      <nav class="cc-mobile-tabs" aria-label="Studio panels">
        <button type="button" class="cc-mobile-tab active" data-pane="canvas"><i class="ph-bold ph-frame-corners"></i> Canvas</button>
        <button type="button" class="cc-mobile-tab" data-pane="layers"><i class="ph-bold ph-stack"></i> Layers</button>
        <button type="button" class="cc-mobile-tab" data-pane="inspect"><i class="ph-bold ph-sliders-horizontal"></i> Resize</button>
      </nav>
    </div>
  `;

  const modalEl = container.querySelector('#cc-newdoc-backdrop');
  const studioEl = container.querySelector('#cc-studio-overlay');
  if (modalEl) document.body.appendChild(modalEl);

  const embeddedHost = document.getElementById('view-custom-canvas');
  if (embeddedHost && studioEl) {
    embeddedHost.appendChild(studioEl);
  } else if (studioEl) {
    document.body.appendChild(studioEl);
  }

  bindNewDocEvents();
  bindStudioEvents();
}

// ======================== NEW DOCUMENT MODAL ========================
function renderPresetTiles() {
  const host = document.getElementById('cc-preset-cards');
  if (!host) return;

  const list = ccState.activeCategory === 'saved'
    ? ccState.savedPresets
    : PAGE_PRESETS.filter((p) => p.category === ccState.activeCategory);

  if (!list.length) {
    host.innerHTML = `
      <div class="cc-empty-hint" style="grid-column: 1 / -1;">
        No saved presets yet. Enter any custom width, height, and unit on the right, then click <strong>Save preset</strong>.
      </div>
    `;
    return;
  }

  host.innerHTML = list.map((p) => {
    const ratio = p.width / Math.max(0.01, p.height);
    let pw = 36, ph = 36;
    if (ratio >= 1) {
      pw = 44;
      ph = Math.max(18, Math.round(44 / ratio));
    } else {
      ph = 44;
      pw = Math.max(18, Math.round(44 * ratio));
    }
    const isActive = ccState.selectedPresetId === p.id;
    const isSaved = ccState.activeCategory === 'saved';
    return `
      <div class="cc-preset-tile ${isActive ? 'active' : ''}" data-preset-id="${p.id}">
        ${isSaved ? `<button type="button" class="cc-preset-del" data-del-preset="${p.id}" title="Delete preset"><i class="ph-bold ph-x"></i></button>` : ''}
        <div class="cc-preset-ratio-box">
          <div class="cc-preset-paper" style="width:${pw}px;height:${ph}px;"></div>
        </div>
        <div class="cc-preset-tile-name">${escapeHtml(p.name)}</div>
        <div class="cc-preset-tile-meta">${escapeHtml(p.meta || `${formatUnitValue(p.width, p.unit)} × ${formatUnitValue(p.height, p.unit)} ${p.unit}`)}</div>
      </div>
    `;
  }).join('');

  host.querySelectorAll('.cc-preset-tile').forEach((tile) => {
    tile.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-del-preset]');
      if (delBtn) {
        e.stopPropagation();
        const delId = delBtn.getAttribute('data-del-preset');
        ccState.savedPresets = ccState.savedPresets.filter((x) => x.id !== delId);
        persistSavedPresets();
        renderPresetTiles();
        notify('Saved preset removed');
        return;
      }
      const id = tile.getAttribute('data-preset-id');
      const all = [...PAGE_PRESETS, ...ccState.savedPresets];
      const found = all.find((x) => x.id === id);
      if (!found) return;
      ccState.selectedPresetId = found.id;
      ccState.draft.name = found.name;
      ccState.draft.width = found.width;
      ccState.draft.height = found.height;
      ccState.draft.unit = normalizeUnit(found.unit);
      ccState.draft.dpi = sanitizeDpi(found.dpi || 300);
      syncNewDocInputsFromDraft();
      renderPresetTiles();
    });
  });
}

function syncNewDocInputsFromDraft() {
  const d = ccState.draft;
  const nameEl = document.getElementById('cc-doc-name');
  const wEl = document.getElementById('cc-doc-width');
  const hEl = document.getElementById('cc-doc-height');
  const uEl = document.getElementById('cc-doc-unit');
  const dpiEl = document.getElementById('cc-doc-dpi');
  const bgEl = document.getElementById('cc-doc-bg');
  const bgColorEl = document.getElementById('cc-doc-bg-color');
  const bgHexEl = document.getElementById('cc-doc-bg-hex');
  const customWrap = document.getElementById('cc-doc-custom-bg-wrap');
  const marginEl = document.getElementById('cc-doc-margin');

  if (nameEl) nameEl.value = d.name;
  if (wEl) wEl.value = formatUnitValue(d.width, d.unit);
  if (hEl) hEl.value = formatUnitValue(d.height, d.unit);
  if (uEl) uEl.value = d.unit;
  if (dpiEl) dpiEl.value = String(d.dpi);
  if (bgEl) bgEl.value = d.bgType;
  if (bgColorEl) bgColorEl.value = d.bgColor;
  if (bgHexEl) bgHexEl.textContent = d.bgColor.toUpperCase();
  if (customWrap) customWrap.style.display = d.bgType === 'custom' ? 'flex' : 'none';
  if (marginEl) marginEl.value = String(d.marginMm);

  const portraitBtn = document.getElementById('cc-orient-portrait');
  const landscapeBtn = document.getElementById('cc-orient-landscape');
  const isPortrait = Number(d.height) >= Number(d.width);
  if (portraitBtn) portraitBtn.classList.toggle('active', isPortrait);
  if (landscapeBtn) landscapeBtn.classList.toggle('active', !isPortrait);

  updatePixelReadout();
}

function updatePixelReadout() {
  const d = ccState.draft;
  const resolved = resolveDocumentPixels(d.width, d.height, d.unit, d.dpi);
  const el = document.getElementById('cc-pixel-readout');
  if (!el) return;
  const mmText = `${Math.round(resolved.widthMm)} × ${Math.round(resolved.heightMm)} mm`;
  el.innerHTML = `
    <span>${mmText}${resolved.clamped ? ' · Capped at 8192 px' : ''}</span>
    <strong>${resolved.widthPx} × ${resolved.heightPx} px</strong>
  `;
}

function bindNewDocEvents() {
  const backdrop = document.getElementById('cc-newdoc-backdrop');
  const closeModal = () => backdrop.classList.remove('open');

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  document.getElementById('cc-newdoc-close').addEventListener('click', closeModal);
  document.getElementById('cc-newdoc-tl-close').addEventListener('click', closeModal);
  document.getElementById('cc-newdoc-cancel').addEventListener('click', closeModal);

  backdrop.querySelectorAll('.cc-cat-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      ccState.activeCategory = tab.getAttribute('data-cat');
      backdrop.querySelectorAll('.cc-cat-tab').forEach((t) => t.classList.toggle('active', t === tab));
      renderPresetTiles();
    });
  });

  document.getElementById('cc-doc-name').addEventListener('input', (e) => {
    ccState.draft.name = e.target.value;
  });

  document.getElementById('cc-doc-width').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (Number.isFinite(val) && val > 0) {
      ccState.draft.width = val;
      ccState.selectedPresetId = null;
      syncOrientationButtons();
      updatePixelReadout();
    }
  });

  document.getElementById('cc-doc-height').addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    if (Number.isFinite(val) && val > 0) {
      ccState.draft.height = val;
      ccState.selectedPresetId = null;
      syncOrientationButtons();
      updatePixelReadout();
    }
  });

  document.getElementById('cc-doc-unit').addEventListener('change', (e) => {
    const prevUnit = ccState.draft.unit;
    const nextUnit = normalizeUnit(e.target.value);
    ccState.draft.width = convertUnit(ccState.draft.width, prevUnit, nextUnit, ccState.draft.dpi);
    ccState.draft.height = convertUnit(ccState.draft.height, prevUnit, nextUnit, ccState.draft.dpi);
    ccState.draft.unit = nextUnit;
    syncNewDocInputsFromDraft();
  });

  document.getElementById('cc-doc-dpi').addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    if (Number.isFinite(val) && val >= 36) {
      ccState.draft.dpi = sanitizeDpi(val);
      updatePixelReadout();
    }
  });

  document.getElementById('cc-orient-portrait').addEventListener('click', () => {
    if (ccState.draft.width > ccState.draft.height) {
      const tmp = ccState.draft.width;
      ccState.draft.width = ccState.draft.height;
      ccState.draft.height = tmp;
      syncNewDocInputsFromDraft();
    }
  });

  document.getElementById('cc-orient-landscape').addEventListener('click', () => {
    if (ccState.draft.height > ccState.draft.width) {
      const tmp = ccState.draft.width;
      ccState.draft.width = ccState.draft.height;
      ccState.draft.height = tmp;
      syncNewDocInputsFromDraft();
    }
  });

  document.getElementById('cc-doc-bg').addEventListener('change', (e) => {
    ccState.draft.bgType = e.target.value;
    if (ccState.draft.bgType === 'white') ccState.draft.bgColor = '#FFFFFF';
    if (ccState.draft.bgType === 'black') ccState.draft.bgColor = '#111113';
    syncNewDocInputsFromDraft();
  });

  document.getElementById('cc-doc-bg-color').addEventListener('input', (e) => {
    ccState.draft.bgColor = e.target.value;
    document.getElementById('cc-doc-bg-hex').textContent = e.target.value.toUpperCase();
  });

  document.getElementById('cc-doc-margin').addEventListener('input', (e) => {
    ccState.draft.marginMm = Math.max(0, Math.min(50, Number(e.target.value) || 0));
  });

  document.getElementById('cc-btn-save-preset').addEventListener('click', () => {
    const d = ccState.draft;
    const label = (d.name || 'Custom page').trim();
    const preset = {
      id: nextId('preset'),
      category: 'saved',
      name: label,
      width: Number(formatUnitValue(d.width, d.unit)),
      height: Number(formatUnitValue(d.height, d.unit)),
      unit: d.unit,
      dpi: d.dpi,
      meta: `${formatUnitValue(d.width, d.unit)} × ${formatUnitValue(d.height, d.unit)} ${d.unit} · ${d.dpi} DPI`
    };
    ccState.savedPresets = [preset, ...ccState.savedPresets].slice(0, 18);
    persistSavedPresets();
    ccState.activeCategory = 'saved';
    ccState.selectedPresetId = preset.id;
    backdrop.querySelectorAll('.cc-cat-tab').forEach((t) => {
      t.classList.toggle('active', t.getAttribute('data-cat') === 'saved');
    });
    renderPresetTiles();
    notify(`Saved "${label}" preset`);
  });

  document.getElementById('cc-newdoc-create').addEventListener('click', () => {
    const d = ccState.draft;
    const resolved = resolveDocumentPixels(d.width, d.height, d.unit, d.dpi);
    const marginPx = Math.round(unitToPx(d.marginMm, 'mm', resolved.dpi));

    const nextDoc = {
      name: (d.name || 'Untitled Document').trim(),
      widthPx: resolved.widthPx,
      heightPx: resolved.heightPx,
      unit: resolved.unit,
      dpi: resolved.dpi,
      bgType: d.bgType,
      bgColor: d.bgType === 'black' ? '#111113' : (d.bgType === 'custom' ? d.bgColor : '#FFFFFF'),
      marginPx
    };

    closeModal();
    if (ccState.modalMode === 'resize' && ccState.open) {
      ccState.doc = nextDoc;
      ccState.layerUnit = nextDoc.unit;
      syncDocHeaderUI();
      fitCanvasToViewport();
      renderAll();
      notify(`Page resized to ${formatUnitValue(pxToUnit(nextDoc.widthPx, nextDoc.unit, nextDoc.dpi), nextDoc.unit)} × ${formatUnitValue(pxToUnit(nextDoc.heightPx, nextDoc.unit, nextDoc.dpi), nextDoc.unit)} ${nextDoc.unit}`);
    } else {
      openStudioWithDocument(nextDoc);
    }
  });
}

function syncOrientationButtons() {
  const isPortrait = Number(ccState.draft.height) >= Number(ccState.draft.width);
  document.getElementById('cc-orient-portrait')?.classList.toggle('active', isPortrait);
  document.getElementById('cc-orient-landscape')?.classList.toggle('active', !isPortrait);
}

// ======================== STUDIO LIFECYCLE ========================
function openNewDocumentModal(mode = 'new') {
  mountCustomCanvasDOM();
  ccState.modalMode = mode === 'resize' ? 'resize' : 'new';

  const heading = document.getElementById('cc-newdoc-heading');
  const createBtn = document.getElementById('cc-newdoc-create');

  if (ccState.modalMode === 'resize' && ccState.open) {
    heading.textContent = 'Resize page';
    createBtn.textContent = 'Apply page size';
    ccState.draft = {
      name: ccState.doc.name,
      width: pxToUnit(ccState.doc.widthPx, ccState.doc.unit, ccState.doc.dpi),
      height: pxToUnit(ccState.doc.heightPx, ccState.doc.unit, ccState.doc.dpi),
      unit: ccState.doc.unit,
      dpi: ccState.doc.dpi,
      bgType: ccState.doc.bgType,
      bgColor: ccState.doc.bgColor,
      marginMm: Math.round(pxToUnit(ccState.doc.marginPx, 'mm', ccState.doc.dpi))
    };
  } else {
    heading.textContent = 'New document';
    createBtn.textContent = 'Create canvas';
  }

  renderPresetTiles();
  syncNewDocInputsFromDraft();
  document.getElementById('cc-newdoc-backdrop').classList.add('open');
}

function openStudioWithDocument(docConfig, keepExistingLayers = false) {
  mountCustomCanvasDOM();
  ccState.doc = { ...docConfig };
  ccState.layerUnit = docConfig.unit;
  if (!keepExistingLayers) {
    ccState.layers = [];
    ccState.selectedId = null;
    ccState.history = [];
    ccState.historyIndex = -1;
  }
  ccState.open = true;

  if (typeof window.switchStudioWorkspace === 'function') {
    window.switchStudioWorkspace('canvas', { skipCanvasAutoInit: true });
  } else {
    const view = document.getElementById('view-custom-canvas');
    if (view) view.style.display = 'flex';
  }

  syncDocHeaderUI();
  if (!keepExistingLayers) pushHistory();

  requestAnimationFrame(() => {
    resizeStageCanvas();
    fitCanvasToViewport();
    renderAll();
  });
}

function activateEmbeddedCanvas() {
  mountCustomCanvasDOM();
  ccState.open = true;
  if (ccState.historyIndex === -1) {
    syncDocHeaderUI();
    pushHistory();
  }
  requestAnimationFrame(() => {
    resizeStageCanvas();
    fitCanvasToViewport();
    renderAll();
  });
}

function closeStudio() {
  ccState.open = false;
  if (typeof window.switchStudioWorkspace === 'function') {
    window.switchStudioWorkspace('home');
  }
}

function syncDocHeaderUI() {
  const { widthPx, heightPx, unit, dpi } = ccState.doc;
  const wVal = formatUnitValue(pxToUnit(widthPx, unit, dpi), unit);
  const hVal = formatUnitValue(pxToUnit(heightPx, unit, dpi), unit);
  const summaryEl = document.getElementById('cc-doc-summary');
  const dpiEl = document.getElementById('cc-doc-dpi-pill');
  const rulerTag = document.getElementById('cc-ruler-unit-tag');
  const unitSel = document.getElementById('cc-layer-unit');
  const dimsMini = document.getElementById('cc-export-dims-mini');

  if (summaryEl) summaryEl.textContent = `${wVal} × ${hVal} ${unit}`;
  if (dpiEl) dpiEl.textContent = `${dpi} DPI`;
  if (rulerTag) rulerTag.textContent = ccState.layerUnit;
  if (unitSel) unitSel.value = ccState.layerUnit;
  if (dimsMini) dimsMini.innerHTML = `<strong>${widthPx}×${heightPx}</strong>`;
}

// ======================== LAYER CREATION ========================
function addImageLayerFromFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    addImageLayerFromDataUrl(e.target.result, file.name.replace(/\.[^.]+$/, '') || 'Image');
  };
  reader.readAsDataURL(file);
}

function addImageLayerFromDataUrl(dataUrl, label = 'Image overlay', exactPhysical = null) {
  const img = new Image();
  img.onload = () => {
    imageCache.set(dataUrl, img);
    const { widthPx, heightPx, dpi } = ccState.doc;
    let w, h;
    if (exactPhysical && exactPhysical.width > 0 && exactPhysical.height > 0 && exactPhysical.unit) {
      w = Math.max(24, Math.round(unitToPx(exactPhysical.width, exactPhysical.unit, dpi)));
      h = Math.max(24, Math.round(unitToPx(exactPhysical.height, exactPhysical.unit, dpi)));
    } else {
      const maxW = widthPx * 0.72;
      const maxH = heightPx * 0.72;
      const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight));
      w = Math.max(24, Math.round(img.naturalWidth * scale));
      h = Math.max(24, Math.round(img.naturalHeight * scale));
    }

    const layer = {
      id: nextId('img'),
      type: 'image',
      name: label,
      src: dataUrl,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      x: Math.round((widthPx - w) / 2),
      y: Math.round((heightPx - h) / 2),
      width: w,
      height: h,
      rotation: 0,
      opacity: 100,
      blendMode: 'source-over',
      visible: true,
      locked: false,
      lockAspect: true,
      flipH: false,
      flipV: false,
      radiusPct: 0,
      borderWidth: 0,
      borderColor: '#1D1D1F',
      shadow: false,
      brightness: 100,
      contrast: 100,
      saturate: 100,
      grayscale: false
    };

    ccState.layers.push(layer);
    ccState.selectedId = layer.id;
    pushHistory();
    renderAll();
    notify(`Added "${label}" overlay`);
  };
  img.src = dataUrl;
}

function addTextLayer() {
  const { widthPx, heightPx, dpi } = ccState.doc;
  const fontSizePx = Math.max(28, Math.round(unitToPx(24, 'pt', dpi)));
  const w = Math.min(Math.round(widthPx * 0.65), Math.max(240, fontSizePx * 9));
  const h = Math.max(60, Math.round(fontSizePx * 1.8));
  const layer = {
    id: nextId('txt'),
    type: 'text',
    name: 'Heading text',
    text: 'Studio Title',
    fontFamily: 'Inter, -apple-system, sans-serif',
    fontSizePx,
    fontWeight: '600',
    color: ccState.doc.bgType === 'black' ? '#F5F5F7' : '#1D1D1F',
    align: 'center',
    x: Math.round((widthPx - w) / 2),
    y: Math.round((heightPx - h) / 2),
    width: w,
    height: h,
    rotation: 0,
    opacity: 100,
    blendMode: 'source-over',
    visible: true,
    locked: false,
    lockAspect: false,
    flipH: false,
    flipV: false,
    shadow: false
  };
  ccState.layers.push(layer);
  ccState.selectedId = layer.id;
  pushHistory();
  renderAll();
}

function addShapeLayer() {
  const { widthPx, heightPx } = ccState.doc;
  const size = Math.max(80, Math.round(Math.min(widthPx, heightPx) * 0.28));
  const layer = {
    id: nextId('shp'),
    type: 'shape',
    name: 'Rectangle shape',
    shape: 'rect', // 'rect' | 'ellipse' | 'line'
    fillColor: '#007AFF',
    fillEnabled: true,
    borderWidth: Math.max(2, Math.round(size * 0.015)),
    borderColor: '#1D1D1F',
    radiusPct: 12,
    x: Math.round((widthPx - size) / 2),
    y: Math.round((heightPx - size) / 2),
    width: size,
    height: size,
    rotation: 0,
    opacity: 100,
    blendMode: 'source-over',
    visible: true,
    locked: false,
    lockAspect: false,
    flipH: false,
    flipV: false,
    shadow: false
  };
  ccState.layers.push(layer);
  ccState.selectedId = layer.id;
  pushHistory();
  renderAll();
}

function duplicateSelectedLayer() {
  const sel = getSelectedLayer();
  if (!sel) return;
  const offset = Math.max(12, Math.round(Math.min(ccState.doc.widthPx, ccState.doc.heightPx) * 0.025));
  const clone = JSON.parse(JSON.stringify(sel));
  clone.id = nextId(sel.type.slice(0, 3));
  clone.name = `${sel.name} copy`;
  clone.x = Math.round(sel.x + offset);
  clone.y = Math.round(sel.y + offset);
  clone.locked = false;
  if (clone.type === 'image') ensureImageLoaded(clone.src);
  ccState.layers.push(clone);
  ccState.selectedId = clone.id;
  pushHistory();
  renderAll();
}

function deleteSelectedLayer() {
  if (!ccState.selectedId) return;
  ccState.layers = ccState.layers.filter((l) => l.id !== ccState.selectedId);
  ccState.selectedId = ccState.layers.length ? ccState.layers[ccState.layers.length - 1].id : null;
  pushHistory();
  renderAll();
}

function autoTileSelectedLayer(gapInLayerUnit) {
  const sel = getSelectedLayer();
  if (!sel) return;
  const gapPx = Math.max(0, Math.round(unitToPx(gapInLayerUnit, ccState.layerUnit, ccState.doc.dpi)));
  const marginPx = ccState.doc.marginPx || Math.round(unitToPx(5, 'mm', ccState.doc.dpi));
  const tiled = computeAutoTilePositions(ccState.doc.widthPx, ccState.doc.heightPx, sel.width, sel.height, gapPx, marginPx);

  // Move original to first slot & stamp copies into remaining slots
  const first = tiled.positions[0];
  sel.x = first.x;
  sel.y = first.y;

  const copies = [];
  for (let i = 1; i < tiled.positions.length && i < 64; i++) {
    const pos = tiled.positions[i];
    const clone = JSON.parse(JSON.stringify(sel));
    clone.id = nextId(sel.type.slice(0, 3));
    clone.name = `${sel.name} #${i + 1}`;
    clone.x = pos.x;
    clone.y = pos.y;
    if (clone.type === 'image') ensureImageLoaded(clone.src);
    copies.push(clone);
  }
  ccState.layers.push(...copies);
  pushHistory();
  renderAll();
  notify(`Tiled ${tiled.cols} × ${tiled.rows} (${Math.min(tiled.count, 64)} copies) at exact size`);
}

// ======================== RENDERING ENGINE ========================
function resizeStageCanvas() {
  const vp = document.getElementById('cc-viewport');
  const canvas = document.getElementById('cc-stage-canvas');
  const rTop = document.getElementById('cc-ruler-top');
  const rLeft = document.getElementById('cc-ruler-left');
  if (!vp || !canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = vp.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);

  if (rTop) {
    rTop.width = Math.round(rect.width * dpr);
    rTop.height = Math.round(24 * dpr);
  }
  if (rLeft) {
    rLeft.width = Math.round(24 * dpr);
    rLeft.height = Math.round(rect.height * dpr);
  }
}

function fitCanvasToViewport() {
  const vp = document.getElementById('cc-viewport');
  if (!vp) return;
  const rect = vp.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const pad = 44;
  const zx = (rect.width - pad * 2) / ccState.doc.widthPx;
  const zy = (rect.height - pad * 2) / ccState.doc.heightPx;
  ccState.zoom = Math.max(0.04, Math.min(4, Math.min(zx, zy)));
  ccState.panX = (rect.width - ccState.doc.widthPx * ccState.zoom) / 2;
  ccState.panY = (rect.height - ccState.doc.heightPx * ccState.zoom) / 2;
  updateZoomLabel();
}

function setZoom(nextZoom, pivotScreenX = null, pivotScreenY = null) {
  const vp = document.getElementById('cc-viewport');
  if (!vp) return;
  const rect = vp.getBoundingClientRect();
  const px = pivotScreenX !== null ? pivotScreenX : rect.width / 2;
  const py = pivotScreenY !== null ? pivotScreenY : rect.height / 2;
  const clamped = Math.max(0.04, Math.min(6, nextZoom));
  const docX = (px - ccState.panX) / ccState.zoom;
  const docY = (py - ccState.panY) / ccState.zoom;
  ccState.zoom = clamped;
  ccState.panX = px - docX * clamped;
  ccState.panY = py - docY * clamped;
  updateZoomLabel();
  renderStage();
}

function updateZoomLabel() {
  const lbl = document.getElementById('cc-zoom-label');
  if (lbl) lbl.textContent = `${Math.round(ccState.zoom * 100)}%`;
}

function screenToDoc(sx, sy) {
  return {
    x: (sx - ccState.panX) / ccState.zoom,
    y: (sy - ccState.panY) / ccState.zoom
  };
}

function docToScreen(dx, dy) {
  return {
    x: ccState.panX + dx * ccState.zoom,
    y: ccState.panY + dy * ccState.zoom
  };
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Draw all document contents (background + layers) onto any canvas context at doc scale.
 * Used identically for live viewport rendering AND full-resolution export!
 */
function paintDocumentToContext(ctx, doc, layers, options = {}) {
  const { includeTransparencyChecker = false } = options;
  const { widthPx, heightPx, bgType, bgColor } = doc;

  if (bgType === 'transparent') {
    if (includeTransparencyChecker) {
      const cell = Math.max(12, Math.round(Math.min(widthPx, heightPx) / 48));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, widthPx, heightPx);
      ctx.fillStyle = '#E5E5EA';
      for (let y = 0; y < heightPx; y += cell) {
        for (let x = 0; x < widthPx; x += cell) {
          if (((x / cell) + (y / cell)) % 2 === 1) {
            ctx.fillRect(x, y, cell, cell);
          }
        }
      }
    }
  } else {
    ctx.fillStyle = bgType === 'black' ? '#111113' : (bgType === 'custom' ? bgColor : '#FFFFFF');
    ctx.fillRect(0, 0, widthPx, heightPx);
  }

  for (const layer of layers) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (layer.opacity ?? 100) / 100));
    ctx.globalCompositeOperation = layer.blendMode || 'source-over';

    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    ctx.translate(cx, cy);
    if (layer.rotation) ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.scale(layer.flipH ? -1 : 1, layer.flipV ? -1 : 1);

    const hw = layer.width / 2;
    const hh = layer.height / 2;

    if (layer.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.24)';
      ctx.shadowBlur = Math.max(8, Math.round(Math.min(layer.width, layer.height) * 0.06));
      ctx.shadowOffsetY = Math.max(3, Math.round(Math.min(layer.width, layer.height) * 0.025));
    }

    if (layer.type === 'image') {
      const img = ensureImageLoaded(layer.src);
      const radiusPx = ((layer.radiusPct || 0) / 100) * Math.min(layer.width, layer.height);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        if (radiusPx > 0) {
          drawRoundedRectPath(ctx, -hw, -hh, layer.width, layer.height, radiusPx);
          ctx.clip();
        }
        const filters = [];
        if ((layer.brightness ?? 100) !== 100) filters.push(`brightness(${layer.brightness}%)`);
        if ((layer.contrast ?? 100) !== 100) filters.push(`contrast(${layer.contrast}%)`);
        if ((layer.saturate ?? 100) !== 100) filters.push(`saturate(${layer.saturate}%)`);
        if (layer.grayscale) filters.push('grayscale(100%)');
        if (filters.length) ctx.filter = filters.join(' ');
        ctx.drawImage(img, -hw, -hh, layer.width, layer.height);
        ctx.restore();
      } else {
        ctx.fillStyle = '#E5E5EA';
        ctx.fillRect(-hw, -hh, layer.width, layer.height);
      }

      if (layer.borderWidth > 0) {
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = layer.borderColor || '#1D1D1F';
        ctx.lineWidth = layer.borderWidth;
        drawRoundedRectPath(ctx, -hw, -hh, layer.width, layer.height, radiusPx);
        ctx.stroke();
      }
    } else if (layer.type === 'shape') {
      const radiusPx = ((layer.radiusPct || 0) / 100) * Math.min(layer.width, layer.height);
      if (layer.shape === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
        if (layer.fillEnabled) {
          ctx.fillStyle = layer.fillColor || '#007AFF';
          ctx.fill();
        }
        if (layer.borderWidth > 0) {
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = layer.borderColor || '#1D1D1F';
          ctx.lineWidth = layer.borderWidth;
          ctx.stroke();
        }
      } else if (layer.shape === 'line') {
        ctx.strokeStyle = layer.fillColor || layer.borderColor || '#007AFF';
        ctx.lineWidth = Math.max(2, layer.borderWidth || 6);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-hw, 0);
        ctx.lineTo(hw, 0);
        ctx.stroke();
      } else {
        drawRoundedRectPath(ctx, -hw, -hh, layer.width, layer.height, radiusPx);
        if (layer.fillEnabled) {
          ctx.fillStyle = layer.fillColor || '#007AFF';
          ctx.fill();
        }
        if (layer.borderWidth > 0) {
          ctx.shadowColor = 'transparent';
          ctx.strokeStyle = layer.borderColor || '#1D1D1F';
          ctx.lineWidth = layer.borderWidth;
          ctx.stroke();
        }
      }
    } else if (layer.type === 'text') {
      const lines = String(layer.text || '').split('\n');
      const fontSize = Math.max(8, layer.fontSizePx || 32);
      const lineHeight = fontSize * 1.24;
      ctx.font = `${layer.fontWeight || '600'} ${fontSize}px ${layer.fontFamily || 'Inter, -apple-system, sans-serif'}`;
      ctx.fillStyle = layer.color || '#1D1D1F';
      ctx.textBaseline = 'middle';
      ctx.textAlign = layer.align || 'center';

      const anchorX = layer.align === 'left' ? -hw + 8 : (layer.align === 'right' ? hw - 8 : 0);
      const totalH = lines.length * lineHeight;
      const startY = -totalH / 2 + lineHeight / 2;
      lines.forEach((line, idx) => {
        ctx.fillText(line, anchorX, startY + idx * lineHeight);
      });
    }

    ctx.restore();
  }
}

function renderRulers() {
  const rTop = document.getElementById('cc-ruler-top');
  const rLeft = document.getElementById('cc-ruler-left');
  if (!rTop || !rLeft) return;

  const dpr = window.devicePixelRatio || 1;
  const isDark = document.body.classList.contains('dark');
  const bg = isDark ? '#161618' : '#FFFFFF';
  const tickColor = isDark ? '#58585E' : '#C7C7CC';
  const textColor = isDark ? '#A1A1A6' : '#6E6E73';
  const accentBg = isDark ? 'rgba(0, 122, 255, 0.14)' : 'rgba(0, 122, 255, 0.08)';

  const unit = ccState.layerUnit;
  const pxPerUnitDoc = unitToPx(1, unit, ccState.doc.dpi);
  const pxPerUnitScreen = pxPerUnitDoc * ccState.zoom;
  const stepUnit = computeRulerStep(pxPerUnitScreen, unit);

  // Top Ruler
  const tCtx = rTop.getContext('2d');
  const tw = rTop.width / dpr;
  tCtx.save();
  tCtx.scale(dpr, dpr);
  tCtx.fillStyle = bg;
  tCtx.fillRect(0, 0, tw, 24);

  // Highlight page span on ruler
  const pageLeft = ccState.panX;
  const pageRight = ccState.panX + ccState.doc.widthPx * ccState.zoom;
  tCtx.fillStyle = accentBg;
  tCtx.fillRect(pageLeft, 0, Math.max(0, pageRight - pageLeft), 24);

  const startUnitX = Math.floor(pxToUnit(-ccState.panX / ccState.zoom, unit, ccState.doc.dpi) / stepUnit) * stepUnit;
  const endUnitX = pxToUnit((tw - ccState.panX) / ccState.zoom, unit, ccState.doc.dpi) + stepUnit;

  tCtx.strokeStyle = tickColor;
  tCtx.fillStyle = textColor;
  tCtx.font = '500 9.5px Inter, -apple-system, sans-serif';
  tCtx.textBaseline = 'top';
  tCtx.beginPath();

  let guard = 0;
  for (let u = startUnitX; u <= endUnitX && guard < 240; u += stepUnit, guard++) {
    const sx = Math.round(ccState.panX + unitToPx(u, unit, ccState.doc.dpi) * ccState.zoom) + 0.5;
    tCtx.moveTo(sx, 14);
    tCtx.lineTo(sx, 24);
    tCtx.fillText(formatUnitValue(u, unit), sx + 3, 2);

    // Mid tick
    const midSx = Math.round(ccState.panX + unitToPx(u + stepUnit / 2, unit, ccState.doc.dpi) * ccState.zoom) + 0.5;
    tCtx.moveTo(midSx, 18);
    tCtx.lineTo(midSx, 24);
  }
  tCtx.stroke();
  tCtx.restore();

  // Left Ruler
  const lCtx = rLeft.getContext('2d');
  const lh = rLeft.height / dpr;
  lCtx.save();
  lCtx.scale(dpr, dpr);
  lCtx.fillStyle = bg;
  lCtx.fillRect(0, 0, 24, lh);

  const pageTop = ccState.panY;
  const pageBottom = ccState.panY + ccState.doc.heightPx * ccState.zoom;
  lCtx.fillStyle = accentBg;
  lCtx.fillRect(0, pageTop, 24, Math.max(0, pageBottom - pageTop));

  const startUnitY = Math.floor(pxToUnit(-ccState.panY / ccState.zoom, unit, ccState.doc.dpi) / stepUnit) * stepUnit;
  const endUnitY = pxToUnit((lh - ccState.panY) / ccState.zoom, unit, ccState.doc.dpi) + stepUnit;

  lCtx.strokeStyle = tickColor;
  lCtx.fillStyle = textColor;
  lCtx.font = '500 9.5px Inter, -apple-system, sans-serif';
  lCtx.textBaseline = 'top';
  lCtx.beginPath();

  guard = 0;
  for (let u = startUnitY; u <= endUnitY && guard < 240; u += stepUnit, guard++) {
    const sy = Math.round(ccState.panY + unitToPx(u, unit, ccState.doc.dpi) * ccState.zoom) + 0.5;
    lCtx.moveTo(14, sy);
    lCtx.lineTo(24, sy);
    lCtx.save();
    lCtx.translate(2, sy + 3);
    lCtx.rotate(-Math.PI / 2);
    lCtx.fillText(formatUnitValue(u, unit), -22, 0);
    lCtx.restore();

    const midSy = Math.round(ccState.panY + unitToPx(u + stepUnit / 2, unit, ccState.doc.dpi) * ccState.zoom) + 0.5;
    lCtx.moveTo(18, midSy);
    lCtx.lineTo(24, midSy);
  }
  lCtx.stroke();
  lCtx.restore();
}

function getSelectionHandlesScreen(layer) {
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  const rad = ((layer.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const toWorld = (lx, ly) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos
  });

  const hw = layer.width / 2;
  const hh = layer.height / 2;
  const pts = {
    nw: toWorld(-hw, -hh),
    n: toWorld(0, -hh),
    ne: toWorld(hw, -hh),
    e: toWorld(hw, 0),
    se: toWorld(hw, hh),
    s: toWorld(0, hh),
    sw: toWorld(-hw, hh),
    w: toWorld(-hw, 0),
    rot: toWorld(0, -hh - (26 / Math.max(0.05, ccState.zoom)))
  };

  const screenPts = {};
  for (const [k, p] of Object.entries(pts)) {
    screenPts[k] = docToScreen(p.x, p.y);
  }
  return screenPts;
}

function renderStage() {
  const canvas = document.getElementById('cc-stage-canvas');
  if (!canvas || !ccState.open) return;

  const dpr = window.devicePixelRatio || 1;
  const vw = canvas.width / dpr;
  const vh = canvas.height / dpr;
  const ctx = canvas.getContext('2d');

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, vw, vh);

  const { widthPx, heightPx, marginPx } = ccState.doc;
  const pageW = widthPx * ccState.zoom;
  const pageH = heightPx * ccState.zoom;

  // Page drop shadow on workspace mat
  ctx.save();
  ctx.shadowColor = document.body.classList.contains('dark')
    ? 'rgba(0, 0, 0, 0.55)'
    : 'rgba(0, 0, 0, 0.14)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(ccState.panX, ccState.panY, pageW, pageH);
  ctx.restore();

  // Clip and paint document at zoomed doc coordinates
  ctx.save();
  ctx.beginPath();
  ctx.rect(ccState.panX, ccState.panY, pageW, pageH);
  ctx.clip();
  ctx.translate(ccState.panX, ccState.panY);
  ctx.scale(ccState.zoom, ccState.zoom);

  paintDocumentToContext(ctx, ccState.doc, ccState.layers, { includeTransparencyChecker: true });

  // Optional Unit Grid Overlay
  if (ccState.showGrid) {
    const stepUnit = computeRulerStep(unitToPx(1, ccState.layerUnit, ccState.doc.dpi) * ccState.zoom, ccState.layerUnit);
    const stepPx = unitToPx(stepUnit, ccState.layerUnit, ccState.doc.dpi);
    ctx.strokeStyle = 'rgba(0, 122, 255, 0.18)';
    ctx.lineWidth = 1 / ccState.zoom;
    ctx.beginPath();
    for (let x = stepPx; x < widthPx; x += stepPx) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, heightPx);
    }
    for (let y = stepPx; y < heightPx; y += stepPx) {
      ctx.moveTo(0, y);
      ctx.lineTo(widthPx, y);
    }
    ctx.stroke();
  }

  // Optional Safety Margin Guide
  if (ccState.showMargins && marginPx > 0 && marginPx * 2 < Math.min(widthPx, heightPx)) {
    ctx.strokeStyle = 'rgba(0, 122, 255, 0.42)';
    ctx.lineWidth = 1 / ccState.zoom;
    ctx.setLineDash([5 / ccState.zoom, 4 / ccState.zoom]);
    ctx.strokeRect(marginPx, marginPx, widthPx - marginPx * 2, heightPx - marginPx * 2);
    ctx.setLineDash([]);
  }

  ctx.restore();

  // Crisp page border
  ctx.strokeStyle = document.body.classList.contains('dark') ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(ccState.panX) + 0.5, Math.round(ccState.panY) + 0.5, Math.round(pageW), Math.round(pageH));

  // Smart Alignment Guides
  if (ccState.activeGuides.x !== null) {
    const gx = Math.round(ccState.panX + ccState.activeGuides.x * ccState.zoom) + 0.5;
    ctx.strokeStyle = '#FF2D55';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gx, ccState.panY);
    ctx.lineTo(gx, ccState.panY + pageH);
    ctx.stroke();
  }
  if (ccState.activeGuides.y !== null) {
    const gy = Math.round(ccState.panY + ccState.activeGuides.y * ccState.zoom) + 0.5;
    ctx.strokeStyle = '#FF2D55';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ccState.panX, gy);
    ctx.lineTo(ccState.panX + pageW, gy);
    ctx.stroke();
  }

  // Selected Layer Bounding Box & 8 Resize Handles + Rotation Knob
  const sel = getSelectedLayer();
  if (sel && sel.visible) {
    const h = getSelectionHandlesScreen(sel);
    ctx.save();
    ctx.strokeStyle = '#007AFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(h.nw.x, h.nw.y);
    ctx.lineTo(h.ne.x, h.ne.y);
    ctx.lineTo(h.se.x, h.se.y);
    ctx.lineTo(h.sw.x, h.sw.y);
    ctx.closePath();
    ctx.stroke();

    if (!sel.locked) {
      // Rotation stem
      ctx.beginPath();
      ctx.moveTo(h.n.x, h.n.y);
      ctx.lineTo(h.rot.x, h.rot.y);
      ctx.stroke();

      // Rotation knob
      ctx.beginPath();
      ctx.arc(h.rot.x, h.rot.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#007AFF';
      ctx.lineWidth = 1.75;
      ctx.stroke();

      // 8 resize handles
      for (const key of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
        const pt = h[key];
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#007AFF';
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.roundRect(pt.x - 4.5, pt.y - 4.5, 9, 9, 2.5);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  ctx.restore();
  renderRulers();
}

// ======================== LAYERS & INSPECTOR UI ========================
function renderLayersList() {
  const listEl = document.getElementById('cc-layers-list');
  const countEl = document.getElementById('cc-layers-count');
  if (!listEl) return;

  if (countEl) {
    countEl.textContent = `${ccState.layers.length} ${ccState.layers.length === 1 ? 'layer' : 'layers'}`;
  }

  if (!ccState.layers.length) {
    listEl.innerHTML = `
      <div class="cc-empty-hint">
        Drop images onto the canvas, paste with <strong>⌘V</strong>, or click <strong>Add image overlay</strong> above.
      </div>
    `;
    return;
  }

  // Show top-most layer first (Photoshop convention)
  const reversed = [...ccState.layers].reverse();
  const unit = ccState.layerUnit;
  const dpi = ccState.doc.dpi;

  listEl.innerHTML = reversed.map((layer) => {
    const isSel = layer.id === ccState.selectedId;
    const wU = formatUnitValue(pxToUnit(layer.width, unit, dpi), unit);
    const hU = formatUnitValue(pxToUnit(layer.height, unit, dpi), unit);
    const thumb = layer.type === 'image'
      ? `<img src="${layer.src}" alt="">`
      : (layer.type === 'text' ? '<i class="ph-bold ph-text-t"></i>' : '<i class="ph-bold ph-shapes"></i>');

    return `
      <div class="cc-layer-item ${isSel ? 'active' : ''}" data-layer-id="${layer.id}">
        <div class="cc-layer-thumb">${thumb}</div>
        <div class="cc-layer-info">
          <div class="cc-layer-name">${escapeHtml(layer.name)}</div>
          <div class="cc-layer-meta">${wU} × ${hU} ${unit}</div>
        </div>
        <div class="cc-layer-actions">
          <button type="button" class="cc-mini-icon ${layer.visible ? '' : 'muted'}" data-act="vis" data-id="${layer.id}" title="${layer.visible ? 'Hide layer' : 'Show layer'}">
            <i class="ph-bold ${layer.visible ? 'ph-eye' : 'ph-eye-slash'}"></i>
          </button>
          <button type="button" class="cc-mini-icon ${layer.locked ? '' : 'muted'}" data-act="lock" data-id="${layer.id}" title="${layer.locked ? 'Unlock layer' : 'Lock layer'}">
            <i class="ph-bold ${layer.locked ? 'ph-lock-simple' : 'ph-lock-simple-open'}"></i>
          </button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('.cc-layer-item').forEach((row) => {
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (btn) {
        e.stopPropagation();
        const act = btn.getAttribute('data-act');
        const id = btn.getAttribute('data-id');
        const target = ccState.layers.find((l) => l.id === id);
        if (!target) return;
        if (act === 'vis') target.visible = !target.visible;
        if (act === 'lock') target.locked = !target.locked;
        pushHistory();
        renderAll();
        return;
      }
      ccState.selectedId = row.getAttribute('data-layer-id');
      renderAll();
    });
  });
}

function renderInspector() {
  const host = document.getElementById('cc-inspector-scroll');
  const titleEl = document.getElementById('cc-inspector-title');
  if (!host) return;

  const sel = getSelectedLayer();
  const unit = ccState.layerUnit;
  const dpi = ccState.doc.dpi;

  if (!sel) {
    if (titleEl) titleEl.textContent = 'Document';
    const docW = formatUnitValue(pxToUnit(ccState.doc.widthPx, unit, dpi), unit);
    const docH = formatUnitValue(pxToUnit(ccState.doc.heightPx, unit, dpi), unit);
    host.innerHTML = `
      <div class="cc-insp-section">
        <div class="cc-insp-head">
          <span class="cc-insp-title">Canvas page</span>
          <button type="button" class="cc-tool-btn" id="cc-insp-resize-doc" style="height: 26px; font-size: 11.5px; padding: 0 9px;">Edit size</button>
        </div>
        <div class="cc-pixel-readout">
          <span>Physical</span>
          <strong>${docW} × ${docH} ${unit}</strong>
        </div>
        <div class="cc-pixel-readout">
          <span>Pixels</span>
          <strong>${ccState.doc.widthPx} × ${ccState.doc.heightPx} px</strong>
        </div>
        <div class="cc-pixel-readout">
          <span>Resolution</span>
          <strong>${dpi} DPI</strong>
        </div>
      </div>
      <div class="cc-empty-hint">
        Add or select an image, text, or shape layer to resize it independently in <strong>px, in, cm, mm, pt, or pc</strong>.
      </div>
    `;
    document.getElementById('cc-insp-resize-doc')?.addEventListener('click', () => openNewDocumentModal('resize'));
    return;
  }

  if (titleEl) titleEl.textContent = sel.type === 'image' ? 'Image overlay' : (sel.type === 'text' ? 'Text layer' : 'Shape layer');

  const xU = formatUnitValue(pxToUnit(sel.x, unit, dpi), unit);
  const yU = formatUnitValue(pxToUnit(sel.y, unit, dpi), unit);
  const wU = formatUnitValue(pxToUnit(sel.width, unit, dpi), unit);
  const hU = formatUnitValue(pxToUnit(sel.height, unit, dpi), unit);

  const imageAdjustHtml = sel.type === 'image' ? `
    <div class="cc-insp-divider"></div>
    <div class="cc-insp-section">
      <div class="cc-insp-head">
        <span class="cc-insp-title">Image adjustments</span>
        <button type="button" class="cc-mini-icon" id="cc-adj-reset" title="Reset adjustments" style="width:auto;padding:0 6px;font-size:11px;color:var(--primary);">Reset</button>
      </div>
      <div class="cc-slider-row">
        <div class="cc-slider-head"><span>Brightness</span><strong id="cc-val-bright">${sel.brightness}%</strong></div>
        <input type="range" id="cc-inp-bright" min="40" max="180" value="${sel.brightness}">
      </div>
      <div class="cc-slider-row">
        <div class="cc-slider-head"><span>Contrast</span><strong id="cc-val-contrast">${sel.contrast}%</strong></div>
        <input type="range" id="cc-inp-contrast" min="40" max="180" value="${sel.contrast}">
      </div>
      <div class="cc-slider-row">
        <div class="cc-slider-head"><span>Saturation</span><strong id="cc-val-sat">${sel.saturate}%</strong></div>
        <input type="range" id="cc-inp-sat" min="0" max="200" value="${sel.saturate}">
      </div>
      <div class="cc-insp-head" style="padding-top: 2px;">
        <span class="text-xs" style="color: var(--text-main);">Black &amp; white</span>
        <label class="switch-parent">
          <input type="checkbox" id="cc-inp-gray" ${sel.grayscale ? 'checked' : ''}>
          <span class="switch"><span class="slider"></span></span>
        </label>
      </div>
    </div>
  ` : '';

  const textControlsHtml = sel.type === 'text' ? `
    <div class="cc-insp-divider"></div>
    <div class="cc-insp-section">
      <span class="cc-insp-title">Typography</span>
      <textarea id="cc-inp-text" class="flat-input" rows="2" style="min-height: 58px; padding: 8px 10px; font-size: 13px;">${escapeHtml(sel.text)}</textarea>
      <div class="cc-row-2">
        <div class="cc-field">
          <label class="cc-label">Font size (pt)</label>
          <input type="number" id="cc-inp-fontsize" class="cc-num-input" min="6" max="300" value="${Math.round(pxToUnit(sel.fontSizePx, 'pt', dpi))}">
        </div>
        <div class="cc-field">
          <label class="cc-label">Weight</label>
          <select id="cc-inp-fontweight" class="cc-select">
            <option value="400" ${sel.fontWeight === '400' ? 'selected' : ''}>Regular</option>
            <option value="500" ${sel.fontWeight === '500' ? 'selected' : ''}>Medium</option>
            <option value="600" ${sel.fontWeight === '600' ? 'selected' : ''}>Semibold</option>
            <option value="700" ${sel.fontWeight === '700' ? 'selected' : ''}>Bold</option>
          </select>
        </div>
      </div>
      <div class="cc-insp-head">
        <div class="flex-row gap-2">
          <div class="color-well"><input type="color" id="cc-inp-textcolor" value="${sel.color}"></div>
          <span class="text-xs text-muted">Color</span>
        </div>
        <div class="flex-row gap-1">
          <button type="button" class="cc-align-btn ${sel.align === 'left' ? 'active' : ''}" data-talign="left" style="width:30px;"><i class="ph-bold ph-text-align-left"></i></button>
          <button type="button" class="cc-align-btn ${sel.align === 'center' ? 'active' : ''}" data-talign="center" style="width:30px;"><i class="ph-bold ph-text-align-center"></i></button>
          <button type="button" class="cc-align-btn ${sel.align === 'right' ? 'active' : ''}" data-talign="right" style="width:30px;"><i class="ph-bold ph-text-align-right"></i></button>
        </div>
      </div>
    </div>
  ` : '';

  const shapeControlsHtml = sel.type === 'shape' ? `
    <div class="cc-insp-divider"></div>
    <div class="cc-insp-section">
      <span class="cc-insp-title">Shape style</span>
      <div class="cc-row-2">
        <div class="cc-field">
          <label class="cc-label">Type</label>
          <select id="cc-inp-shapetype" class="cc-select">
            <option value="rect" ${sel.shape === 'rect' ? 'selected' : ''}>Rectangle</option>
            <option value="ellipse" ${sel.shape === 'ellipse' ? 'selected' : ''}>Circle / Oval</option>
            <option value="line" ${sel.shape === 'line' ? 'selected' : ''}>Line</option>
          </select>
        </div>
        <div class="cc-field">
          <label class="cc-label">Fill</label>
          <div class="flex-row gap-2" style="height:34px;">
            <div class="color-well"><input type="color" id="cc-inp-shapefill" value="${sel.fillColor}"></div>
            <label class="switch-parent" title="Enable fill">
              <input type="checkbox" id="cc-inp-shapefill-on" ${sel.fillEnabled ? 'checked' : ''}>
              <span class="switch"><span class="slider"></span></span>
            </label>
          </div>
        </div>
      </div>
    </div>
  ` : '';

  const borderAndRadiusHtml = (sel.type === 'image' || sel.type === 'shape') ? `
    <div class="cc-slider-row">
      <div class="cc-slider-head"><span>Corner radius</span><strong id="cc-val-radius">${sel.radiusPct || 0}%</strong></div>
      <input type="range" id="cc-inp-radius" min="0" max="50" value="${sel.radiusPct || 0}">
    </div>
    <div class="cc-row-2">
      <div class="cc-field">
        <label class="cc-label">Border (px)</label>
        <input type="number" id="cc-inp-borderw" class="cc-num-input" min="0" max="80" value="${sel.borderWidth || 0}">
      </div>
      <div class="cc-field">
        <label class="cc-label">Border color</label>
        <div class="flex-row gap-2" style="height: 34px;">
          <div class="color-well"><input type="color" id="cc-inp-borderc" value="${sel.borderColor || '#1D1D1F'}"></div>
          <span class="text-xs text-muted">${(sel.borderColor || '#1D1D1F').toUpperCase()}</span>
        </div>
      </div>
    </div>
  ` : '';

  const autoTileHtml = sel.type === 'image' ? `
    <div class="cc-insp-divider"></div>
    <div class="cc-insp-section">
      <div class="cc-insp-head">
        <span class="cc-insp-title">Print sheet auto-tile</span>
        <span class="text-xs text-muted">Exact size</span>
      </div>
      <div class="cc-row-2" style="grid-template-columns: 92px minmax(0, 1fr);">
        <div class="cc-field">
          <label class="cc-label">Gap (${unit})</label>
          <input type="number" id="cc-inp-tile-gap" class="cc-num-input" step="any" min="0" value="${formatUnitValue(pxToUnit(unitToPx(3, 'mm', dpi), unit, dpi), unit)}">
        </div>
        <button type="button" class="cc-tool-btn" id="cc-btn-auto-tile" style="height: 34px; justify-content: center;">
          <i class="ph-bold ph-squares-four"></i> Tile across page
        </button>
      </div>
    </div>
  ` : '';

  host.innerHTML = `
    <!-- Exact Unit Transform -->
    <div class="cc-insp-section">
      <div class="cc-insp-head">
        <span class="cc-insp-title">Dimensions (${unit})</span>
        <button type="button" class="cc-tool-btn ${sel.lockAspect ? 'active' : ''}" id="cc-btn-lock-aspect" style="height: 26px; font-size: 11px; padding: 0 8px;" title="Lock aspect ratio while resizing">
          <i class="ph-bold ${sel.lockAspect ? 'ph-link' : 'ph-link-break'}"></i> ${sel.lockAspect ? 'Locked' : 'Free'}
        </button>
      </div>

      <div class="cc-row-2">
        <div class="cc-field">
          <label class="cc-label">Width (${unit})</label>
          <input type="number" id="cc-inp-w" class="cc-num-input" step="any" min="0.01" value="${wU}">
        </div>
        <div class="cc-field">
          <label class="cc-label">Height (${unit})</label>
          <input type="number" id="cc-inp-h" class="cc-num-input" step="any" min="0.01" value="${hU}">
        </div>
      </div>

      <div class="cc-row-2">
        <div class="cc-field">
          <label class="cc-label">X (${unit})</label>
          <input type="number" id="cc-inp-x" class="cc-num-input" step="any" value="${xU}">
        </div>
        <div class="cc-field">
          <label class="cc-label">Y (${unit})</label>
          <input type="number" id="cc-inp-y" class="cc-num-input" step="any" value="${yU}">
        </div>
      </div>

      <div class="cc-slider-row">
        <div class="cc-slider-head"><span>Rotation</span><strong id="cc-val-rot">${Math.round(sel.rotation || 0)}°</strong></div>
        <input type="range" id="cc-inp-rot" min="-180" max="180" value="${Math.round(sel.rotation || 0)}">
      </div>

      <div class="cc-align-bar" aria-label="Align to canvas">
        <button type="button" class="cc-align-btn" data-align="left" title="Align left"><i class="ph-bold ph-align-left-simple"></i></button>
        <button type="button" class="cc-align-btn" data-align="centerH" title="Center horizontally"><i class="ph-bold ph-align-center-horizontal-simple"></i></button>
        <button type="button" class="cc-align-btn" data-align="right" title="Align right"><i class="ph-bold ph-align-right-simple"></i></button>
        <button type="button" class="cc-align-btn" data-align="top" title="Align top"><i class="ph-bold ph-align-top-simple"></i></button>
        <button type="button" class="cc-align-btn" data-align="centerV" title="Center vertically"><i class="ph-bold ph-align-center-vertical-simple"></i></button>
        <button type="button" class="cc-align-btn" data-align="bottom" title="Align bottom"><i class="ph-bold ph-align-bottom-simple"></i></button>
      </div>

      <div class="cc-quick-grid">
        <button type="button" class="cc-tool-btn" id="cc-btn-fit" style="justify-content:center;height:30px;font-size:11.5px;">Fit to page</button>
        <button type="button" class="cc-tool-btn" id="cc-btn-fill" style="justify-content:center;height:30px;font-size:11.5px;">Fill page</button>
        <button type="button" class="cc-tool-btn" id="cc-btn-fliph" style="justify-content:center;height:30px;font-size:11.5px;"><i class="ph-bold ph-flip-horizontal"></i> Flip H</button>
        <button type="button" class="cc-tool-btn" id="cc-btn-rot90" style="justify-content:center;height:30px;font-size:11.5px;"><i class="ph-bold ph-arrow-clockwise"></i> Rotate 90°</button>
      </div>
    </div>

    ${textControlsHtml}
    ${shapeControlsHtml}

    <div class="cc-insp-divider"></div>

    <!-- Blending & Effects -->
    <div class="cc-insp-section">
      <span class="cc-insp-title">Appearance</span>
      <div class="cc-slider-row">
        <div class="cc-slider-head"><span>Opacity</span><strong id="cc-val-opacity">${sel.opacity}%</strong></div>
        <input type="range" id="cc-inp-opacity" min="5" max="100" value="${sel.opacity}">
      </div>
      <div class="cc-field">
        <label class="cc-label">Blend mode</label>
        <select id="cc-inp-blend" class="cc-select">
          <option value="source-over" ${sel.blendMode === 'source-over' ? 'selected' : ''}>Normal</option>
          <option value="multiply" ${sel.blendMode === 'multiply' ? 'selected' : ''}>Multiply</option>
          <option value="screen" ${sel.blendMode === 'screen' ? 'selected' : ''}>Screen</option>
          <option value="overlay" ${sel.blendMode === 'overlay' ? 'selected' : ''}>Overlay</option>
          <option value="darken" ${sel.blendMode === 'darken' ? 'selected' : ''}>Darken</option>
          <option value="lighten" ${sel.blendMode === 'lighten' ? 'selected' : ''}>Lighten</option>
          <option value="soft-light" ${sel.blendMode === 'soft-light' ? 'selected' : ''}>Soft light</option>
        </select>
      </div>
      ${borderAndRadiusHtml}
      <div class="cc-insp-head" style="padding-top: 2px;">
        <span class="text-xs" style="color: var(--text-main);">Soft drop shadow</span>
        <label class="switch-parent">
          <input type="checkbox" id="cc-inp-shadow" ${sel.shadow ? 'checked' : ''}>
          <span class="switch"><span class="slider"></span></span>
        </label>
      </div>
    </div>

    ${imageAdjustHtml}
    ${autoTileHtml}
  `;

  bindInspectorInputs(sel);
  if (typeof window.syncMacSliderTracks === 'function') {
    window.syncMacSliderTracks();
  }
}

function bindInspectorInputs(sel) {
  const unit = ccState.layerUnit;
  const dpi = ccState.doc.dpi;

  const commitDim = () => {
    renderStage();
    renderLayersList();
    pushHistory();
  };

  document.getElementById('cc-btn-lock-aspect')?.addEventListener('click', () => {
    sel.lockAspect = !sel.lockAspect;
    renderInspector();
  });

  document.getElementById('cc-inp-w')?.addEventListener('change', (e) => {
    const val = parseFloat(e.target.value);
    if (!Number.isFinite(val) || val <= 0) return;
    const nextW = Math.max(8, Math.round(unitToPx(val, unit, dpi)));
    if (sel.lockAspect && sel.width > 0) {
      const ratio = sel.height / sel.width;
      sel.height = Math.max(8, Math.round(nextW * ratio));
    }
    sel.width = nextW;
    commitDim();
    renderInspector();
  });

  document.getElementById('cc-inp-h')?.addEventListener('change', (e) => {
    const val = parseFloat(e.target.value);
    if (!Number.isFinite(val) || val <= 0) return;
    const nextH = Math.max(8, Math.round(unitToPx(val, unit, dpi)));
    if (sel.lockAspect && sel.height > 0) {
      const ratio = sel.width / sel.height;
      sel.width = Math.max(8, Math.round(nextH * ratio));
    }
    sel.height = nextH;
    commitDim();
    renderInspector();
  });

  document.getElementById('cc-inp-x')?.addEventListener('change', (e) => {
    const val = parseFloat(e.target.value);
    if (!Number.isFinite(val)) return;
    sel.x = Math.round(unitToPx(val, unit, dpi));
    commitDim();
  });

  document.getElementById('cc-inp-y')?.addEventListener('change', (e) => {
    const val = parseFloat(e.target.value);
    if (!Number.isFinite(val)) return;
    sel.y = Math.round(unitToPx(val, unit, dpi));
    commitDim();
  });

  document.getElementById('cc-inp-rot')?.addEventListener('input', (e) => {
    sel.rotation = Number(e.target.value) || 0;
    const v = document.getElementById('cc-val-rot');
    if (v) v.textContent = `${Math.round(sel.rotation)}°`;
    renderStage();
  });
  document.getElementById('cc-inp-rot')?.addEventListener('change', pushHistory);

  document.querySelectorAll('#cc-inspector-scroll [data-align]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = btn.getAttribute('data-align');
      if (a === 'left') sel.x = 0;
      if (a === 'centerH') sel.x = Math.round((ccState.doc.widthPx - sel.width) / 2);
      if (a === 'right') sel.x = Math.round(ccState.doc.widthPx - sel.width);
      if (a === 'top') sel.y = 0;
      if (a === 'centerV') sel.y = Math.round((ccState.doc.heightPx - sel.height) / 2);
      if (a === 'bottom') sel.y = Math.round(ccState.doc.heightPx - sel.height);
      pushHistory();
      renderAll();
    });
  });

  document.getElementById('cc-btn-fit')?.addEventListener('click', () => {
    const aspect = sel.width / Math.max(1, sel.height);
    const docAspect = ccState.doc.widthPx / Math.max(1, ccState.doc.heightPx);
    if (aspect > docAspect) {
      sel.width = ccState.doc.widthPx;
      sel.height = Math.round(ccState.doc.widthPx / aspect);
    } else {
      sel.height = ccState.doc.heightPx;
      sel.width = Math.round(ccState.doc.heightPx * aspect);
    }
    sel.x = Math.round((ccState.doc.widthPx - sel.width) / 2);
    sel.y = Math.round((ccState.doc.heightPx - sel.height) / 2);
    pushHistory();
    renderAll();
  });

  document.getElementById('cc-btn-fill')?.addEventListener('click', () => {
    const aspect = sel.width / Math.max(1, sel.height);
    const docAspect = ccState.doc.widthPx / Math.max(1, ccState.doc.heightPx);
    if (aspect > docAspect) {
      sel.height = ccState.doc.heightPx;
      sel.width = Math.round(ccState.doc.heightPx * aspect);
    } else {
      sel.width = ccState.doc.widthPx;
      sel.height = Math.round(ccState.doc.widthPx / aspect);
    }
    sel.x = Math.round((ccState.doc.widthPx - sel.width) / 2);
    sel.y = Math.round((ccState.doc.heightPx - sel.height) / 2);
    pushHistory();
    renderAll();
  });

  document.getElementById('cc-btn-fliph')?.addEventListener('click', () => {
    sel.flipH = !sel.flipH;
    pushHistory();
    renderStage();
  });

  document.getElementById('cc-btn-rot90')?.addEventListener('click', () => {
    let next = ((sel.rotation || 0) + 90) % 360;
    if (next > 180) next -= 360;
    sel.rotation = next;
    pushHistory();
    renderAll();
  });

  // Appearance
  document.getElementById('cc-inp-opacity')?.addEventListener('input', (e) => {
    sel.opacity = Number(e.target.value) || 100;
    const v = document.getElementById('cc-val-opacity');
    if (v) v.textContent = `${sel.opacity}%`;
    renderStage();
  });
  document.getElementById('cc-inp-opacity')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-blend')?.addEventListener('change', (e) => {
    sel.blendMode = e.target.value;
    pushHistory();
    renderStage();
  });

  document.getElementById('cc-inp-radius')?.addEventListener('input', (e) => {
    sel.radiusPct = Number(e.target.value) || 0;
    const v = document.getElementById('cc-val-radius');
    if (v) v.textContent = `${sel.radiusPct}%`;
    renderStage();
  });
  document.getElementById('cc-inp-radius')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-borderw')?.addEventListener('input', (e) => {
    sel.borderWidth = Math.max(0, Number(e.target.value) || 0);
    renderStage();
  });
  document.getElementById('cc-inp-borderw')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-borderc')?.addEventListener('input', (e) => {
    sel.borderColor = e.target.value;
    renderStage();
  });
  document.getElementById('cc-inp-borderc')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-shadow')?.addEventListener('change', (e) => {
    sel.shadow = e.target.checked;
    pushHistory();
    renderStage();
  });

  // Image Adjustments
  document.getElementById('cc-inp-bright')?.addEventListener('input', (e) => {
    sel.brightness = Number(e.target.value);
    const v = document.getElementById('cc-val-bright');
    if (v) v.textContent = `${sel.brightness}%`;
    renderStage();
  });
  document.getElementById('cc-inp-bright')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-contrast')?.addEventListener('input', (e) => {
    sel.contrast = Number(e.target.value);
    const v = document.getElementById('cc-val-contrast');
    if (v) v.textContent = `${sel.contrast}%`;
    renderStage();
  });
  document.getElementById('cc-inp-contrast')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-sat')?.addEventListener('input', (e) => {
    sel.saturate = Number(e.target.value);
    const v = document.getElementById('cc-val-sat');
    if (v) v.textContent = `${sel.saturate}%`;
    renderStage();
  });
  document.getElementById('cc-inp-sat')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-gray')?.addEventListener('change', (e) => {
    sel.grayscale = e.target.checked;
    pushHistory();
    renderStage();
  });

  document.getElementById('cc-adj-reset')?.addEventListener('click', () => {
    sel.brightness = 100;
    sel.contrast = 100;
    sel.saturate = 100;
    sel.grayscale = false;
    pushHistory();
    renderAll();
  });

  // Text Controls
  document.getElementById('cc-inp-text')?.addEventListener('input', (e) => {
    sel.text = e.target.value;
    sel.name = (e.target.value.split('\n')[0] || 'Text layer').slice(0, 22);
    renderStage();
    renderLayersList();
  });
  document.getElementById('cc-inp-text')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-fontsize')?.addEventListener('input', (e) => {
    const pt = Math.max(6, Number(e.target.value) || 18);
    sel.fontSizePx = Math.round(unitToPx(pt, 'pt', dpi));
    renderStage();
  });
  document.getElementById('cc-inp-fontsize')?.addEventListener('change', pushHistory);

  document.getElementById('cc-inp-fontweight')?.addEventListener('change', (e) => {
    sel.fontWeight = e.target.value;
    pushHistory();
    renderStage();
  });

  document.getElementById('cc-inp-textcolor')?.addEventListener('input', (e) => {
    sel.color = e.target.value;
    renderStage();
  });

  document.querySelectorAll('#cc-inspector-scroll [data-talign]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sel.align = btn.getAttribute('data-talign');
      pushHistory();
      renderAll();
    });
  });

  // Shape Controls
  document.getElementById('cc-inp-shapetype')?.addEventListener('change', (e) => {
    sel.shape = e.target.value;
    sel.name = e.target.value === 'ellipse' ? 'Circle shape' : (e.target.value === 'line' ? 'Line divider' : 'Rectangle shape');
    pushHistory();
    renderAll();
  });
  document.getElementById('cc-inp-shapefill')?.addEventListener('input', (e) => {
    sel.fillColor = e.target.value;
    renderStage();
  });
  document.getElementById('cc-inp-shapefill-on')?.addEventListener('change', (e) => {
    sel.fillEnabled = e.target.checked;
    pushHistory();
    renderStage();
  });

  // Auto-tile Print Grid
  document.getElementById('cc-btn-auto-tile')?.addEventListener('click', () => {
    const gapVal = parseFloat(document.getElementById('cc-inp-tile-gap')?.value) || 0;
    autoTileSelectedLayer(gapVal);
  });
}

function renderAll() {
  renderStage();
  renderLayersList();
  renderInspector();
  updateHistoryButtons();
}

// ======================== INTERACTION & HIT-TESTING ========================
function hitTestPointOnLayer(docX, docY, layer) {
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  const rad = -((layer.rotation || 0) * Math.PI) / 180;
  const dx = docX - cx;
  const dy = docY - cy;
  const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
  return Math.abs(lx) <= layer.width / 2 && Math.abs(ly) <= layer.height / 2;
}

function hitTestSelectionHandle(sx, sy, layer) {
  if (!layer || !layer.visible || layer.locked) return null;
  const handles = getSelectionHandlesScreen(layer);
  for (const key of ['rot', 'nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w']) {
    const pt = handles[key];
    const dist = Math.hypot(sx - pt.x, sy - pt.y);
    if (dist <= 11) return key;
  }
  return null;
}

function showLiveHud(text) {
  const hud = document.getElementById('cc-live-hud');
  if (!hud) return;
  hud.textContent = text;
  hud.classList.add('show');
}

function hideLiveHud() {
  document.getElementById('cc-live-hud')?.classList.remove('show');
}

function bindStudioEvents() {
  const overlay = document.getElementById('cc-studio-overlay');
  const vp = document.getElementById('cc-viewport');
  const fileInput = document.getElementById('cc-add-image-input');

  // Top Bar Controls
  document.getElementById('cc-btn-doc-settings').addEventListener('click', () => openNewDocumentModal('resize'));
  document.getElementById('cc-btn-top-newdoc').addEventListener('click', () => openNewDocumentModal('new'));
  document.getElementById('cc-btn-import-photo-editor')?.addEventListener('click', () => {
    if (typeof window.sendActivePhotoToCanvas === 'function') {
      window.sendActivePhotoToCanvas({ keepExistingCanvas: true });
    }
  });
  document.getElementById('cc-btn-undo').addEventListener('click', undoCanvas);
  document.getElementById('cc-btn-redo').addEventListener('click', redoCanvas);

  document.getElementById('cc-toggle-snap').addEventListener('click', (e) => {
    ccState.snapEnabled = !ccState.snapEnabled;
    e.currentTarget.classList.toggle('active', ccState.snapEnabled);
  });
  document.getElementById('cc-toggle-grid').addEventListener('click', (e) => {
    ccState.showGrid = !ccState.showGrid;
    e.currentTarget.classList.toggle('active', ccState.showGrid);
    renderStage();
  });
  document.getElementById('cc-toggle-margins').addEventListener('click', (e) => {
    ccState.showMargins = !ccState.showMargins;
    e.currentTarget.classList.toggle('active', ccState.showMargins);
    renderStage();
  });

  // Add Layers
  document.getElementById('cc-btn-add-image').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    Array.from(e.target.files || []).forEach(addImageLayerFromFile);
    e.target.value = '';
  });
  document.getElementById('cc-btn-add-text').addEventListener('click', addTextLayer);
  document.getElementById('cc-btn-add-shape').addEventListener('click', addShapeLayer);

  // Layer Stack Footer Actions
  document.getElementById('cc-layer-up').addEventListener('click', () => {
    const idx = ccState.layers.findIndex((l) => l.id === ccState.selectedId);
    if (idx >= 0 && idx < ccState.layers.length - 1) {
      ccState.layers = reorderLayers(ccState.layers, idx, idx + 1);
      pushHistory();
      renderAll();
    }
  });
  document.getElementById('cc-layer-down').addEventListener('click', () => {
    const idx = ccState.layers.findIndex((l) => l.id === ccState.selectedId);
    if (idx > 0) {
      ccState.layers = reorderLayers(ccState.layers, idx, idx - 1);
      pushHistory();
      renderAll();
    }
  });
  document.getElementById('cc-layer-dup').addEventListener('click', duplicateSelectedLayer);
  document.getElementById('cc-layer-del').addEventListener('click', deleteSelectedLayer);

  // Independent Measurement Unit Switcher in Inspector
  document.getElementById('cc-layer-unit').addEventListener('change', (e) => {
    ccState.layerUnit = normalizeUnit(e.target.value);
    const tag = document.getElementById('cc-ruler-unit-tag');
    if (tag) tag.textContent = ccState.layerUnit;
    renderAll();
  });

  // Zoom Controls
  document.getElementById('cc-zoom-in').addEventListener('click', () => setZoom(ccState.zoom * 1.25));
  document.getElementById('cc-zoom-out').addEventListener('click', () => setZoom(ccState.zoom * 0.8));
  document.getElementById('cc-zoom-fit').addEventListener('click', () => {
    fitCanvasToViewport();
    renderStage();
  });

  // Export Format Controls
  const fmtSel = document.getElementById('cc-export-format');
  const qualInp = document.getElementById('cc-export-quality');
  const dimsMini = document.getElementById('cc-export-dims-mini');
  const expLbl = document.getElementById('cc-export-btn-label');

  fmtSel.addEventListener('change', () => {
    ccState.exportFormat = fmtSel.value;
    const showQ = fmtSel.value === 'jpg' || fmtSel.value === 'webp';
    qualInp.style.display = showQ ? 'block' : 'none';
    dimsMini.style.display = showQ ? 'none' : 'flex';
    const names = { png: 'Export PNG', jpg: 'Export JPG', webp: 'Export WebP', pdf: 'Export Print PDF' };
    expLbl.textContent = names[fmtSel.value] || 'Export';
  });
  qualInp.addEventListener('input', () => {
    ccState.exportQuality = Math.max(10, Math.min(100, Number(qualInp.value) || 92));
  });
  document.getElementById('cc-btn-export').addEventListener('click', exportDocument);

  // Mobile Tabs
  overlay.querySelectorAll('.cc-mobile-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const pane = tab.getAttribute('data-pane');
      ccState.mobilePane = pane;
      overlay.setAttribute('data-mobile-pane', pane);
      overlay.querySelectorAll('.cc-mobile-tab').forEach((t) => t.classList.toggle('active', t === tab));
      if (pane === 'canvas') {
        requestAnimationFrame(() => {
          resizeStageCanvas();
          renderStage();
        });
      }
    });
  });

  // Drag & Drop Images directly onto Canvas
  vp.addEventListener('dragover', (e) => {
    e.preventDefault();
    vp.classList.add('drag-over');
  });
  vp.addEventListener('dragleave', () => vp.classList.remove('drag-over'));
  vp.addEventListener('drop', (e) => {
    e.preventDefault();
    vp.classList.remove('drag-over');
    Array.from(e.dataTransfer?.files || []).forEach(addImageLayerFromFile);
  });

  // Wheel Zoom
  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = vp.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom(ccState.zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  // Pointer Move / Resize / Rotate / Pan
  vp.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.cc-zoom-pill')) return;
    const rect = vp.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (ccState.spaceDown || e.button === 1) {
      ccState.interaction = { mode: 'pan', startX: sx, startY: sy, panX: ccState.panX, panY: ccState.panY };
      vp.setPointerCapture(e.pointerId);
      return;
    }

    const sel = getSelectedLayer();
    const handle = hitTestSelectionHandle(sx, sy, sel);
    if (handle && sel) {
      const docPt = screenToDoc(sx, sy);
      ccState.interaction = {
        mode: handle === 'rot' ? 'rotate' : 'resize',
        handle,
        layerId: sel.id,
        startDocX: docPt.x,
        startDocY: docPt.y,
        startRect: { x: sel.x, y: sel.y, width: sel.width, height: sel.height },
        startRot: sel.rotation || 0
      };
      vp.setPointerCapture(e.pointerId);
      return;
    }

    // Hit-test visible layers top-to-bottom
    const docPt = screenToDoc(sx, sy);
    let hit = null;
    for (let i = ccState.layers.length - 1; i >= 0; i--) {
      const l = ccState.layers[i];
      if (!l.visible) continue;
      if (hitTestPointOnLayer(docPt.x, docPt.y, l)) {
        hit = l;
        break;
      }
    }

    if (hit) {
      ccState.selectedId = hit.id;
      renderLayersList();
      renderInspector();
      if (!hit.locked) {
        ccState.interaction = {
          mode: 'move',
          layerId: hit.id,
          startDocX: docPt.x,
          startDocY: docPt.y,
          startX: hit.x,
          startY: hit.y
        };
        vp.setPointerCapture(e.pointerId);
      }
      renderStage();
    } else {
      ccState.selectedId = null;
      renderAll();
    }
  });

  vp.addEventListener('pointermove', (e) => {
    const inter = ccState.interaction;
    if (!inter) return;
    const rect = vp.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (inter.mode === 'pan') {
      ccState.panX = inter.panX + (sx - inter.startX);
      ccState.panY = inter.panY + (sy - inter.startY);
      renderStage();
      return;
    }

    const layer = ccState.layers.find((l) => l.id === inter.layerId);
    if (!layer) return;
    const docPt = screenToDoc(sx, sy);
    const unit = ccState.layerUnit;
    const dpi = ccState.doc.dpi;

    if (inter.mode === 'move') {
      const rawX = inter.startX + (docPt.x - inter.startDocX);
      const rawY = inter.startY + (docPt.y - inter.startDocY);
      if (ccState.snapEnabled) {
        const others = ccState.layers.filter((l) => l.visible && l.id !== layer.id);
        const snapped = computeSmartSnap(
          { x: rawX, y: rawY, width: layer.width, height: layer.height },
          ccState.doc.widthPx,
          ccState.doc.heightPx,
          others,
          Math.max(4, 8 / ccState.zoom),
          ccState.showMargins ? ccState.doc.marginPx : 0
        );
        layer.x = Math.round(snapped.x);
        layer.y = Math.round(snapped.y);
        ccState.activeGuides = snapped.guides;
      } else {
        layer.x = Math.round(rawX);
        layer.y = Math.round(rawY);
        ccState.activeGuides = { x: null, y: null };
      }
      showLiveHud(`X ${formatUnitValue(pxToUnit(layer.x, unit, dpi), unit)} · Y ${formatUnitValue(pxToUnit(layer.y, unit, dpi), unit)} ${unit}`);
      renderStage();
    } else if (inter.mode === 'resize') {
      const dx = docPt.x - inter.startDocX;
      const dy = docPt.y - inter.startDocY;
      // Rotate delta into layer local frame so rotated handles feel natural
      const rad = -((layer.rotation || 0) * Math.PI) / 180;
      const ldx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ldy = dx * Math.sin(rad) + dy * Math.cos(rad);
      const lock = e.shiftKey ? !layer.lockAspect : layer.lockAspect;
      const next = resizeLayerRect(inter.startRect, inter.handle, ldx, ldy, lock, 14);
      layer.x = Math.round(next.x);
      layer.y = Math.round(next.y);
      layer.width = Math.round(next.width);
      layer.height = Math.round(next.height);
      showLiveHud(`${formatUnitValue(pxToUnit(layer.width, unit, dpi), unit)} × ${formatUnitValue(pxToUnit(layer.height, unit, dpi), unit)} ${unit}`);
      renderStage();
    } else if (inter.mode === 'rotate') {
      const cx = layer.x + layer.width / 2;
      const cy = layer.y + layer.height / 2;
      let angle = (Math.atan2(docPt.y - cy, docPt.x - cx) * 180) / Math.PI + 90;
      if (angle > 180) angle -= 360;
      if (e.shiftKey) angle = Math.round(angle / 15) * 15;
      layer.rotation = Math.round(angle);
      showLiveHud(`${layer.rotation}°`);
      renderStage();
    }
  });

  const endInteraction = () => {
    if (!ccState.interaction) return;
    const mode = ccState.interaction.mode;
    ccState.interaction = null;
    ccState.activeGuides = { x: null, y: null };
    hideLiveHud();
    if (mode !== 'pan') {
      pushHistory();
      renderAll();
    } else {
      renderStage();
    }
  };
  vp.addEventListener('pointerup', endInteraction);
  vp.addEventListener('pointercancel', endInteraction);

  // Global Studio Keyboard & Paste Handlers
  window.addEventListener('resize', () => {
    if (!ccState.open) return;
    resizeStageCanvas();
    fitCanvasToViewport();
    renderStage();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
      // Allow ⌘N / Ctrl+N to open New Document anywhere cleanly
      if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        openNewDocumentModal('new');
        return;
      }
    }

    if (!ccState.open) return;
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      ccState.spaceDown = true;
      vp.style.cursor = 'grab';
      e.preventDefault();
      return;
    }

    const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
    if (isInput) return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redoCanvas();
      else undoCanvas();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateSelectedLayer();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (ccState.selectedId) {
        e.preventDefault();
        deleteSelectedLayer();
      }
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      const sel = getSelectedLayer();
      if (sel && !sel.locked) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        if (e.key === 'ArrowUp') sel.y -= step;
        if (e.key === 'ArrowDown') sel.y += step;
        if (e.key === 'ArrowLeft') sel.x -= step;
        if (e.key === 'ArrowRight') sel.x += step;
        renderAll();
      }
    }
  });

  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      ccState.spaceDown = false;
      if (vp) vp.style.cursor = 'default';
    }
  });

  document.addEventListener('paste', (e) => {
    if (!ccState.open) return;
    const items = Array.from(e.clipboardData?.items || []);
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          e.stopImmediatePropagation();
          addImageLayerFromFile(file);
        }
        break;
      }
    }
  }, true);
}

// ======================== FULL-RES EXPORT ========================
async function exportDocument() {
  const { widthPx, heightPx, dpi, name, bgType } = ccState.doc;
  const fmt = ccState.exportFormat;
  const off = document.createElement('canvas');
  off.width = widthPx;
  off.height = heightPx;
  const ctx = off.getContext('2d');

  // If exporting JPG on a transparent document, fill clean white so alpha doesn't turn black
  const exportDoc = (fmt === 'jpg' && bgType === 'transparent')
    ? { ...ccState.doc, bgType: 'white', bgColor: '#FFFFFF' }
    : ccState.doc;

  paintDocumentToContext(ctx, exportDoc, ccState.layers, { includeTransparencyChecker: false });

  const safeName = (name || 'Custom_Page').replace(/[^a-zA-Z0-9_-]+/g, '_');

  if (fmt === 'pdf') {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      notify('PDF export library is loading, please try again');
      return;
    }
    const widthMm = pxToUnit(widthPx, 'mm', dpi);
    const heightMm = pxToUnit(heightPx, 'mm', dpi);
    const orientation = widthMm >= heightMm ? 'landscape' : 'portrait';
    const pdf = new window.jspdf.jsPDF({
      orientation,
      unit: 'mm',
      format: [widthMm, heightMm]
    });
    const dataUrl = off.toDataURL('image/jpeg', 0.96);
    pdf.addImage(dataUrl, 'JPEG', 0, 0, widthMm, heightMm, undefined, 'FAST');
    pdf.save(`${safeName}_${dpi}DPI.pdf`);
    notify(`Exported 1:1 scale PDF (${Math.round(widthMm)} × ${Math.round(heightMm)} mm)`);
    return;
  }

  const mime = fmt === 'jpg' ? 'image/jpeg' : (fmt === 'webp' ? 'image/webp' : 'image/png');
  const q = Math.max(0.1, Math.min(1, ccState.exportQuality / 100));
  const dataUrl = off.toDataURL(mime, fmt === 'png' ? undefined : q);

  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${safeName}_${widthPx}x${heightPx}.${fmt}`;
  document.body.appendChild(link);
  link.click();
  link.remove();

  // Approximate file size in KB for crisp toast confirmation
  const approxKb = Math.round((dataUrl.length * 0.75) / 1024);
  notify(`Exported ${fmt.toUpperCase()} (${widthPx} × ${heightPx} px · ~${approxKb} KB)`);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ======================== GLOBAL EXPORTS ========================
window.openNewDocumentModal = openNewDocumentModal;
window.openCustomCanvasStudio = openStudioWithDocument;
window.activateCustomCanvasWorkspace = activateEmbeddedCanvas;
window.closeCustomCanvasStudio = closeStudio;
window.addImageToCustomCanvas = addImageLayerFromDataUrl;
window.refreshCustomCanvasTheme = () => {
  if (ccState.open) {
    renderStage();
  }
};
window.setCustomCanvasActiveFlag = (active) => {
  ccState.open = !!active;
};

// Pre-mount cleanly once DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountCustomCanvasDOM);
} else {
  mountCustomCanvasDOM();
}
