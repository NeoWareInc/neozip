import { isolateNeozipEnv } from "neozip-test-kit";

// legacy-profile-reader.ts resolves NEOZIP_MCP_PROFILE_DIR at import time, so every test
// file needs a throwaway store before it imports any src module, or it would read (and
// resetConnectionStore would delete) the developer's real ~/.neozip/mcp.
const env = isolateNeozipEnv();

afterAll(() => {
  env.restore();
});
