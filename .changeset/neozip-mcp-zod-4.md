---
"neozip-mcp": patch
---

Publish every tool's parameters again.

- Upgrade zod from 3 to 4 and require `@prefecthq/fastmcp-ts` 1.21 or later. With zod 3, the server library could not convert the tool schemas and sent an empty one for every tool, so clients could not see any parameter name or type.
- zod 3 is no longer installed, which removes its known memory exhaustion problem on oversized input.
