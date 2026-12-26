# Migration Guide: neozipkit to neozip-blockchain

This guide explains how to migrate from using blockchain functionality in the earlier `@neozip/neozipkit` package to the standalone `neozip-blockchain` package.

## Overview

The `neozip-blockchain` package contains all blockchain-related functionality that was previously part of `neozipkit`. This separation allows:

1. **Smaller bundle sizes** - Only include blockchain code if you need it
2. **Independent updates** - Blockchain and ZIP functionality can be updated separately
3. **Cleaner architecture** - Clear separation of concerns between ZIP processing and blockchain operations

## Package Compatibility

| Feature | neozipkit | neozip-blockchain |
|---------|-----------|-------------------|
| ZIP file processing | ✅ | ❌ |
| NFT minting | ❌ | ✅ |
| Token verification | ❌ | ✅ |
| Wallet management | ❌ | ✅ |
| Smart contracts | ❌ | ✅ |

## Import Changes

### Before (`@neozip/neozipkit`)

```typescript
import { 
  ZipkitMinter, 
  ZipkitVerifier,
  WalletManagerBrowser,
  WalletManagerNode
} from '@neozip/neozipkit/blockchain';

import { TokenMetadata, NetworkConfig } from '@neozip/neozipkit';
```

### After (neozip-blockchain)

```typescript
import { 
  ZipkitMinter, 
  ZipkitVerifier,
  WalletManagerBrowser,
  WalletManagerNode,
  TokenMetadata,
  NetworkConfig
} from 'neozip-blockchain';

// Or import from submodules
import { ZipkitMinter, ZipkitVerifier } from 'neozip-blockchain/core';
import { WalletManagerBrowser } from 'neozip-blockchain/browser';
import { WalletManagerNode } from 'neozip-blockchain/node';
```

## API Compatibility

Most APIs remain identical. The main differences are:

### 1. TokenVerifierBrowser

The browser token verifier now accepts a generic `ZipkitLike` interface instead of requiring a specific `ZipkitBrowser` instance:

```typescript
// Works with neozipkit's ZipkitBrowser
import ZipkitBrowser from 'neozipkit/browser';
import { TokenVerifierBrowser } from 'neozip-blockchain/browser';

const zipkit = new ZipkitBrowser();
const verifier = new TokenVerifierBrowser(zipkit);
```

### 2. Types

All blockchain-related types are now exported directly from `neozip-blockchain`:

```typescript
import type {
  TokenMetadata,
  MintingOptions,
  MintingResult,
  VerificationResult,
  NetworkConfig,
  WalletSetupResult,
  // ... and more
} from 'neozip-blockchain';
```

## Using Both Packages Together

For full functionality (ZIP processing + blockchain), use both packages:

```typescript
import ZipkitNode from 'neozipkit/node';
import { ZipkitMinter, ZipkitVerifier } from 'neozip-blockchain';

// Create and process ZIP
const zipkit = new ZipkitNode();
await zipkit.createZipFromFiles(files, 'archive.zip', { useSHA256: true });
const merkleRoot = zipkit.getMerkleRoot();

// Mint as NFT
const minter = new ZipkitMinter(merkleRoot, {
  walletPrivateKey: process.env.WALLET_KEY,
  network: 'base-sepolia'
});
const result = await minter.mintToken();
```

## Contract Configurations

Contract addresses and network configurations come from this package only:

```typescript
import { CONTRACT_CONFIGS, getContractConfig } from 'neozip-blockchain';

const baseSepolia = getContractConfig(84532);
console.log(baseSepolia.address); // Contract address
console.log(baseSepolia.version); // "2.51"
```

## Peer Dependency

If you use neozip-blockchain features that require ZIP operations, install neozipkit as well:

```json
{
  "dependencies": {
    "neozipkit": "^1.6.4",
    "neozip-blockchain": "^1.6.4"
  }
}
```

## Backward Compatibility

`neozipkit` no longer contains blockchain code and has no `/blockchain` entry point. Code that imports from `@neozip/neozipkit/blockchain` must change its imports as shown above.

## Questions?

If you encounter issues during migration, please:

1. Check this guide for common patterns
2. Review the [neozip-blockchain README](../README.md)
3. Open an issue on GitHub

---

*Last updated: December 2026*

