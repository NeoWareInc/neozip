import "./load-env.js";
import { runInteractiveConnect } from "./connection/core.js";
import { formatInitAppHint } from "./startup-account-gate.js";

async function main() {
  const res = await runInteractiveConnect();
  if (!res.success) {
    console.error(formatInitAppHint());
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`Setup failed: ${err instanceof Error ? err.message : String(err)}`);
  console.error("\n" + formatInitAppHint());
  process.exit(1);
});
