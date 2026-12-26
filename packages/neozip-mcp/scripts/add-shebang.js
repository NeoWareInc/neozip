#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

for (const name of ['index.js', 'connect-cli.js']) {
  const distFile = path.join(__dirname, '..', 'dist', name);
  if (!fs.existsSync(distFile)) continue;
  const content = fs.readFileSync(distFile, 'utf8');
  if (!content.startsWith('#!/usr/bin/env node')) {
    fs.writeFileSync(distFile, '#!/usr/bin/env node\n' + content);
  }
}
