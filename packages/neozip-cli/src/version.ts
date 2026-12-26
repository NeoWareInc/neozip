/**
 * Centralized version information for NeoZip CLI
 */

import * as path from 'path';
import * as fs from 'fs';

// Resolve package.json path - works in both development and installed locations
function getPackageJson() {
  // Try relative path first (development)
  let packageJsonPath = path.join(__dirname, '../package.json');
  if (!fs.existsSync(packageJsonPath)) {
    // If not found, try going up two levels (installed: dist/src -> dist -> root)
    packageJsonPath = path.join(__dirname, '../../package.json');
  }
  if (!fs.existsSync(packageJsonPath)) {
    // Last resort: try from process.cwd() or __dirname
    packageJsonPath = path.join(__dirname, '../../../package.json');
  }
  return JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
}

const packageJson = getPackageJson();

export const APP_VERSION = packageJson.version;
export const APP_RELEASE_DATE = (packageJson as any).release_date || new Date().toISOString().split('T')[0];
