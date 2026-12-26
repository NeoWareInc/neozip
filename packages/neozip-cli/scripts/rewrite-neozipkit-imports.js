#!/usr/bin/env node

/**
 * Rewrite neozipkit imports in compiled JS files to use wrapper modules
 * This allows the package to use bundles instead of individual files
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
// TypeScript outputs directly to dist/, not dist/src
const SRC_DIST = fs.existsSync(path.join(DIST_DIR, 'src')) ? path.join(DIST_DIR, 'src') : DIST_DIR;

console.log('🔄 Rewriting neozipkit imports to use bundles...\n');

if (!fs.existsSync(SRC_DIST)) {
  console.error('❌ dist/src directory not found. Please run build first.');
  process.exit(1);
}

// Find all JS files in dist/src
function findJSFiles(dir) {
  const files = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...findJSFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }
  
  return files;
}

const jsFiles = findJSFiles(SRC_DIST);
let updated = 0;

// Import path mappings
const importMappings = [
  // Main imports
  {
    from: /require\(['"]\.\.\/neozipkit\/src['"]\)/g,
    to: "require('../neozipkit-wrappers')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/neozipkit\/src['"]\)/g,
    to: "require('../../neozipkit-wrappers')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/\.\.\/neozipkit\/src['"]\)/g,
    to: "require('../../../neozipkit-wrappers')"
  },
  // Server imports
  {
    from: /require\(['"]\.\.\/neozipkit\/src\/server['"]\)/g,
    to: "require('../neozipkit-wrappers/server')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/neozipkit\/src\/server['"]\)/g,
    to: "require('../../neozipkit-wrappers/server')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/\.\.\/neozipkit\/src\/server['"]\)/g,
    to: "require('../../../neozipkit-wrappers/server')"
  },
  // Blockchain imports
  {
    from: /require\(['"]\.\.\/neozipkit\/src\/blockchain['"]\)/g,
    to: "require('../neozipkit-wrappers/blockchain')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/neozipkit\/src\/blockchain['"]\)/g,
    to: "require('../../neozipkit-wrappers/blockchain')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/\.\.\/neozipkit\/src\/blockchain['"]\)/g,
    to: "require('../../../neozipkit-wrappers/blockchain')"
  },
  // Core imports
  {
    from: /require\(['"]\.\.\/neozipkit\/src\/core\/([^'"]+)['"]\)/g,
    to: "require('../neozipkit-wrappers/core/$1')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/neozipkit\/src\/core\/([^'"]+)['"]\)/g,
    to: "require('../../neozipkit-wrappers/core/$1')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/\.\.\/neozipkit\/src\/core\/([^'"]+)['"]\)/g,
    to: "require('../../../neozipkit-wrappers/core/$1')"
  },
  // Blockchain core imports
  {
    from: /require\(['"]\.\.\/neozipkit\/src\/blockchain\/core\/([^'"]+)['"]\)/g,
    to: "require('../neozipkit-wrappers/blockchain/core/$1')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/neozipkit\/src\/blockchain\/core\/([^'"]+)['"]\)/g,
    to: "require('../../neozipkit-wrappers/blockchain/core/$1')"
  },
  {
    from: /require\(['"]\.\.\/\.\.\/\.\.\/neozipkit\/src\/blockchain\/core\/([^'"]+)['"]\)/g,
    to: "require('../../../neozipkit-wrappers/blockchain/core/$1')"
  }
];

jsFiles.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let modified = false;
  
  importMappings.forEach(({ from, to }) => {
    const newContent = content.replace(from, to);
    if (newContent !== content) {
      content = newContent;
      modified = true;
    }
  });
  
  if (modified) {
    fs.writeFileSync(file, content, 'utf8');
    updated++;
    const relativePath = path.relative(SRC_DIST, file);
    console.log(`  ✅ Updated: ${relativePath}`);
  }
});

console.log(`\n✅ Updated ${updated} file(s)`);

