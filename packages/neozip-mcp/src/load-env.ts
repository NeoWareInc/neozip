import dotenv from "dotenv";
import path from "path";

// Base defaults from .env; .env.local fills gaps for local dev.
// Do not override vars already set (e.g. NEOZIP_MCP_* from .cursor/mcp.json).
dotenv.config();
const local = dotenv.config({
  path: path.resolve(process.cwd(), ".env.local"),
});
if (local.parsed) {
  for (const [key, value] of Object.entries(local.parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
