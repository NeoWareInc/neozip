#!/usr/bin/env node

/**
 * Copy neozipkit bundles to neozip-cli dist for packaging
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
// Try to find neozipkit - first check local directory, then node_modules
let NEOZIPKIT_DIR = path.join(ROOT_DIR, 'neozipkit');
if (!fs.existsSync(NEOZIPKIT_DIR)) {
  // Try node_modules
  const nodeModulesPath = path.join(ROOT_DIR, 'node_modules', 'neozipkit');
  if (fs.existsSync(nodeModulesPath)) {
    // If it's a symlink, resolve it
    try {
      const realPath = fs.realpathSync(nodeModulesPath);
      NEOZIPKIT_DIR = realPath;
    } catch {
      NEOZIPKIT_DIR = nodeModulesPath;
    }
  }
}
const NEOZIPKIT_BUNDLES = path.join(NEOZIPKIT_DIR, 'dist', 'bundles');
const CLI_DIST = path.join(ROOT_DIR, 'dist');
const CLI_BUNDLES = path.join(CLI_DIST, 'neozipkit-bundles');

console.log('📦 Copying neozipkit bundles to neozip-cli dist...\n');

// Ensure neozipkit is built and bundled
if (!fs.existsSync(NEOZIPKIT_BUNDLES)) {
  console.error('❌ neozipkit bundles not found.');
  console.error('   Please run: cd neozipkit && pnpm run build && cd .. && pnpm run bundle:neozipkit');
  process.exit(1);
}

// Ensure destination directory exists
if (!fs.existsSync(CLI_DIST)) {
  fs.mkdirSync(CLI_DIST, { recursive: true });
}
if (!fs.existsSync(CLI_BUNDLES)) {
  fs.mkdirSync(CLI_BUNDLES, { recursive: true });
}

// Copy bundle files
const bundleFiles = ['core.js', 'node.js', 'browser.js', 'blockchain.js'];
const sourceMaps = ['core.js.map', 'node.js.map', 'browser.js.map', 'blockchain.js.map'];

let copied = 0;

bundleFiles.forEach(file => {
  const src = path.join(NEOZIPKIT_BUNDLES, file);
  const dest = path.join(CLI_BUNDLES, file);
  
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    const stats = fs.statSync(dest);
    const sizeKB = (stats.size / 1024).toFixed(2);
    console.log(`  ✅ Copied ${file} (${sizeKB} KB)`);
    copied++;
  } else {
    console.warn(`  ⚠️  ${file} not found`);
  }
});

sourceMaps.forEach(file => {
  const src = path.join(NEOZIPKIT_BUNDLES, file);
  const dest = path.join(CLI_BUNDLES, file);
  
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
  }
});

console.log(`\n✅ Copied ${copied} bundle(s) to dist/neozipkit-bundles/`);

