/** Connection fields every NeoZip product config shares (`neozip-connect-core`). */
export const CONNECTION_TEST_DEFAULTS = {
  tokenServiceUrl: null,
  tokenServiceAccessToken: null,
  walletKey: null,
  identityPrivateKeyHex: null,
};

/** Full `NeoZipMcpConfig` defaults for `neozip-mcp` tests. */
export const MCP_TEST_DEFAULTS = {
  ...CONNECTION_TEST_DEFAULTS,
  capabilities: ['zip'],
  capabilitiesMode: 'explicit',
  sandboxPaths: [] as string[],
  rateLimit: 60,
  blockchainRateLimit: 10,
  maxFileSize: 50 * 1024 * 1024,
  maxEntries: 10_000,
  timeoutSeconds: 120,
  defaultMaxChars: 10_000,
  maxReadChars: 100_000,
  grepMaxMatches: 100,
  grepMaxSnippetChars: 200,
  grepMaxFileBytes: 1024 * 1024,
  wikiAllowOriginFetch: false,
  apiKey: null,
  network: 'base-sepolia',
  recipientEmail: null,
  debug: false,
  walletKeySource: null,
  networkSource: 'default',
  recipientEmailSource: null,
  mcpProfileActiveId: null,
};

/**
 * Typed test config: `testConfig<ConnectionConfig>('connection', {...})` or
 * `testConfig<NeoZipMcpConfig>('mcp', {...})`. MCP `sandboxPaths` defaults to
 * the working directory.
 */
export function testConfig<T>(kind: 'connection' | 'mcp', overrides: Partial<T> = {}): T {
  const base =
    kind === 'mcp' ? { ...MCP_TEST_DEFAULTS, sandboxPaths: [process.cwd()] } : { ...CONNECTION_TEST_DEFAULTS };
  return { ...base, ...overrides } as T;
}
