#!/usr/bin/env node

/**
 * Pre-publish verification script
 * Checks that everything is correct before publishing to npm
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PACKAGE_JSON = path.join(ROOT_DIR, 'package.json');
const DIST_INDEX = path.join(ROOT_DIR, 'dist', 'src', 'index.js');
const BIN_FILES = ['bin/neozip', 'bin/neounzip', 'bin/neolist'];

let errors = [];
let warnings = [];

console.log('🔍 Verifying package before publish...\n');

// 1. Check package.json exists
if (!fs.existsSync(PACKAGE_JSON)) {
  errors.push('❌ package.json not found');
} else {
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON, 'utf8'));
  
  // Check version
  console.log(`📦 Version: ${pkg.version}`);
  
  // Check neozipkit dependency
  if (pkg.dependencies && pkg.dependencies.neozipkit) {
    const neozipkitVersion = pkg.dependencies.neozipkit;
    console.log(`📦 neozipkit dependency: ${neozipkitVersion}`);
    
    if (neozipkitVersion === '^1.6.3' || neozipkitVersion.startsWith('^1.6.')) {
      console.log('✅ neozipkit dependency is correct (^1.6.3)');
    } else {
      warnings.push(`⚠️  neozipkit dependency is ${neozipkitVersion} (expected ^1.6.3)`);
    }
  } else {
    errors.push('❌ neozipkit dependency not found in package.json');
  }
  
  // Check neozip-blockchain dependency
  if (pkg.dependencies && pkg.dependencies['neozip-blockchain']) {
    const blockchainVersion = pkg.dependencies['neozip-blockchain'];
    console.log(`📦 neozip-blockchain dependency: ${blockchainVersion}`);
    
    if (blockchainVersion === '^1.6.3' || blockchainVersion.startsWith('^1.6.')) {
      console.log('✅ neozip-blockchain dependency is correct (^1.6.3)');
    } else {
      warnings.push(`⚠️  neozip-blockchain dependency is ${blockchainVersion} (expected ^1.6.3)`);
    }
  } else {
    errors.push('❌ neozip-blockchain dependency not found in package.json');
  }

  if (pkg.dependencies && pkg.dependencies['neozip-wiki']) {
    const wikiVersion = pkg.dependencies['neozip-wiki'];
    console.log(`📦 neozip-wiki dependency: ${wikiVersion}`);
    if (wikiVersion.startsWith('file:') || wikiVersion.startsWith('^0.1.')) {
      console.log('✅ neozip-wiki dependency is set');
    } else {
      warnings.push(`⚠️  neozip-wiki dependency is ${wikiVersion} (expected a file: link or ^0.1.x)`);
    }
  } else {
    errors.push('❌ neozip-wiki dependency not found in package.json');
  }
  
  // Check main entry point
  if (pkg.main === 'dist/src/index.js') {
    console.log('✅ main entry point is correct (dist/src/index.js)');
  } else {
    errors.push(`❌ main entry point is "${pkg.main}" (should be "dist/src/index.js")`);
  }
  
  // Check bin entries
  if (pkg.bin && pkg.bin.neozip && pkg.bin.neozip === 'bin/neozip') {
    console.log('✅ bin entries are correct');
  } else {
    errors.push('❌ bin entries are incorrect');
  }
}

// 2. Check dist/src/index.js exists
if (fs.existsSync(DIST_INDEX)) {
  console.log('✅ dist/src/index.js exists');
} else {
  errors.push('❌ dist/src/index.js not found (run pnpm run build)');
}

// 3. Check bin files point to correct path
BIN_FILES.forEach(binFile => {
  const binPath = path.join(ROOT_DIR, binFile);
  if (fs.existsSync(binPath)) {
    const content = fs.readFileSync(binPath, 'utf8');
    if (content.includes("require('../dist/src/index.js')")) {
      console.log(`✅ ${binFile} points to correct path`);
    } else {
      errors.push(`❌ ${binFile} does not point to '../dist/src/index.js'`);
    }
  } else {
    errors.push(`❌ ${binFile} not found`);
  }
});

// 4. Check dist structure
const distSrc = path.join(ROOT_DIR, 'dist', 'src');
if (fs.existsSync(distSrc)) {
  const files = fs.readdirSync(distSrc);
  if (files.length > 0) {
    console.log(`✅ dist/src/ contains ${files.length} file(s)`);
  } else {
    warnings.push('⚠️  dist/src/ is empty (run pnpm run build)');
  }
} else {
  errors.push('❌ dist/src/ directory not found (run pnpm run build)');
}

// 5. Using npm dependencies (no bundling) - dist structure is sufficient

// Summary
console.log('\n' + '='.repeat(50));
if (errors.length === 0 && warnings.length === 0) {
  console.log('✅ All checks passed! Package is ready to publish.\n');
  process.exit(0);
} else {
  if (errors.length > 0) {
    console.log('\n❌ ERRORS (must fix before publishing):');
    errors.forEach(err => console.log(`   ${err}`));
  }
  if (warnings.length > 0) {
    console.log('\n⚠️  WARNINGS:');
    warnings.forEach(warn => console.log(`   ${warn}`));
  }
  console.log('\n');
  process.exit(errors.length > 0 ? 1 : 0);
}

