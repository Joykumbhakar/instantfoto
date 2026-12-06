import {
  encodeQrMatrix,
  sanitizeUnlockedPdfName,
  computePdfPageMm,
  detectPwaPlatform
} from './lib/studio-extras-core.js';

function notify(msg, type = 'success') {
  if (typeof window.showToast === 'function') {
    window.showToast(msg, type);
  }
}

function triggerDownload(blob, filename) {
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ============================================================================
   1. APPLE-STYLE PWA INSTALL DIALOG
   ============================================================================ */

const PWA_STATE = {
  deferredPrompt: null,
  isInstalled: false,
  platform: detectPwaPlatform(
    typeof navigator !== 'undefined' ? navigator.userAgent : '',
    typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator?.standalone === true)
  )
};

function syncPwaHeaderButton() {
  const btn = document.getElementById('btn-header-install-pwa');
  if (!btn) return;
  btn.style.display = PWA_STATE.isInstalled ? 'none' : 'inline-flex';
}

function mountApplePwaModal() {
  if (document.getElementById('apple-pwa-modal')) return;

  const backdrop = document.createElement('div');
  backdrop.id = 'apple-pwa-modal';
  backdrop.className = 'se-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Install GovPhoto Studio App');

  backdrop.innerHTML = `
    <div class="se-apple-dialog">
      <div class="se-apple-body">
        <img src="apple-touch-icon.png" alt="GovPhoto Studio App Icon" class="se-apple-icon" onerror="this.src='icon.svg'">
        <h2 class="se-apple-title">Install GovPhoto Studio</h2>
        <p class="se-apple-desc" id="se-pwa-desc">Add GovPhoto to your home screen for instant launch, full-screen workspace, and offline editing.</p>

        <div class="se-apple-points">
          <div class="se-apple-point"><i class="ph-fill ph-lightning"></i><span>Opens instantly in clean full-screen app mode</span></div>
          <div class="se-apple-point"><i class="ph-fill ph-wifi-slash"></i><span>Works offline for cropping, PDF unlock &amp; conversions</span></div>
          <div class="se-apple-point"><i class="ph-fill ph-device-mobile"></i><span>Zero app store download — under 1 MB footprint</span></div>
        </div>

        <div class="se-apple-ios-steps" id="se-pwa-ios-steps">
          <strong>Add on iPhone / iPad (Safari):</strong><br>
          1. Tap the <strong>Share</strong> icon (<i class="ph-bold ph-export"></i>) at the bottom of Safari.<br>
          2. Scroll down and tap <strong>Add to Home Screen</strong>.
        </div>
      </div>

      <div class="se-apple-actions">
        <button type="button" class="se-apple-action-btn se-apple-action-primary" id="se-pwa-confirm-btn">
          <i class="ph-bold ph-download-simple"></i> <span id="se-pwa-confirm-label">Install App</span>
        </button>
        <button type="button" class="se-apple-action-btn se-apple-action-secondary" id="se-pwa-dismiss-btn">
          Not Now
        </button>
      </div>
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeApplePwaModal();
  });

  document.body.appendChild(backdrop);

  backdrop.querySelector('#se-pwa-dismiss-btn').addEventListener('click', () => {
    try {
      sessionStorage.setItem('govphoto_pwa_dismissed', '1');
    } catch (_) {}
    closeApplePwaModal();
  });

  backdrop.querySelector('#se-pwa-confirm-btn').addEventListener('click', async () => {
    if (PWA_STATE.deferredPrompt) {
      try {
        await PWA_STATE.deferredPrompt.prompt();
        const choice = await PWA_STATE.deferredPrompt.userChoice;
        if (choice && choice.outcome === 'accepted') {
          PWA_STATE.isInstalled = true;
          PWA_STATE.deferredPrompt = null;
          syncPwaHeaderButton();
          notify('GovPhoto Studio installed!');
        }
      } catch (err) {
        console.warn('PWA prompt error:', err);
      }
      closeApplePwaModal();
      return;
    }

    // Fallback instructions when browser native prompt isn't available yet (e.g. iOS Safari or embedded iframe)
    const iosBox = document.getElementById('se-pwa-ios-steps');
    if (iosBox) {
      iosBox.style.display = 'block';
      if (!PWA_STATE.platform.isIOS) {
        iosBox.innerHTML =
          '<strong>Install from Browser Menu:</strong><br>Click the <strong>Install icon</strong> (<i class="ph-bold ph-monitor-arrow-up"></i>) in your browser address bar, or open the browser menu (<strong>⋮</strong>) and choose <strong>Install App / Add to Home Screen</strong>.';
      }
    }
    notify('Follow the quick step shown above to add to your home screen.');
  });
}

export function openApplePwaModal() {
  if (PWA_STATE.isInstalled) {
    notify('GovPhoto Studio is already installed as an app!');
    return;
  }
  mountApplePwaModal();
  const modal = document.getElementById('apple-pwa-modal');
  const iosBox = document.getElementById('se-pwa-ios-steps');
  const lbl = document.getElementById('se-pwa-confirm-label');

  if (PWA_STATE.platform.isIOS) {
    if (iosBox) iosBox.style.display = 'block';
    if (lbl) lbl.textContent = 'Got It — Show Steps';
  } else {
    if (iosBox) iosBox.style.display = 'none';
    if (lbl) lbl.textContent = PWA_STATE.deferredPrompt ? 'Install App Now' : 'Install App';
  }

  modal.classList.add('open');
}

export function closeApplePwaModal() {
  const modal = document.getElementById('apple-pwa-modal');
  if (modal) modal.classList.remove('open');
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  PWA_STATE.deferredPrompt = e;
  syncPwaHeaderButton();

  // Gentle Apple-style prompt only after 12s dwell if user hasn't dismissed in this session
  setTimeout(() => {
    try {
      if (sessionStorage.getItem('govphoto_pwa_dismissed') === '1') return;
    } catch (_) {}
    if (!PWA_STATE.isInstalled && PWA_STATE.deferredPrompt) {
      const anyOpen =
        document.getElementById('anyfile-studio')?.classList.contains('open') ||
        document.querySelector('.se-backdrop.open');
      if (!anyOpen) openApplePwaModal();
    }
  }, 12000);
});

window.addEventListener('appinstalled', () => {
  PWA_STATE.isInstalled = true;
  PWA_STATE.deferredPrompt = null;
  syncPwaHeaderButton();
  closeApplePwaModal();
  notify('GovPhoto Studio installed on your device!');
});

// Offline status indicator
function mountOfflineIndicator() {
  if (document.getElementById('se-offline-banner')) return;
  const el = document.createElement('div');
  el.id = 'se-offline-banner';
  el.innerHTML = '<i class="ph-bold ph-wifi-slash"></i><span>Offline Mode — Local tools remain ready</span>';
  document.body.appendChild(el);

  const sync = () => el.classList.toggle('visible', !navigator.onLine);
  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  sync();
}

/* ============================================================================
   2. SHARE WEBSITE MODAL (QR CODE + LINK / URL + NATIVE SHARE)
   ============================================================================ */

function drawQrOnCanvas(canvas, text) {
  const { size, modules } = encodeQrMatrix(text);
  const quiet = 4;
  const total = size + quiet * 2;
  const scale = Math.max(4, Math.floor(220 / total));
  const px = total * scale;

  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, px, px);

  ctx.fillStyle = '#0f172a';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
      }
    }
  }
}

function getShareUrl() {
  try {
    const u = new URL(window.location.href);
    return `${u.origin}${u.pathname === '/' ? '/' : u.pathname}`;
  } catch (_) {
    return window.location.href || 'https://instantfoto.vercel.app/';
  }
}

function mountShareSiteModal() {
  if (document.getElementById('share-site-modal')) return;

  const backdrop = document.createElement('div');
  backdrop.id = 'share-site-modal';
  backdrop.className = 'se-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Share Website Link and QR Code');

  backdrop.innerHTML = `
    <div class="se-card-dialog">
      <div class="se-card-header">
        <h2><i class="ph-bold ph-share-network" style="color:#4f46e5;"></i> Share Website</h2>
        <button type="button" class="se-close-btn" id="se-share-close" aria-label="Close Share dialog">
          <i class="ph-bold ph-x"></i>
        </button>
      </div>
      <div class="se-card-body">
        <div class="se-qr-frame">
          <canvas id="share-qr-canvas" width="204" height="204" aria-label="Website QR Code"></canvas>
          <div class="se-qr-caption">Scan QR code with any phone camera to open instantly</div>
        </div>

        <div>
          <label for="se-share-url-input" style="display:block;font-size:0.76rem;font-weight:600;margin-bottom:6px;opacity:0.78;">Website Link / URL</label>
          <div class="se-link-row">
            <input type="text" id="se-share-url-input" class="se-input" readonly aria-label="Website link">
            <button type="button" class="se-btn se-gradient-btn" id="se-share-copy-btn">
              <i class="ph-bold ph-copy"></i> <span id="se-share-copy-lbl">Copy Link</span>
            </button>
          </div>
        </div>

        <div class="se-btn-grid">
          <button type="button" class="se-btn" id="se-share-dl-qr">
            <i class="ph-bold ph-qr-code"></i> Save QR PNG
          </button>
          <button type="button" class="se-btn" id="se-share-native">
            <i class="ph-bold ph-paper-plane-tilt"></i> Share via Apps
          </button>
        </div>
      </div>
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeShareSiteModal();
  });

  document.body.appendChild(backdrop);

  backdrop.querySelector('#se-share-close').addEventListener('click', closeShareSiteModal);

  backdrop.querySelector('#se-share-copy-btn').addEventListener('click', async () => {
    const inp = document.getElementById('se-share-url-input');
    const url = inp?.value || getShareUrl();
    const lbl = document.getElementById('se-share-copy-lbl');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else if (inp) {
        inp.select();
        document.execCommand('copy');
      }
      if (lbl) lbl.textContent = 'Copied!';
      notify('Website link copied to clipboard!');
      setTimeout(() => {
        if (lbl) lbl.textContent = 'Copy Link';
      }, 2000);
    } catch (_) {
      if (inp) inp.select();
      notify('Press Ctrl+C to copy the link.');
    }
  });

  backdrop.querySelector('#se-share-dl-qr').addEventListener('click', () => {
    const srcCanvas = document.getElementById('share-qr-canvas');
    if (!srcCanvas) return;
    // Build a clean printable QR share card PNG
    const card = document.createElement('canvas');
    card.width = 480;
    card.height = 560;
    const ctx = card.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, card.width, card.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(srcCanvas, 60, 50, 360, 360);
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GovPhoto Pro Studio', 240, 456);
    ctx.fillStyle = '#475569';
    ctx.font = '500 14px system-ui, -apple-system, sans-serif';
    const urlStr = getShareUrl();
    ctx.fillText(urlStr.length > 48 ? urlStr.slice(0, 45) + '...' : urlStr, 240, 490);
    ctx.fillText('Scan to open on phone or desktop', 240, 520);

    card.toBlob((blob) => {
      if (blob) {
        triggerDownload(blob, 'GovPhoto_Studio_QR.png');
        notify('Saved QR code image!');
      }
    }, 'image/png');
  });

  backdrop.querySelector('#se-share-native').addEventListener('click', async () => {
    const url = getShareUrl();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'GovPhoto Pro Studio',
          text: 'Instant Passport Photo Studio, Any-File to JPG/PNG Converter & PDF Unlocker:',
          url
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    // Clean fallback: copy link so user can paste anywhere
    backdrop.querySelector('#se-share-copy-btn').click();
  });
}

export function openShareSiteModal() {
  mountShareSiteModal();
  const url = getShareUrl();
  const inp = document.getElementById('se-share-url-input');
  const qrCanvas = document.getElementById('share-qr-canvas');
  if (inp) inp.value = url;
  if (qrCanvas) drawQrOnCanvas(qrCanvas, url);
  document.getElementById('share-site-modal').classList.add('open');
}

export function closeShareSiteModal() {
  const modal = document.getElementById('share-site-modal');
  if (modal) modal.classList.remove('open');
}

/* ============================================================================
   3. PDF UNLOCKER (Password Removal -> Password-Less PDF OR Images)
   ============================================================================ */

const PDF_UNLOCK_STATE = {
  fileBytes: null,
  fileName: 'document.pdf',
  pdfDoc: null,
  totalPages: 0,
  currentPage: 1,
  imgFormat: 'jpg',
  wasEncrypted: false
};

function ensurePdfWorker() {
  if (window.pdfjsLib && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }
}

function setPdfUnlockStep(step) {
  ['upload', 'password', 'unlocked'].forEach((s) => {
    const el = document.getElementById(`se-pdf-step-${s}`);
    if (el) el.classList.toggle('active', s === step);
  });
}

async function renderPdfPageCanvas(pdfDoc, pageNum, targetMaxDim = 1800) {
  const page = await pdfDoc.getPage(pageNum);
  const vp1 = page.getViewport({ scale: 1.0 });
  const scale = Math.min(3.0, Math.max(1.5, targetMaxDim / Math.max(vp1.width, vp1.height)));
  const vp = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { canvas, widthPt: vp1.width, heightPt: vp1.height };
}

async function refreshUnlockedPreview() {
  if (!PDF_UNLOCK_STATE.pdfDoc) return;
  const previewCanvas = document.getElementById('se-pdf-preview-canvas');
  const pageLbl = document.getElementById('se-pdf-page-lbl');
  const prevBtn = document.getElementById('se-pdf-prev');
  const nextBtn = document.getElementById('se-pdf-next');

  if (pageLbl) pageLbl.textContent = `Page ${PDF_UNLOCK_STATE.currentPage} / ${PDF_UNLOCK_STATE.totalPages}`;
  if (prevBtn) prevBtn.disabled = PDF_UNLOCK_STATE.currentPage <= 1;
  if (nextBtn) nextBtn.disabled = PDF_UNLOCK_STATE.currentPage >= PDF_UNLOCK_STATE.totalPages;

  const { canvas } = await renderPdfPageCanvas(PDF_UNLOCK_STATE.pdfDoc, PDF_UNLOCK_STATE.currentPage, 900);
  if (previewCanvas) {
    previewCanvas.width = canvas.width;
    previewCanvas.height = canvas.height;
    const pctx = previewCanvas.getContext('2d');
    pctx.clearRect(0, 0, canvas.width, canvas.height);
    pctx.drawImage(canvas, 0, 0);
  }
}

async function attemptOpenPdf(password = '') {
  if (!PDF_UNLOCK_STATE.fileBytes) return;
  ensurePdfWorker();
  if (!window.pdfjsLib) {
    notify('PDF engine is still loading, please retry in a moment.', 'error');
    return;
  }

  const errEl = document.getElementById('se-pdf-error');
  if (errEl) errEl.style.display = 'none';

  try {
    // Always pass a fresh copy of Uint8Array since PDF.js transfers the buffer to its worker
    const dataCopy = new Uint8Array(PDF_UNLOCK_STATE.fileBytes);
    const params = { data: dataCopy };
    if (password) params.password = password;

    const doc = await window.pdfjsLib.getDocument(params).promise;
    PDF_UNLOCK_STATE.pdfDoc = doc;
    PDF_UNLOCK_STATE.totalPages = doc.numPages || 1;
    PDF_UNLOCK_STATE.currentPage = 1;

    const statusEl = document.getElementById('se-pdf-unlocked-status');
    if (statusEl) {
      statusEl.textContent = PDF_UNLOCK_STATE.wasEncrypted
        ? `Unlocked · ${PDF_UNLOCK_STATE.totalPages} page${PDF_UNLOCK_STATE.totalPages > 1 ? 's' : ''} (Password Removed)`
        : `Ready · ${PDF_UNLOCK_STATE.totalPages} page${PDF_UNLOCK_STATE.totalPages > 1 ? 's' : ''} (No Password Detected)`;
    }
    const nameEl = document.getElementById('se-pdf-unlocked-name');
    if (nameEl) nameEl.textContent = PDF_UNLOCK_STATE.fileName;

    const dlAllImgBtn = document.getElementById('se-pdf-dl-all-imgs');
    if (dlAllImgBtn) {
      dlAllImgBtn.style.display = PDF_UNLOCK_STATE.totalPages > 1 ? 'inline-flex' : 'none';
      dlAllImgBtn.textContent = `Save All ${PDF_UNLOCK_STATE.totalPages} Pages`;
    }

    setPdfUnlockStep('unlocked');
    await refreshUnlockedPreview();
    notify(PDF_UNLOCK_STATE.wasEncrypted ? 'PDF unlocked! Download password-less PDF or images.' : 'PDF loaded and ready to export!');
  } catch (err) {
    if (err && (err.name === 'PasswordException' || err.code === 1 || err.code === 2)) {
      PDF_UNLOCK_STATE.wasEncrypted = true;
      const lockedName = document.getElementById('se-pdf-locked-name');
      if (lockedName) lockedName.textContent = PDF_UNLOCK_STATE.fileName;
      setPdfUnlockStep('password');
      const passInput = document.getElementById('se-pdf-password');
      if (password && errEl) {
        errEl.textContent = 'Incorrect password. Please check and try again.';
        errEl.style.display = 'block';
      }
      if (passInput) {
        passInput.focus();
        passInput.select();
      }
    } else {
      console.error('PDF Unlock error:', err);
      notify('Could not open this PDF file. Please verify it is a valid PDF.', 'error');
    }
  }
}

async function handlePdfUnlockFile(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
    notify('Please choose a .PDF file to unlock.', 'error');
    return;
  }

  PDF_UNLOCK_STATE.fileName = file.name;
  PDF_UNLOCK_STATE.wasEncrypted = false;
  PDF_UNLOCK_STATE.pdfDoc = null;
  const passInput = document.getElementById('se-pdf-password');
  if (passInput) passInput.value = '';

  if (typeof window.showLoader === 'function') window.showLoader('Inspecting PDF...');
  try {
    const buf = await file.arrayBuffer();
    PDF_UNLOCK_STATE.fileBytes = new Uint8Array(buf);
    await attemptOpenPdf('');
  } finally {
    if (typeof window.hideLoader === 'function') window.hideLoader();
  }
}

async function downloadPasswordlessPdf() {
  const doc = PDF_UNLOCK_STATE.pdfDoc;
  if (!doc) return;
  const JsPDFCtor = window.jspdf?.jsPDF || window.jsPDF;
  if (!JsPDFCtor) {
    notify('PDF generator not loaded yet.', 'error');
    return;
  }

  if (typeof window.showLoader === 'function') {
    window.showLoader(`Building password-less PDF (${PDF_UNLOCK_STATE.totalPages} pages)...`);
  }
  try {
    let outPdf = null;
    for (let p = 1; p <= PDF_UNLOCK_STATE.totalPages; p++) {
      const { canvas, widthPt, heightPt } = await renderPdfPageCanvas(doc, p, 1800);
      const { wMm, hMm, orientation } = computePdfPageMm(widthPt, heightPt);
      if (p === 1) {
        outPdf = new JsPDFCtor({ orientation, unit: 'mm', format: [wMm, hMm] });
      } else {
        outPdf.addPage([wMm, hMm], orientation);
      }
      const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
      outPdf.addImage(dataUrl, 'JPEG', 0, 0, wMm, hMm, undefined, 'FAST');
    }

    const outName = sanitizeUnlockedPdfName(PDF_UNLOCK_STATE.fileName, '_unlocked', 'pdf');
    outPdf.save(outName);
    notify(`Downloaded password-less PDF: ${outName}`);
  } catch (err) {
    console.error('Password-less PDF export error:', err);
    notify('Failed to generate password-less PDF.', 'error');
  } finally {
    if (typeof window.hideLoader === 'function') window.hideLoader();
  }
}

async function downloadUnlockedPageAsImage(pageNum) {
  const doc = PDF_UNLOCK_STATE.pdfDoc;
  if (!doc) return;
  const fmt = PDF_UNLOCK_STATE.imgFormat || 'jpg';
  const mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
  const { canvas } = await renderPdfPageCanvas(doc, pageNum, 1900);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.93));
  const suffix = PDF_UNLOCK_STATE.totalPages > 1 ? `_page${pageNum}` : '_unlocked';
  const outName = sanitizeUnlockedPdfName(PDF_UNLOCK_STATE.fileName, suffix, fmt);
  triggerDownload(blob, outName);
  return outName;
}

async function downloadAllUnlockedAsImages() {
  if (!PDF_UNLOCK_STATE.pdfDoc) return;
  if (typeof window.showLoader === 'function') {
    window.showLoader(`Exporting ${PDF_UNLOCK_STATE.totalPages} pages as .${PDF_UNLOCK_STATE.imgFormat.toUpperCase()}...`);
  }
  try {
    for (let p = 1; p <= PDF_UNLOCK_STATE.totalPages; p++) {
      await downloadUnlockedPageAsImage(p);
      await new Promise((r) => setTimeout(r, 180));
    }
    notify(`Downloaded all ${PDF_UNLOCK_STATE.totalPages} pages as .${PDF_UNLOCK_STATE.imgFormat.toUpperCase()}!`);
  } finally {
    if (typeof window.hideLoader === 'function') window.hideLoader();
  }
}

function mountPdfUnlockModal() {
  if (document.getElementById('pdf-unlock-modal')) return;

  const backdrop = document.createElement('div');
  backdrop.id = 'pdf-unlock-modal';
  backdrop.className = 'se-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Unlock Password-Protected PDF');

  backdrop.innerHTML = `
    <div class="se-card-dialog se-pdf-dialog">
      <div class="se-card-header">
        <h2><i class="ph-bold ph-lock-open" style="color:#4f46e5;"></i> PDF Unlocker</h2>
        <button type="button" class="se-close-btn" id="se-pdf-close" aria-label="Close PDF Unlocker">
          <i class="ph-bold ph-x"></i>
        </button>
      </div>

      <div class="se-card-body">
        <input type="file" id="se-pdf-input" accept="application/pdf,.pdf" style="display:none" aria-label="Choose locked PDF file">

        <!-- Step 1: Upload PDF -->
        <div class="se-pdf-section active" id="se-pdf-step-upload">
          <div class="se-pdf-drop" id="se-pdf-drop">
            <div class="se-pdf-drop-icon"><i class="ph-bold ph-file-lock"></i></div>
            <div style="font-size:0.96rem;font-weight:700;">Unlock Password-Protected PDF</div>
            <div style="font-size:0.8rem;opacity:0.74;max-width:36ch;">
              Enter your PDF password once and save a clean password-less PDF or convert every page to JPG, JPEG, or PNG — 100% private in your browser.
            </div>
            <button type="button" class="se-btn se-gradient-btn" id="se-pdf-choose-btn" style="margin-top:4px;padding:0 20px;">
              <i class="ph-bold ph-upload-simple"></i> Choose Locked PDF
            </button>
          </div>
        </div>

        <!-- Step 2: Enter Password -->
        <div class="se-pdf-section" id="se-pdf-step-password">
          <div class="se-pdf-meta-bar">
            <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;">
              <i class="ph-bold ph-lock" style="color:#4f46e5;margin-right:6px;"></i><span id="se-pdf-locked-name">document.pdf</span>
            </div>
            <button type="button" class="se-btn" id="se-pdf-change-1" style="height:30px;padding:0 10px;font-size:0.74rem;">Change</button>
          </div>

          <div>
            <label for="se-pdf-password" style="display:block;font-size:0.78rem;font-weight:600;margin-bottom:6px;">Enter PDF Password</label>
            <div class="se-pdf-pass-wrap">
              <input type="password" id="se-pdf-password" class="se-input" placeholder="Type password to unlock..." style="padding-right:44px;" autocomplete="off">
              <button type="button" class="se-pdf-eye-btn" id="se-pdf-toggle-eye" aria-label="Show or hide password">
                <i class="ph-bold ph-eye"></i>
              </button>
            </div>
          </div>

          <div class="se-pdf-error" id="se-pdf-error"></div>

          <button type="button" class="se-btn se-gradient-btn" id="se-pdf-unlock-submit" style="width:100%;">
            <i class="ph-bold ph-lock-open"></i> Unlock PDF Now
          </button>
        </div>

        <!-- Step 3: Unlocked Preview & Export as Password-Less PDF or Images -->
        <div class="se-pdf-section" id="se-pdf-step-unlocked">
          <div class="se-pdf-meta-bar">
            <div style="min-width:0;">
              <div id="se-pdf-unlocked-name" style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">document.pdf</div>
              <div id="se-pdf-unlocked-status" style="font-size:0.74rem;color:#10b981;font-weight:600;">Unlocked · Ready</div>
            </div>
            <button type="button" class="se-btn" id="se-pdf-change-2" style="height:30px;padding:0 10px;font-size:0.74rem;">New PDF</button>
          </div>

          <div class="se-pdf-preview-box">
            <canvas id="se-pdf-preview-canvas"></canvas>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <button type="button" class="se-btn" id="se-pdf-prev" style="height:34px;padding:0 12px;font-size:0.78rem;">
              <i class="ph-bold ph-caret-left"></i> Prev
            </button>
            <span id="se-pdf-page-lbl" style="font-size:0.78rem;font-weight:600;font-variant-numeric:tabular-nums;">Page 1 / 1</span>
            <button type="button" class="se-btn" id="se-pdf-next" style="height:34px;padding:0 12px;font-size:0.78rem;">
              Next <i class="ph-bold ph-caret-right"></i>
            </button>
          </div>

          <button type="button" class="se-btn se-gradient-btn" id="se-pdf-dl-pdf" style="width:100%;">
            <i class="ph-bold ph-file-pdf"></i> Download Password-Less PDF
          </button>

          <div style="border-top:1px solid rgba(15,23,42,0.08);padding-top:12px;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-size:0.78rem;font-weight:700;">Or Save as Image</span>
              <div class="se-seg" style="width:186px;">
                <button type="button" class="se-seg-btn active" data-pdfimg="jpg">.JPG</button>
                <button type="button" class="se-seg-btn" data-pdfimg="jpeg">.JPEG</button>
                <button type="button" class="se-seg-btn" data-pdfimg="png">.PNG</button>
              </div>
            </div>
            <div class="se-btn-grid">
              <button type="button" class="se-btn" id="se-pdf-dl-page-img">
                <i class="ph-bold ph-image"></i> Save Current Page
              </button>
              <button type="button" class="se-btn" id="se-pdf-dl-all-imgs" style="display:none;">
                <i class="ph-bold ph-images"></i> Save All Pages
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closePdfUnlockModal();
  });
  document.body.appendChild(backdrop);

  const fileInput = backdrop.querySelector('#se-pdf-input');
  const drop = backdrop.querySelector('#se-pdf-drop');
  const passInput = backdrop.querySelector('#se-pdf-password');

  backdrop.querySelector('#se-pdf-close').addEventListener('click', closePdfUnlockModal);
  backdrop.querySelector('#se-pdf-choose-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  drop.addEventListener('click', () => fileInput.click());

  ['dragenter', 'dragover'].forEach((ev) => {
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.remove('dragover');
    });
  });
  drop.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f) handlePdfUnlockFile(f);
  });

  fileInput.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) handlePdfUnlockFile(f);
    e.target.value = '';
  });

  const resetToUpload = () => {
    PDF_UNLOCK_STATE.fileBytes = null;
    PDF_UNLOCK_STATE.pdfDoc = null;
    setPdfUnlockStep('upload');
  };
  backdrop.querySelector('#se-pdf-change-1').addEventListener('click', resetToUpload);
  backdrop.querySelector('#se-pdf-change-2').addEventListener('click', resetToUpload);

  backdrop.querySelector('#se-pdf-toggle-eye').addEventListener('click', (e) => {
    const isPwd = passInput.type === 'password';
    passInput.type = isPwd ? 'text' : 'password';
    e.currentTarget.innerHTML = isPwd ? '<i class="ph-bold ph-eye-slash"></i>' : '<i class="ph-bold ph-eye"></i>';
  });

  const submitUnlock = async () => {
    const pwd = passInput.value;
    if (!pwd) {
      const errEl = document.getElementById('se-pdf-error');
      if (errEl) {
        errEl.textContent = 'Please enter the PDF password first.';
        errEl.style.display = 'block';
      }
      passInput.focus();
      return;
    }
    if (typeof window.showLoader === 'function') window.showLoader('Unlocking PDF...');
    try {
      await attemptOpenPdf(pwd);
    } finally {
      if (typeof window.hideLoader === 'function') window.hideLoader();
    }
  };

  backdrop.querySelector('#se-pdf-unlock-submit').addEventListener('click', submitUnlock);
  passInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitUnlock();
    }
  });

  backdrop.querySelector('#se-pdf-prev').addEventListener('click', () => {
    if (PDF_UNLOCK_STATE.currentPage > 1) {
      PDF_UNLOCK_STATE.currentPage--;
      refreshUnlockedPreview();
    }
  });
  backdrop.querySelector('#se-pdf-next').addEventListener('click', () => {
    if (PDF_UNLOCK_STATE.currentPage < PDF_UNLOCK_STATE.totalPages) {
      PDF_UNLOCK_STATE.currentPage++;
      refreshUnlockedPreview();
    }
  });

  backdrop.querySelector('#se-pdf-dl-pdf').addEventListener('click', downloadPasswordlessPdf);

  backdrop.querySelectorAll('[data-pdfimg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      PDF_UNLOCK_STATE.imgFormat = btn.dataset.pdfimg;
      backdrop.querySelectorAll('[data-pdfimg]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  backdrop.querySelector('#se-pdf-dl-page-img').addEventListener('click', async () => {
    const outName = await downloadUnlockedPageAsImage(PDF_UNLOCK_STATE.currentPage);
    if (outName) notify(`Saved ${outName}`);
  });

  backdrop.querySelector('#se-pdf-dl-all-imgs').addEventListener('click', downloadAllUnlockedAsImages);
}

export function openPdfUnlockModal() {
  mountPdfUnlockModal();
  document.getElementById('pdf-unlock-modal').classList.add('open');
}

export function closePdfUnlockModal() {
  const modal = document.getElementById('pdf-unlock-modal');
  if (modal) modal.classList.remove('open');
}

/* ============================================================================
   GLOBAL INITIALIZATION
   ============================================================================ */

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeApplePwaModal();
    closeShareSiteModal();
    closePdfUnlockModal();
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    syncPwaHeaderButton();
    mountOfflineIndicator();
  });
} else {
  syncPwaHeaderButton();
  mountOfflineIndicator();
}

window.openApplePwaModal = openApplePwaModal;
window.closeApplePwaModal = closeApplePwaModal;
window.openShareSiteModal = openShareSiteModal;
window.closeShareSiteModal = closeShareSiteModal;
window.openPdfUnlockModal = openPdfUnlockModal;
window.closePdfUnlockModal = closePdfUnlockModal;
