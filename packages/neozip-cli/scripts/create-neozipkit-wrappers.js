#!/usr/bin/env node

/**
 * Create wrapper modules that re-export from bundled neozipkit
 * This allows the compiled code to use bundles instead of individual files
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const WRAPPERS_DIR = path.join(DIST_DIR, 'neozipkit-wrappers');
const BUNDLES_DIR = path.join(DIST_DIR, 'neozipkit-bundles');

console.log('📦 Creating neozipkit wrapper modules...\n');

// Ensure directories exist
if (!fs.existsSync(WRAPPERS_DIR)) {
  fs.mkdirSync(WRAPPERS_DIR, { recursive: true });
}

// Helper function to get correct relative path to bundles
function getBundlePath(fromDir) {
  const relativePath = path.relative(fromDir, BUNDLES_DIR);
  return relativePath.replace(/\\/g, '/'); // Normalize path separators
}

// Create main wrapper that re-exports from both core and blockchain bundles
const mainWrapperPath = path.join(WRAPPERS_DIR, 'index.js');
const mainWrapper = `// Main neozipkit wrapper - re-exports from core and blockchain bundles
const core = require('${getBundlePath(path.dirname(mainWrapperPath))}/core.js');
const blockchain = require('${getBundlePath(path.dirname(mainWrapperPath))}/blockchain.js');
const node = require('${getBundlePath(path.dirname(mainWrapperPath))}/node.js');

// Merge all exports
module.exports = {
  ...core,
  ...blockchain,
  ...node,
  // Ensure default export is available
  default: core.default || core
};
`;

// Create node wrapper
const nodeWrapperPath = path.join(WRAPPERS_DIR, 'node', 'index.js');
const nodeWrapper = `// Node.js neozipkit wrapper - re-exports from node bundle
module.exports = require('${getBundlePath(path.dirname(nodeWrapperPath))}/node.js');
`;

// Create browser wrapper
const browserWrapperPath = path.join(WRAPPERS_DIR, 'browser', 'index.js');
const browserWrapper = `// Browser neozipkit wrapper - re-exports from browser bundle
module.exports = require('${getBundlePath(path.dirname(browserWrapperPath))}/browser.js');
`;

// Create blockchain wrapper
const blockchainWrapperPath = path.join(WRAPPERS_DIR, 'blockchain', 'index.js');
const blockchainWrapper = `// Blockchain neozipkit wrapper - re-exports from blockchain bundle
module.exports = require('${getBundlePath(path.dirname(blockchainWrapperPath))}/blockchain.js');
`;

// Create core subdirectory wrappers
const coreDir = path.join(WRAPPERS_DIR, 'core');
const coreComponentsDir = path.join(coreDir, 'components');
const coreEncryptionDir = path.join(coreDir, 'encryption');
const coreConstantsDir = path.join(coreDir, 'constants');

[coreDir, coreComponentsDir, coreEncryptionDir, coreConstantsDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Core index wrapper
const coreIndexPath = path.join(coreDir, 'index.js');
fs.writeFileSync(
  coreIndexPath,
  `// Core module wrapper
const core = require('${getBundlePath(coreDir)}/core.js');
module.exports = core;
`
);

// Core components wrappers (re-export from core bundle)
fs.writeFileSync(
  path.join(coreComponentsDir, 'HashCalculator.js'),
  `const core = require('${getBundlePath(coreComponentsDir)}/core.js');
module.exports = core.HashCalculator || core.default?.HashCalculator || core;
`
);

fs.writeFileSync(
  path.join(coreComponentsDir, 'Logger.js'),
  `const core = require('${getBundlePath(coreComponentsDir)}/core.js');
module.exports = { Logger: core.Logger, configureLoggerFromEnvironment: core.configureLoggerFromEnvironment };
`
);

// Core encryption wrapper
fs.writeFileSync(
  path.join(coreEncryptionDir, 'ZipCrypto.js'),
  `const core = require('${getBundlePath(coreEncryptionDir)}/core.js');
module.exports = {
  ZipCrypto: core.ZipCrypto,
  crc32: core.crc32,
  crc32update: core.crc32update,
  sha256: core.sha256
};
`
);

// Core constants wrappers
fs.writeFileSync(
  path.join(coreConstantsDir, 'Headers.js'),
  `const core = require('${getBundlePath(coreConstantsDir)}/core.js');
module.exports = core;
`
);

fs.writeFileSync(
  path.join(coreConstantsDir, 'Errors.js'),
  `const core = require('${getBundlePath(coreConstantsDir)}/core.js');
module.exports = core.Errors || core.default?.Errors || {};
`
);

// Core ZipDecompress wrapper
fs.writeFileSync(
  path.join(coreDir, 'ZipDecompress.js'),
  `const core = require('${getBundlePath(coreDir)}/core.js');
module.exports = core.ZipDecompress || core.default?.ZipDecompress || core;
`
);

// Node wrapper
const nodeDir = path.join(WRAPPERS_DIR, 'node');
if (!fs.existsSync(nodeDir)) {
  fs.mkdirSync(nodeDir, { recursive: true });
}

fs.writeFileSync(
  path.join(nodeDir, 'index.js'),
  nodeWrapper
);

// Blockchain wrappers
const blockchainDir = path.join(WRAPPERS_DIR, 'blockchain');
const blockchainCoreDir = path.join(blockchainDir, 'core');
if (!fs.existsSync(blockchainCoreDir)) {
  fs.mkdirSync(blockchainCoreDir, { recursive: true });
}

fs.writeFileSync(
  path.join(blockchainDir, 'index.js'),
  blockchainWrapper
);

fs.writeFileSync(
  path.join(blockchainCoreDir, 'contracts.js'),
  `const blockchain = require('${getBundlePath(blockchainCoreDir)}/blockchain.js');
// Export contracts-specific functions and constants
module.exports = {
  CONTRACT_CONFIGS: blockchain.CONTRACT_CONFIGS,
  NZIP_CONTRACT_ABI: blockchain.NZIP_CONTRACT_ABI,
  NZIP_CONTRACT_ABI_WEB3: blockchain.NZIP_CONTRACT_ABI_WEB3,
  CURRENT_DEPLOYMENT: blockchain.CURRENT_DEPLOYMENT,
  DEFAULT_NETWORK: blockchain.DEFAULT_NETWORK,
  getContractConfig: blockchain.getContractConfig,
  getChainIdByName: blockchain.getChainIdByName,
  getSupportedNetworkNames: blockchain.getSupportedNetworkNames,
  getSupportedNetworks: blockchain.getSupportedNetworks,
  isNetworkSupported: blockchain.isNetworkSupported,
  getNetworkByName: blockchain.getNetworkByName,
  ContractConfig: blockchain.ContractConfig
};
`
);

// Main index wrapper
fs.writeFileSync(
  path.join(WRAPPERS_DIR, 'index.js'),
  mainWrapper
);

console.log('✅ Created neozipkit wrapper modules');
console.log('   - dist/neozipkit-wrappers/index.js');
console.log('   - dist/neozipkit-wrappers/core/');
console.log('   - dist/neozipkit-wrappers/node/');
console.log('   - dist/neozipkit-wrappers/blockchain/');

