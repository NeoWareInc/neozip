const js = require('@eslint/js');
const tseslint = require('typescript-eslint');

module.exports = tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'examples/simple/out/**',
      'examples/florida-laws/out/**',
      'src/okf/rules/embedded.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Portals bundle these folders, so they must stay free of Node built-ins.
    files: ['src/core/**/*.ts', 'src/query/**/*.ts', 'src/browser/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'core/, query/ and browser/ must run in browsers.' },
            {
              group: ['fs', 'path', 'os', 'crypto', 'zlib', 'buffer', 'url', 'child_process'],
              message: 'core/, query/ and browser/ must run in browsers.',
            },
            {
              group: ['neozipkit/node', 'neozipkit/node/*'],
              message: 'Use neozipkit/browser in core/, query/ and browser/.',
            },
            {
              group: ['../archive/*', '../access/*', '../okf/*', '../cli/*'],
              message: 'core/, query/ and browser/ may not import Node-only folders.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      globals: {
        require: 'readonly',
        module: 'writable',
        process: 'readonly',
        console: 'readonly',
        __dirname: 'readonly',
      },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  }
);
