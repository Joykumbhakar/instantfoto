import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeQrMatrix,
  sanitizeUnlockedPdfName,
  computePdfPageMm,
  detectPwaPlatform
} from './studio-extras-core.js';

test('encodeQrMatrix produces valid QR matrix with 3 finder patterns for website URLs', () => {
  const qr = encodeQrMatrix('https://instantfoto.vercel.app/');
  assert.ok(qr.version >= 2 && qr.version <= 10);
  assert.equal(qr.size, qr.version * 4 + 17);
  assert.equal(qr.modules.length, qr.size);

  // Verify top-left, top-right, and bottom-left 3x3 solid finder centers are dark (1)
  assert.equal(qr.modules[3][3], 1);
  assert.equal(qr.modules[3][qr.size - 4], 1);
  assert.equal(qr.modules[qr.size - 4][3], 1);

  // Verify separator rings around top-left finder are light (0)
  assert.equal(qr.modules[7][0], 0);
  assert.equal(qr.modules[0][7], 0);

  // Verify dark module at (size - 8, 8)
  assert.equal(qr.modules[qr.size - 8][8], 1);
});

test('encodeQrMatrix handles longer preview URLs cleanly', () => {
  const longUrl = 'https://ais-dev-eg4vepenwrxzdqkan2f4ts-526446553580.asia-southeast1.run.app/?ref=share';
  const qr = encodeQrMatrix(longUrl);
  assert.ok(qr.version >= 4);
  assert.equal(qr.modules.length, qr.size);
});

test('sanitizeUnlockedPdfName strips .pdf and builds clean password-less filenames', () => {
  assert.equal(sanitizeUnlockedPdfName('Bank Statement (Jan).pdf'), 'Bank_Statement_Jan_unlocked.pdf');
  assert.equal(sanitizeUnlockedPdfName('Aadhaar_Card.PDF', '_page1', 'jpg'), 'Aadhaar_Card_page1.jpg');
  assert.equal(sanitizeUnlockedPdfName('', '_unlocked', 'png'), 'document_unlocked.png');
});

test('computePdfPageMm converts PDF points to millimeters and orientation', () => {
  const a4Portrait = computePdfPageMm(595.28, 841.89);
  assert.ok(Math.abs(a4Portrait.wMm - 210) < 0.3);
  assert.ok(Math.abs(a4Portrait.hMm - 297) < 0.3);
  assert.equal(a4Portrait.orientation, 'p');

  const landscape = computePdfPageMm(841.89, 595.28);
  assert.equal(landscape.orientation, 'l');
});

test('detectPwaPlatform identifies iOS, Android, Desktop, and standalone mode', () => {
  const ios = detectPwaPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', false);
  assert.equal(ios.isIOS, true);
  assert.equal(ios.isSafari, true);
  assert.equal(ios.isStandalone, false);

  const installed = detectPwaPlatform('Mozilla/5.0 Chrome/126.0', true);
  assert.equal(installed.isStandalone, true);
});
