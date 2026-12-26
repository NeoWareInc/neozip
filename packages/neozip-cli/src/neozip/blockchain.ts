/**
 * Blockchain-related functions for NeoZip CLI
 */

import { crc32 } from 'neozipkit';
import { TOKENIZED_METADATA, TokenMetadata, ZipkitMinter, validatePrivateKey, getContractConfig, getChainIdByName, type ContractConfig } from 'neozip-blockchain';
import { readConnectionCredentials } from '../connection/core';
import * as readline from 'readline';

/**
 * Check if the network is supported (uses nameAliases from CONTRACT_CONFIGS)
 */
export function isSupportedNetwork(network: string): boolean {
  return getChainIdByName(network) !== null;
}

/**
 * Resolve wallet key from connection store (optional CLI override for automation).
 */
export function getConnectionWalletKey(cliWalletKey?: string, showError: boolean = true): string | null {
  const passkey = cliWalletKey?.trim() || readConnectionCredentials().walletKey;

  if (!passkey) {
    if (showError) {
      console.error('❌ Error: Wallet private key is required for blockchain operations');
      console.error('');
      console.error('   Run Token Service setup:');
      console.error('   $ neozip connect');
      console.error('');
      console.error('   Or use a one-off override:');
      console.error('   $ neozip -b -w 0x... <archive> <files>');
      console.error('');
      console.error('');
      console.error('   Fund your Data Wallet from the Token Service:');
      console.error('   $ neozip connect fund');
      console.error('   (or get testnet ETH from https://www.coinbase.com/faucets/base-ethereum-sepolia-faucet)');
    }
    return null;
  }

  const normalized = passkey.startsWith('0x') ? passkey : `0x${passkey}`;
  if (!validatePrivateKey(normalized)) {
    if (showError) {
      console.error('❌ Error: Invalid private key format');
      console.error('   Private key should be a 64-character hex string starting with 0x');
      console.error('   Example: 0x1234567890abcdef...');
    }
    return null;
  }

  return normalized;
}

/** @deprecated Use getConnectionWalletKey */
export function getWalletPasskey(cliWalletKey?: string, showError: boolean = true): string | null {
  return getConnectionWalletKey(cliWalletKey, showError);
}

/**
 * Add token metadata to ZIP file using the constant
 */
export async function addTokenMetaToZip(zip: any, tokenMeta: TokenMetadata): Promise<any> {
  const tokenContent = JSON.stringify(tokenMeta, null, 2);
  const tokenBuffer = Buffer.from(tokenContent, 'utf8');
  const tokenPath = TOKENIZED_METADATA;
  
  // Create new token entry
  const tokenEntry = zip.createZipEntry(tokenPath);
  tokenEntry.timeDateDOS = tokenEntry.setDateTime(new Date());
  tokenEntry.compressedSize = tokenBuffer.length;
  tokenEntry.uncompressedSize = tokenBuffer.length;
  tokenEntry.cmpMethod = 0; // STORED
  tokenEntry.crc = crc32(tokenBuffer);
  tokenEntry.fileBuffer = tokenBuffer;
  tokenEntry.isUpdated = true;
  
  console.log('✅ Token metadata prepared for ZIP');
  console.log(`📄 Token content:\n${tokenContent}`);
  return tokenEntry;
}

/**
 * Prompt user for action when minting timeout/error occurs
 */
async function promptForMintingTimeoutAction(
  networkConfig: ContractConfig,
  currentRpcIndex: number,
  nonInteractive: boolean
): Promise<'retry' | 'next-rpc' | 'exit'> {
  if (nonInteractive) {
    return 'exit';
  }

  const rpcUrls = networkConfig.rpcUrls || [];
  const hasMoreRpcs = currentRpcIndex + 1 < rpcUrls.length;

  console.log('\n⏱️  Minting timeout/error occurred');
  console.log(`   Current RPC: ${rpcUrls[currentRpcIndex] || 'unknown'}`);
  if (hasMoreRpcs) {
    console.log(`   ${rpcUrls.length - currentRpcIndex - 1} more RPC URL(s) available`);
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  return new Promise((resolve) => {
    console.log('\nChoose an option:');
    console.log('  1. Retry minting with same RPC');
    if (hasMoreRpcs) {
      console.log('  2. Try next RPC URL');
    }
    console.log('  3. Exit (continue without token metadata)');

    rl.question('Enter your choice (1-3): ', (answer) => {
      rl.close();
      const choice = answer.trim();
      
      if (choice === '1') {
        resolve('retry');
      } else if (choice === '2' && hasMoreRpcs) {
        resolve('next-rpc');
      } else if (choice === '3') {
        resolve('exit');
      } else {
        // Invalid choice, default to exit
        console.log('Invalid choice, exiting...');
        resolve('exit');
      }
    });
  });
}

/**
 * Handle token minting process with retry logic and RPC switching
 */
export async function handleTokenMinting(
  initialMinter: ZipkitMinter,
  zip: any,
  nonInteractive: boolean = false,
  initialRpcUrlIndex: number = 0
): Promise<{ success: boolean; tokenInfo?: TokenMetadata; entry?: any }> {
  // Get network config from minter
  const networkConfig = (initialMinter as any).networkConfig as ContractConfig;
  const network = (initialMinter as any).networkConfig?.network || 'unknown';
  const merkleRoot = (initialMinter as any).merkleRoot as string;
  const walletPrivateKey = (initialMinter as any).wallet?.privateKey as string;
  const debug = (initialMinter as any).debug as boolean;
  const verbose = process.env.NEOZIP_VERBOSE === 'true';
  
  let currentRpcIndex = initialRpcUrlIndex;
  let maxRetries = 3; // Maximum retries per RPC
  let retryCount = 0;
  let minter: ZipkitMinter | null = null;
  
  // Cleanup helper
  const cleanup = () => {
    if (minter) {
      try {
        minter.destroy();
      } catch (error) {
        // Ignore cleanup errors
      }
    }
  };
  
  try {
    while (true) {
      try {
        // Cleanup previous minter if switching RPCs
        if (minter && minter !== initialMinter) {
          cleanup();
        }
        
        // Create new minter with current RPC index (or reuse initial if first attempt)
        if (currentRpcIndex === initialRpcUrlIndex && retryCount === 0) {
          minter = initialMinter;
        } else {
          // ZipkitMinter uses getChainIdByName internally which handles all nameAliases
          // So we can pass the original network name directly
          minter = new ZipkitMinter(merkleRoot, {
            network: network,
            walletPrivateKey: walletPrivateKey,
            verbose: verbose,
            debug: debug,
            rpcUrlIndex: currentRpcIndex
          });
        }
        
        console.log('\n⏳ Minting token on blockchain...');
        
        // Enable debug logging
        const debugMode = debug || process.env.NEOZIP_DEBUG === 'true' || process.env.NEOZIP_VERBOSE === 'true';
        if (debugMode) {
          console.log('[DEBUG] Starting completeMinting()...');
          if (networkConfig) {
            console.log('[DEBUG] Network:', networkConfig.network || 'unknown');
            console.log('[DEBUG] Chain ID:', networkConfig.chainId || 'unknown');
            console.log('[DEBUG] Contract Address:', networkConfig.address || 'unknown');
            console.log('[DEBUG] RPC URL:', networkConfig.rpcUrls?.[currentRpcIndex] || 'unknown');
            console.log('[DEBUG] Explorer URL:', networkConfig.explorerUrl || 'unknown');
          }
        }
        
        // Complete the minting process
        const mintResult = await minter.completeMinting();
        
        if (mintResult.mintingResult.success) {
          console.log(`✅ Token minted successfully!`);
          console.log(`   Token ID: ${mintResult.tokenMetadata?.tokenId}`);
          console.log(`   Transaction: ${mintResult.tokenMetadata?.transactionHash}`);
          console.log(`   Contract: ${mintResult.tokenMetadata?.contractAddress}`);
          
          // Create TokenMetadata from minting result
          if (mintResult.tokenMetadata) {
            // Determine contract version: v2.11+ has version in config, prior versions are "unknown"
            const versionStr = (networkConfig as any)?.version || '0';
            const versionNum = parseFloat(versionStr);
            const contractVersion = versionNum >= 2.11 ? versionStr : 'unknown';
            
            const tokenMeta: TokenMetadata = {
              contractVersion: contractVersion,
              tokenId: mintResult.tokenMetadata.tokenId,
              contractAddress: mintResult.tokenMetadata.contractAddress,
              network: mintResult.tokenMetadata.network,
              networkChainId: mintResult.tokenMetadata.networkChainId || networkConfig?.chainId || 84532,
              transactionHash: mintResult.tokenMetadata.transactionHash,
              merkleRoot: mintResult.tokenMetadata.merkleRoot,
              encryptedHash: mintResult.tokenMetadata.encryptedHash, // Currently unused, but preserve if present
              owner: mintResult.tokenMetadata.owner,
              blockNumber: mintResult.tokenMetadata.blockNumber,
              creationTimestamp: mintResult.tokenMetadata.creationTimestamp,
              mintedAt: mintResult.tokenMetadata.mintedAt
            };
            
            // Cleanup before returning
            if (minter !== initialMinter) {
              cleanup();
            }
            
            return { success: true, tokenInfo: tokenMeta, entry: null };
          }
        } else {
          // Minting failed - check if it's a retryable error
          const errorMessage = (mintResult.mintingResult as any).message || 
                              (mintResult.mintingResult as any).error || 
                              'Unknown minting error';
          
          // Check if this is a timeout or retryable error
          const isTimeout = errorMessage.toLowerCase().includes('timeout');
          const isNetworkError = errorMessage.toLowerCase().includes('network') ||
                                errorMessage.toLowerCase().includes('connection') ||
                                errorMessage.toLowerCase().includes('rpc') ||
                                errorMessage.toLowerCase().includes('failed to connect');
          const isRetryable = isTimeout || isNetworkError;
          
          if (isRetryable && !nonInteractive && networkConfig) {
            // Display the error first
            console.log(`❌ ${errorMessage}`);
            console.log(`   Network: ${networkConfig.network}`);
            console.log(`   RPC URL: ${networkConfig.rpcUrls[currentRpcIndex] || 'unknown'}`);
            console.log(`   Contract: ${networkConfig.address}`);
            
            // Prompt user for action
            const action = await promptForMintingTimeoutAction(networkConfig, currentRpcIndex, nonInteractive);
            
            if (action === 'exit') {
              // User chose to exit - continue without token metadata
              if (minter !== initialMinter) {
                cleanup();
              }
              return { success: false };
            } else if (action === 'retry') {
              // Retry with same RPC
              retryCount++;
              if (retryCount >= maxRetries) {
                console.log(`\n❌ Maximum retries (${maxRetries}) reached for current RPC`);
                if (minter !== initialMinter) {
                  cleanup();
                }
                return { success: false };
              }
              console.log(`\n🔄 Retrying minting (attempt ${retryCount + 1}/${maxRetries})...`);
              continue;
            } else if (action === 'next-rpc') {
              // Try next RPC URL
              currentRpcIndex++;
              retryCount = 0; // Reset retry count for new RPC
              if (currentRpcIndex >= networkConfig.rpcUrls.length) {
                console.log('\n❌ No more RPC URLs available');
                if (minter !== initialMinter) {
                  cleanup();
                }
                return { success: false };
              }
              console.log(`\n🔄 Trying next RPC URL (${currentRpcIndex + 1}/${networkConfig.rpcUrls.length})...`);
              continue;
            }
          } else {
            // Not retryable or non-interactive - show error and return
            console.error(`❌ Token minting failed!`);
            if ((mintResult.mintingResult as any).error) {
              console.error(`   Error: ${(mintResult.mintingResult as any).error}`);
            }
            if ((mintResult.mintingResult as any).message) {
              console.error(`   Message: ${(mintResult.mintingResult as any).message}`);
            }
            if (minter !== initialMinter) {
              cleanup();
            }
            return { success: false };
          }
        }
      } catch (error) {
        // Handle unexpected errors
        const errorMessage = error instanceof Error ? error.message : String(error);
        const isTimeout = errorMessage.toLowerCase().includes('timeout');
        const isNetworkError = errorMessage.toLowerCase().includes('network') ||
                              errorMessage.toLowerCase().includes('connection') ||
                              errorMessage.toLowerCase().includes('rpc') ||
                              errorMessage.toLowerCase().includes('failed to connect');
        const isRetryable = isTimeout || isNetworkError;
        
        if (isRetryable && !nonInteractive && networkConfig) {
          // Display the error first
          console.log(`❌ Minting error: ${errorMessage}`);
          console.log(`   Network: ${networkConfig.network}`);
          console.log(`   RPC URL: ${networkConfig.rpcUrls[currentRpcIndex] || 'unknown'}`);
          console.log(`   Contract: ${networkConfig.address}`);
          
          const action = await promptForMintingTimeoutAction(networkConfig, currentRpcIndex, nonInteractive);
          
          if (action === 'exit') {
            if (minter && minter !== initialMinter) {
              cleanup();
            }
            return { success: false };
          } else if (action === 'retry') {
            retryCount++;
            if (retryCount >= maxRetries) {
              if (minter && minter !== initialMinter) {
                cleanup();
              }
              return { success: false };
            }
            console.log(`\n🔄 Retrying minting (attempt ${retryCount + 1}/${maxRetries})...`);
            continue;
          } else if (action === 'next-rpc') {
            currentRpcIndex++;
            retryCount = 0;
            if (currentRpcIndex >= networkConfig.rpcUrls.length) {
              if (minter && minter !== initialMinter) {
                cleanup();
              }
              return { success: false };
            }
            console.log(`\n🔄 Trying next RPC URL (${currentRpcIndex + 1}/${networkConfig.rpcUrls.length})...`);
            continue;
          }
        } else {
          // Not retryable or non-interactive - show error and return
          console.error(`❌ Token minting error: ${errorMessage}`);
          if (error instanceof Error && error.stack && debug) {
            console.error(`   Stack trace: ${error.stack}`);
          }
          if (minter && minter !== initialMinter) {
            cleanup();
          }
          return { success: false };
        }
      }
    }
  } finally {
    // Ensure cleanup of any minter we created (but not the initial one)
    if (minter && minter !== initialMinter) {
      cleanup();
    }
  }
  
  return { success: false };
}
