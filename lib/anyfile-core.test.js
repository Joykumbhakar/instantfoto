import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createItemState,
  updateFreeCropEdge,
  computeExpandedDimensions,
  computeCropPixelRect,
  clampRotation,
  stepRotation,
  resolveExportDescriptor,
  clampSlideIndex
} from './anyfile-core.js';

test('createItemState creates isolated independent state per document', () => {
  const doc1 = createItemState({ name: 'passport_scan.pdf', isImage: false });
  const doc2 = createItemState({ name: 'selfie.webp', isImage: true });

  doc1.rotation = 90;
  doc1.crop.left = 0.2;
  doc1.texts.push({ id: 't1', text: 'Signed' });

  assert.equal(doc1.sourceExt, 'PDF');
  assert.equal(doc1.isImage, false);
  assert.equal(doc2.sourceExt, 'WEBP');
  assert.equal(doc2.isImage, true);
  assert.equal(doc2.rotation, 0);
  assert.equal(doc2.crop.left, 0);
  assert.equal(doc2.texts.length, 0);
});

test('updateFreeCropEdge moves all 4 sides independently with no fixed aspect ratio', () => {
  let crop = { left: 0.1, top: 0.1, right: 0.9, bottom: 0.9 };

  // Move left side only -> right, top, bottom stay untouched
  crop = updateFreeCropEdge(crop, 'left', 0.15, 0.3);
  assert.ok(Math.abs(crop.left - 0.25) < 1e-6);
  assert.equal(crop.right, 0.9);
  assert.equal(crop.top, 0.1);
  assert.equal(crop.bottom, 0.9);

  // Move bottom side only -> left, right, top stay untouched
  crop = updateFreeCropEdge(crop, 'bottom', 0.4, -0.2);
  assert.ok(Math.abs(crop.bottom - 0.7) < 1e-6);
  assert.ok(Math.abs(crop.left - 0.25) < 1e-6);
  assert.equal(crop.top, 0.1);
  assert.equal(crop.right, 0.9);

  // Move top-right corner independently
  crop = updateFreeCropEdge(crop, 'ne', -0.1, 0.05);
  assert.ok(Math.abs(crop.right - 0.8) < 1e-6);
  assert.ok(Math.abs(crop.top - 0.15) < 1e-6);

  // Respect minimum size when dragging past opposite side
  const clamped = updateFreeCropEdge(crop, 'left', 0.95, 0, 0.1);
  assert.ok(clamped.right - clamped.left >= 0.0999);
});

test('updateFreeCropEdge move handle preserves box width and height inside bounds', () => {
  const crop = { left: 0.2, top: 0.2, right: 0.6, bottom: 0.5 };
  const moved = updateFreeCropEdge(crop, 'move', 0.5, 0.6);
  assert.ok(Math.abs(moved.right - 1.0) < 1e-6);
  assert.ok(Math.abs(moved.left - 0.6) < 1e-6);
  assert.ok(Math.abs(moved.bottom - 1.0) < 1e-6);
  assert.ok(Math.abs(moved.top - 0.7) < 1e-6);
});

test('computeExpandedDimensions handles 90-degree rotation and white background expansion', () => {
  // 400x200 rotated 90 deg -> 200x400
  const rot90 = computeExpandedDimensions(400, 200, 90, { top: 0, right: 0, bottom: 0, left: 0 });
  assert.equal(rot90.rotatedW, 200);
  assert.equal(rot90.rotatedH, 400);
  assert.equal(rot90.totalW, 200);
  assert.equal(rot90.totalH, 400);

  // Add 20% white padding on all sides of 1000x800
  const expanded = computeExpandedDimensions(1000, 800, 0, { top: 20, right: 10, bottom: 20, left: 10 });
  assert.equal(expanded.padLeft, 100);
  assert.equal(expanded.padRight, 100);
  assert.equal(expanded.padTop, 160);
  assert.equal(expanded.padBottom, 160);
  assert.equal(expanded.totalW, 1200);
  assert.equal(expanded.totalH, 1120);
  assert.equal(expanded.centerX, 600);
  assert.equal(expanded.centerY, 560);
});

test('computeCropPixelRect calculates exact pixel sub-rectangle', () => {
  const rect = computeCropPixelRect(1000, 500, { left: 0.1, top: 0.2, right: 0.9, bottom: 0.8 });
  assert.deepEqual(rect, { sx: 100, sy: 100, sw: 800, sh: 300 });
});

test('rotation helpers wrap cleanly into [-180, 180]', () => {
  assert.equal(stepRotation(90, 90), 180);
  assert.equal(stepRotation(180, 90), -90);
  assert.equal(clampRotation(-270), 90);
});

test('resolveExportDescriptor returns exact jpg, jpeg, and png MIME types and filenames', () => {
  const item = createItemState({ name: 'My Resume (2026).docx', outputFormat: 'jpeg' });
  assert.deepEqual(resolveExportDescriptor(item), {
    format: 'jpeg',
    mime: 'image/jpeg',
    extension: 'jpeg',
    filename: 'My_Resume_2026.jpeg'
  });

  assert.deepEqual(resolveExportDescriptor(item, 'png'), {
    format: 'png',
    mime: 'image/png',
    extension: 'png',
    filename: 'My_Resume_2026.png'
  });

  assert.deepEqual(resolveExportDescriptor(item, 'jpg'), {
    format: 'jpg',
    mime: 'image/jpeg',
    extension: 'jpg',
    filename: 'My_Resume_2026.jpg'
  });
});

test('clampSlideIndex keeps Instagram carousel navigation within bounds', () => {
  assert.equal(clampSlideIndex(-2, 4), 0);
  assert.equal(clampSlideIndex(2, 4), 2);
  assert.equal(clampSlideIndex(10, 4), 3);
  assert.equal(clampSlideIndex(1, 0), 0);
});
