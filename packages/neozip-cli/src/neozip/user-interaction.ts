/**
 * User interaction functions for NeoZip CLI
 */

import * as readline from 'readline';
import { ZipOptions } from './types';

/**
 * Read filenames from stdin (one per line)
 */
export async function readFilenamesFromStdin(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const filenames: string[] = [];
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: false
    });

    rl.on('line', (line) => {
      const filename = line.trim();
      if (filename) {
        filenames.push(filename);
      }
    });

    rl.on('close', () => {
      resolve(filenames);
    });

    rl.on('error', (error) => {
      reject(error);
    });

    // Handle case where stdin is empty or closed immediately
    process.stdin.on('end', () => {
      rl.close();
    });
  });
}

/**
 * Generic user prompt function
 */
export async function promptUser(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/**
 * Prompt for password with masking
 */
export async function promptPassword(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  
  return new Promise((resolve) => {
    let password = '';
    
    // Check if setRawMode is available (not available in some environments)
    if (process.stdin.setRawMode) {
      process.stdout.write(question);
      
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.setEncoding('utf8');
      
      process.stdin.on('data', (char: string) => {
        const charStr = char.toString();
        
        if (charStr === '\r' || charStr === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          rl.close();
          resolve(password);
        } else if (charStr === '\u0003') { // Ctrl+C
          process.exit(0);
        } else if (charStr === '\u007f') { // Backspace
          if (password.length > 0) {
            password = password.slice(0, -1);
            process.stdout.write('\b \b');
          }
        } else {
          password += charStr;
          process.stdout.write('*');
        }
      });
    } else {
      // Fallback to regular readline if setRawMode is not available
      rl.question(question, (answer: string) => {
        rl.close();
        resolve(answer.trim());
      });
    }
  });
}

/**
 * Get user's token choice from available options
 */
export async function getUserTokenChoice(
  duplicateCheck: any,
  contractInfo?: { contractAddress: string; version: string }
): Promise<{
  action: 'use-existing' | 'mint-new' | 'skip-tokenization' | 'cancel';
  selectedToken?: any;
}> {
  // Display owned tokens
  if (duplicateCheck.userOwnedTokens.length > 0) {
    console.log('\nYour tokens:');
    duplicateCheck.userOwnedTokens.forEach((token: any, index: number) => {
      let tokenInfo = `  ${index + 1}. Token ID ${token.tokenId}`;
      if (contractInfo) {
        const shortAddress = `${contractInfo.contractAddress.substring(0, 6)}...${contractInfo.contractAddress.substring(38)}`;
        tokenInfo += ` (Contract: ${shortAddress}, Version: ${contractInfo.version})`;
      }
      console.log(tokenInfo);
    });
  }
  
  // Display tokens owned by others
  if (duplicateCheck.othersTokens.length > 0) {
    console.log('\nTokens owned by others:');
    duplicateCheck.othersTokens.forEach((token: any, index: number) => {
      const shortOwner = `${token.owner.substring(0, 6)}...${token.owner.substring(38)}`;
      console.log(`  ${duplicateCheck.userOwnedTokens.length + index + 1}. Token ID ${token.tokenId} (owned by ${shortOwner})`);
    });
  }
  
  console.log('\nChoose an option:');
  
  let optionNumber = 1;
  const options: { [key: string]: () => Promise<any> } = {};
  
  // Option 1: Use earliest owned token (default if user owns exactly one)
  if (duplicateCheck.userOwnedTokens.length === 1) {
    console.log(`  ${optionNumber}. Use your token (ID ${duplicateCheck.userOwnedTokens[0].tokenId}) [DEFAULT]`);
    options[optionNumber.toString()] = async () => {
      return {
        action: 'use-existing' as const,
        selectedToken: duplicateCheck.userOwnedTokens[0]
      };
    };
    optionNumber++;
  } else if (duplicateCheck.userOwnedTokens.length > 1) {
    console.log(`  ${optionNumber}. Use your earliest token (ID ${duplicateCheck.userOwnedTokens[0].tokenId}) [DEFAULT]`);
    options[optionNumber.toString()] = async () => {
      return {
        action: 'use-existing' as const,
        selectedToken: duplicateCheck.userOwnedTokens[0]
      };
    };
    optionNumber++;
  }
  
  // Option 2: Choose from all owned tokens (if more than one)
  if (duplicateCheck.userOwnedTokens.length > 1) {
    console.log(`  ${optionNumber}. Choose from your tokens`);
    options[optionNumber.toString()] = async () => {
      console.log('\nYour tokens:');
      duplicateCheck.userOwnedTokens.forEach((token: any, index: number) => {
        let tokenInfo = `  ${index + 1}. Token ID ${token.tokenId}`;
        if (contractInfo) {
          const shortAddress = `${contractInfo.contractAddress.substring(0, 6)}...${contractInfo.contractAddress.substring(38)}`;
          tokenInfo += ` (Contract: ${shortAddress}, Version: ${contractInfo.version})`;
        }
        console.log(tokenInfo);
      });
      
      const tokenChoice = await promptUser('Enter token number: ');
      const tokenIndex = parseInt(tokenChoice) - 1;
      
      if (tokenIndex >= 0 && tokenIndex < duplicateCheck.userOwnedTokens.length) {
        return {
          action: 'use-existing' as const,
          selectedToken: duplicateCheck.userOwnedTokens[tokenIndex]
        };
      } else {
        console.log('❌ Invalid selection');
        return { action: 'cancel' as const };
      }
    };
    optionNumber++;
  }
  
  // Option 3: Choose from tokens owned by others (with warning)
  if (duplicateCheck.othersTokens.length > 0) {
    console.log(`  ${optionNumber}. Choose from tokens owned by others (⚠️  WARNING: You don't own these)`);
    options[optionNumber.toString()] = async () => {
      console.log('\n⚠️  WARNING: These tokens are owned by other users!');
      console.log('Using someone else\'s token may have legal or ownership implications.');
      console.log('\nAvailable tokens owned by others:');
      
      duplicateCheck.othersTokens.forEach((token: any, index: number) => {
        const shortOwner = `${token.owner.substring(0, 6)}...${token.owner.substring(38)}`;
        console.log(`  ${index + 1}. Token ID ${token.tokenId} (owned by ${shortOwner})`);
      });
      
      const tokenChoice = await promptUser('Enter token number: ');
      const tokenIndex = parseInt(tokenChoice) - 1;
      
      if (tokenIndex >= 0 && tokenIndex < duplicateCheck.othersTokens.length) {
        return {
          action: 'use-existing' as const,
          selectedToken: duplicateCheck.othersTokens[tokenIndex]
        };
      } else {
        console.log('❌ Invalid selection');
        return { action: 'cancel' as const };
      }
    };
    optionNumber++;
  }
  
  // Option: Mint new token
  console.log(`  ${optionNumber}. Mint a new token`);
  options[optionNumber.toString()] = async () => {
    return { action: 'mint-new' as const };
  };
  optionNumber++;
  
  // Option: Skip tokenization
  console.log(`  ${optionNumber}. Skip tokenization (create ZIP without token metadata)`);
  options[optionNumber.toString()] = async () => {
    return { action: 'skip-tokenization' as const };
  };
  optionNumber++;
  
  // Option: Cancel
  console.log(`  ${optionNumber}. Cancel`);
  options[optionNumber.toString()] = async () => {
    return { action: 'cancel' as const };
  };
  
  const choice = await promptUser('Enter your choice: ');
  const selectedOption = options[choice];
  
  if (selectedOption) {
    return await selectedOption();
  } else {
    console.log('❌ Invalid choice');
    return { action: 'cancel' as const };
  }
}
