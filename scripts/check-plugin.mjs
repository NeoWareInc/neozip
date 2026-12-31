#!/usr/bin/env node
/**
 * Offline checks for the NeoZip agent plugin. These cover packaging, host
 * manifests, marketplace indexes, and skill/rule sync. They do not re-test
 * neozip-mcp tool behavior.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

const mcpVersion = readJson("packages/neozip-mcp/package.json").version;
const expectedPin = `neozip-mcp@${mcpVersion}`;

checkPins();
checkJson("plugins/neozip/plugin.json", (json, rel) => {
  requireString(rel, json, "name", "neozip");
  requireString(rel, json, "version", mcpVersion);
  requireString(rel, json, "$schema", "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  requireString(rel, json, "license", "MIT");
});
checkJson("plugins/neozip/.cursor-plugin/plugin.json", (json, rel) => {
  requireString(rel, json, "name", "neozip");
  requireString(rel, json, "displayName", "NeoZip");
  requireString(rel, json, "description", "Next Generation Archiver");
  requireString(rel, json, "version", mcpVersion);
  requireString(rel, json, "skills", "skills");
  requireString(rel, json, "rules", "rules");
  requireString(rel, json, "mcpServers", "mcp.json");
  requireString(rel, json, "logo", "assets/logo.svg");
  requirePath("plugins/neozip/skills");
  requirePath("plugins/neozip/rules");
  requirePath("plugins/neozip/mcp.json");
  requirePath("plugins/neozip/assets/logo.svg");
});
checkJson("plugins/neozip/.claude-plugin/plugin.json", (json, rel) => {
  requireString(rel, json, "name", "neozip");
  requireString(rel, json, "version", mcpVersion);
});
checkJson("plugins/neozip/.codex-plugin/plugin.json", (json, rel) => {
  requireString(rel, json, "name", "neozip");
  requireString(rel, json, "version", mcpVersion);
  requireString(rel, json, "mcpServers", "./mcp.json");
});
checkLauncher("plugins/neozip/mcp.json", true);
checkLauncher("plugins/neozip/.mcp.json", false);
checkMarketplace();
checkSkillsAndRules();
checkMarketplaceListing();
checkGeminiAndAntigravity();
requirePath("plugins/neozip/README.md");
requirePath("plugins/neozip/LICENSE");

if (failures.length) {
  for (const failure of failures) console.error(`plugin: FAIL ${failure}`);
  process.exit(1);
}
console.log(`plugin: ok packaging checks for neozip ${mcpVersion}`);

function checkPins() {
  const result = spawnSync(process.execPath, [join(root, "scripts/check-plugin-pins.mjs")], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    failures.push(`version pins\n${`${result.stdout}${result.stderr}`.trim()}`);
  }
}

function checkLauncher(rel, requireSchema) {
  checkJson(rel, (json) => {
    if (requireSchema && json.$schema !== "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json") {
      failures.push(`${rel}: $schema must be the Agent Plugins MCP schema`);
    }
    const server = json.mcpServers?.["neozip-mcp"];
    if (!server) {
      failures.push(`${rel}: missing mcpServers.neozip-mcp`);
      return;
    }
    if (server.type !== "stdio") failures.push(`${rel}: type must be stdio`);
    if (server.command !== "npx") failures.push(`${rel}: command must be npx`);
    const args = server.args ?? [];
    if (args[0] !== "-y" || args[1] !== expectedPin) {
      failures.push(`${rel}: args must be ["-y", "${expectedPin}"]`);
    }
    if (server.env?.NEOZIP_MCP_CAPABILITIES !== "auto") {
      failures.push(`${rel}: NEOZIP_MCP_CAPABILITIES must be auto`);
    }
  });
}

function checkMarketplace() {
  checkJson(".cursor-plugin/marketplace.json", (json, rel) => {
    requireString(rel, json, "name", "neozip");
    if (json.metadata?.pluginRoot !== "plugins") {
      failures.push(`${rel}: metadata.pluginRoot must be plugins`);
    }
    const entry = json.plugins?.find((plugin) => plugin.name === "neozip");
    if (!entry) {
      failures.push(`${rel}: missing neozip plugin entry`);
      return;
    }
    if (entry.source !== "neozip") {
      failures.push(`${rel}: neozip source must be neozip`);
    }
    if (entry.description !== "Next Generation Archiver") {
      failures.push(`${rel}: neozip description must be Next Generation Archiver`);
    }
    if (entry.logo !== "assets/logo.svg") {
      failures.push(`${rel}: neozip logo must be assets/logo.svg`);
    }
    requirePath("plugins/neozip/.cursor-plugin/plugin.json");
    requirePath("plugins/neozip/assets/logo.svg");
  });
  checkJson(".claude-plugin/marketplace.json", (json, rel) => {
    requireString(rel, json, "name", "neozip");
    const entry = json.plugins?.find((plugin) => plugin.name === "neozip");
    if (!entry) {
      failures.push(`${rel}: missing neozip plugin entry`);
      return;
    }
    if (entry.source !== "./plugins/neozip") {
      failures.push(`${rel}: neozip source must be ./plugins/neozip`);
    }
    requirePath("plugins/neozip/.claude-plugin/plugin.json");
  });
  checkJson(".agents/plugins/marketplace.json", (json, rel) => {
    requireString(rel, json, "name", "neozip");
    const entry = json.plugins?.find((plugin) => plugin.name === "neozip");
    if (!entry) {
      failures.push(`${rel}: missing neozip plugin entry`);
      return;
    }
    if (entry.source?.source !== "local" || entry.source?.path !== "./plugins/neozip") {
      failures.push(`${rel}: neozip source must be local ./plugins/neozip`);
    }
    requirePath("plugins/neozip/plugin.json");
    requirePath("plugins/neozip/mcp.json");
    requirePath("plugins/neozip/.codex-plugin/plugin.json");
  });
}

function checkGeminiAndAntigravity() {
  checkJson("gemini-extension.json", (json, rel) => {
    requireString(rel, json, "name", "neozip");
    requireString(rel, json, "version", mcpVersion);
    requireString(rel, json, "contextFileName", "GEMINI.md");
    const server = json.mcpServers?.["neozip-mcp"];
    if (!server) {
      failures.push(`${rel}: missing mcpServers.neozip-mcp`);
      return;
    }
    if (server.command !== "npx") failures.push(`${rel}: command must be npx`);
    const args = server.args ?? [];
    if (args[0] !== "-y" || args[1] !== expectedPin) {
      failures.push(`${rel}: args must be ["-y", "${expectedPin}"]`);
    }
    if (server.env?.NEOZIP_MCP_CAPABILITIES !== "auto") {
      failures.push(`${rel}: NEOZIP_MCP_CAPABILITIES must be auto`);
    }
  });
  checkJson("mcp_config.json", (json, rel) => {
    const server = json.mcpServers?.["neozip-mcp"];
    if (!server) {
      failures.push(`${rel}: missing mcpServers.neozip-mcp`);
      return;
    }
    if (server.command !== "npx") failures.push(`${rel}: command must be npx`);
    const args = server.args ?? [];
    if (args[0] !== "-y" || args[1] !== expectedPin) {
      failures.push(`${rel}: args must be ["-y", "${expectedPin}"]`);
    }
  });
  checkJson(".antigravity-plugin/plugin.json", (json, rel) => {
    requireString(rel, json, "name", "neozip");
    requireString(rel, json, "displayName", "NeoZip");
    requireString(rel, json, "version", mcpVersion);
    requireString(rel, json, "logo", "plugins/neozip/assets/logo.svg");
  });
  requirePath("GEMINI.md");
  requirePath("skills/neozip-mcp/SKILL.md");
  requirePath("skills/neozip-notarization/SKILL.md");
  const vscodeNeedle = `neozip-mcp%40${mcpVersion}`;
  if (!readText("llms-install.md").includes(vscodeNeedle)) {
    failures.push(`llms-install.md: VS Code install link must pin ${expectedPin}`);
  }
}

function checkMarketplaceListing() {
  const mcp = readJson("packages/neozip-mcp/package.json");
  if (mcp.mcpName !== "io.github.NeoWareInc/neozip-mcp") {
    failures.push("packages/neozip-mcp/package.json: mcpName must be io.github.NeoWareInc/neozip-mcp");
  }
  checkJson("packages/neozip-mcp/server.json", (json, rel) => {
    if (json.name !== mcp.mcpName) {
      failures.push(`${rel}: name must match package.json mcpName`);
    }
    if (json.version !== mcpVersion) {
      failures.push(`${rel}: version must be ${mcpVersion}`);
    }
    if (json.packages?.[0]?.version !== mcpVersion) {
      failures.push(`${rel}: packages[0].version must be ${mcpVersion}`);
    }
    if (json.packages?.[0]?.identifier !== "neozip-mcp") {
      failures.push(`${rel}: packages[0].identifier must be neozip-mcp`);
    }
  });
  requirePath("llms-install.md");
  if (requirePath("plugins/neozip/assets/logo-400.png")) {
    const png = readFileSync(join(root, "plugins/neozip/assets/logo-400.png"));
    if (png.length < 24 || png.toString("ascii", 1, 4) !== "PNG") {
      failures.push("plugins/neozip/assets/logo-400.png: must be a PNG");
    } else {
      const width = png.readUInt32BE(16);
      const height = png.readUInt32BE(20);
      if (width !== 400 || height !== 400) {
        failures.push(`plugins/neozip/assets/logo-400.png: must be 400x400, found ${width}x${height}`);
      }
    }
  }
}

function checkSkillsAndRules() {
  const skillPairs = [
    [
      "neozip-mcp",
      "plugins/neozip/skills/neozip-mcp/SKILL.md",
      "packages/neozip-mcp/docs/examples/claude/skills/neozip-mcp/SKILL.md",
    ],
    [
      "neozip-notarization",
      "plugins/neozip/skills/neozip-notarization/SKILL.md",
      "packages/neozip-mcp/docs/examples/claude/skills/neozip-notarization/SKILL.md",
    ],
  ];
  for (const [name, pluginSkill, canonical] of skillPairs) {
    requirePath(pluginSkill);
    requirePath(canonical);
    const pluginText = readText(pluginSkill);
    if (pluginText !== readText(canonical)) {
      failures.push(`${pluginSkill} differs from ${canonical}`);
    }
    const geminiSkill = `skills/${name}/SKILL.md`;
    requirePath(geminiSkill);
    if (readText(geminiSkill) !== pluginText) {
      failures.push(`${geminiSkill} differs from ${pluginSkill}`);
    }
    const frontmatter = parseFrontmatter(pluginText, pluginSkill);
    if (frontmatter.name !== name) failures.push(`${pluginSkill}: name must be ${name}`);
    if (!frontmatter.description) failures.push(`${pluginSkill}: missing description`);
  }

  const pluginSkills = listSkillNames("plugins/neozip/skills");
  const expectedSkills = skillPairs.map(([name]) => name).sort();
  if (pluginSkills.join(",") !== expectedSkills.join(",")) {
    failures.push(
      `plugins/neozip/skills: expected ${expectedSkills.join(", ")}, found ${pluginSkills.join(", ") || "(none)"}`,
    );
  }

  const ruleRel = "plugins/neozip/rules/neozip.mdc";
  const canonicalRule = "packages/neozip-mcp/docs/examples/neozip-mcp-cursor-rule.mdc";
  requirePath(ruleRel);
  requirePath(canonicalRule);
  if (readText(ruleRel) !== readText(canonicalRule)) {
    failures.push(`${ruleRel} differs from ${canonicalRule}`);
  }
  const rule = parseFrontmatter(readText(ruleRel), ruleRel);
  if (!rule.description) failures.push(`${ruleRel}: missing description`);
  if (rule.alwaysApply !== "true") failures.push(`${ruleRel}: alwaysApply must be true`);
}

function listSkillNames(rel) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .filter((name) => existsSync(join(dir, name, "SKILL.md")))
    .sort();
}

function parseFrontmatter(text, rel) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) {
    failures.push(`${rel}: missing YAML frontmatter`);
    return {};
  }
  const fields = {};
  for (const line of match[1].split("\n")) {
    const parsed = line.match(/^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/);
    if (!parsed) continue;
    fields[parsed[1]] = parsed[2].replace(/^["']|["']$/g, "");
  }
  return fields;
}

function checkJson(rel, visit) {
  if (!requirePath(rel)) return;
  try {
    visit(readJson(rel), rel);
  } catch (error) {
    failures.push(`${rel}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function requireString(rel, json, key, expected) {
  if (json[key] !== expected) {
    failures.push(`${rel}: ${key} must be ${JSON.stringify(expected)}`);
  }
}

function requirePath(rel) {
  if (!existsSync(join(root, rel))) {
    failures.push(`missing ${rel}`);
    return false;
  }
  return true;
}

function readJson(rel) {
  return JSON.parse(readFileSync(join(root, rel), "utf8"));
}

function readText(rel) {
  return readFileSync(join(root, rel), "utf8");
}
