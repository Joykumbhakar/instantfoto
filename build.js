import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

// 1. Validate server.js syntax
execSync('node -c server.js', { stdio: 'inherit' });

// 2. Sync photo_tool.html with index.html if index.html exists
if (fs.existsSync('index.html')) {
  fs.copyFileSync('index.html', 'photo_tool.html');
}

// 3. Create public/ output directory for Vercel static-build & copy all static web assets
const outDir = path.resolve('public');
fs.mkdirSync(outDir, { recursive: true });

const staticExtensions = new Set([
  '.html',
  '.css',
  '.svg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.xml',
  '.txt',
  '.webmanifest'
]);

const explicitFiles = new Set([
  'index.html',
  'photo_tool.html',
  'googlefa6bb4c4aaf3c8e5.html',
  'manifest.json',
  'metadata.json',
  'firebase-applet-config.json',
  'sitemap.xml',
  'sw.js',
  'icon.svg',
  'anyfile-studio.html',
  'anyfile-studio.js',
  'anyfile-studio.css',
  'studio-extras.js',
  'studio-extras.css',
  'custom-canvas.js',
  'custom-canvas.css'
]);

const entries = fs.readdirSync('.', { withFileTypes: true });
let copiedCount = 0;

for (const entry of entries) {
  if (!entry.isFile()) continue;
  const ext = path.extname(entry.name).toLowerCase();
  if (explicitFiles.has(entry.name) || staticExtensions.has(ext)) {
    fs.copyFileSync(entry.name, path.join(outDir, entry.name));
    copiedCount++;
  }
}

// Copy shared browser ES module(s) under lib/ (excluding test files)
const libSrc = path.resolve('lib');
if (fs.existsSync(libSrc)) {
  const libDest = path.join(outDir, 'lib');
  fs.mkdirSync(libDest, { recursive: true });
  for (const entry of fs.readdirSync(libSrc, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) {
      fs.copyFileSync(path.join(libSrc, entry.name), path.join(libDest, entry.name));
      copiedCount++;
    }
  }
}

console.log(`Build complete: ${copiedCount} static assets copied to ./public`);
