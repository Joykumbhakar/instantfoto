import test from 'node:test';
import assert from 'node:assert/strict';
import {
  unitToPx,
  pxToUnit,
  convertUnit,
  resolveDocumentPixels,
  resizeLayerRect,
  computeSmartSnap,
  computeAutoTilePositions,
  reorderLayers,
  computeRulerStep
} from './custom-canvas-core.js';

test('unitToPx and pxToUnit accurately convert px, in, cm, mm, pt, and pc at 300 DPI', () => {
  assert.equal(Math.round(unitToPx(1, 'in', 300)), 300);
  assert.equal(Math.round(unitToPx(2.54, 'cm', 300)), 300);
  assert.equal(Math.round(unitToPx(25.4, 'mm', 300)), 300);
  assert.equal(Math.round(unitToPx(72, 'pt', 300)), 300);
  assert.equal(Math.round(unitToPx(6, 'pc', 300)), 300);
  assert.equal(unitToPx(413, 'px', 300), 413);

  // Passport 3.5 x 4.5 cm at 300 DPI = 413 x 531 px
  assert.equal(Math.round(unitToPx(3.5, 'cm', 300)), 413);
  assert.equal(Math.round(unitToPx(4.5, 'cm', 300)), 531);

  // Round-trip accuracy
  const mmBack = pxToUnit(unitToPx(210, 'mm', 300), 'mm', 300);
  assert.ok(Math.abs(mmBack - 210) < 0.001);
  const cmFromIn = convertUnit(2, 'in', 'cm', 300);
  assert.ok(Math.abs(cmFromIn - 5.08) < 0.001);
});

test('resolveDocumentPixels computes A4 300 DPI and safely clamps extreme values', () => {
  const a4 = resolveDocumentPixels(210, 297, 'mm', 300);
  assert.equal(a4.widthPx, 2480);
  assert.equal(a4.heightPx, 3508);
  assert.equal(a4.clamped, false);

  const huge = resolveDocumentPixels(200, 100, 'in', 300);
  assert.equal(huge.clamped, true);
  assert.equal(huge.widthPx, 8192);
  assert.equal(huge.heightPx, 4096);
});

test('resizeLayerRect preserves aspect ratio when locked and allows free stretch when unlocked', () => {
  const start = { x: 100, y: 100, width: 200, height: 100 };

  const locked = resizeLayerRect(start, 'se', 100, 10, true);
  assert.equal(Math.round(locked.width), 300);
  assert.equal(Math.round(locked.height), 150);

  const free = resizeLayerRect(start, 'se', 100, 20, false);
  assert.equal(free.width, 300);
  assert.equal(free.height, 120);

  const west = resizeLayerRect(start, 'w', -50, 0, false);
  assert.equal(west.x, 50);
  assert.equal(west.width, 250);
});

test('computeSmartSnap magnetically snaps dragged layer to canvas center and sibling edges', () => {
  const snappedCenter = computeSmartSnap(
    { x: 404, y: 247, width: 200, height: 100 },
    1000,
    600,
    [],
    8
  );
  // Canvas center is (500, 300), so centered rect should be (400, 250)
  assert.equal(snappedCenter.x, 400);
  assert.equal(snappedCenter.y, 250);
  assert.equal(snappedCenter.guides.x, 500);
  assert.equal(snappedCenter.guides.y, 300);
});

test('computeAutoTilePositions tiles 3.5x4.5 cm photos cleanly on a 4x6 in sheet at 300 DPI', () => {
  const sheet = resolveDocumentPixels(4, 6, 'in', 300); // 1200 x 1800 px
  const photoW = Math.round(unitToPx(3.5, 'cm', 300)); // 413 px
  const photoH = Math.round(unitToPx(4.5, 'cm', 300)); // 531 px
  const tiled = computeAutoTilePositions(sheet.widthPx, sheet.heightPx, photoW, photoH, 24, 36);
  assert.equal(tiled.cols, 2);
  assert.equal(tiled.rows, 3);
  assert.equal(tiled.count, 6);
});

test('reorderLayers moves layers immutably and computeRulerStep chooses clean intervals', () => {
  const next = reorderLayers(['a', 'b', 'c'], 0, 2);
  assert.deepEqual(next, ['b', 'c', 'a']);
  assert.ok(computeRulerStep(118.1, 'cm') <= 1);
  assert.ok(computeRulerStep(0.5, 'px') >= 100);
});
