# Releasing

Every package in `packages/` versions independently with [Changesets](https://github.com/changesets/changesets). Tags use `<package>@<version>`, for example `neozip-cli@1.99.1`.

## Day to day

1. Make the change on a branch off `dev`.
2. Run `pnpm changeset`, pick the packages and bump types, and commit the generated `.changeset/*.md` file with the change.
3. Open a pull request. CI verifies the test corpus, builds and tests every package (see [TESTING.md](TESTING.md)), installs the packed tarballs into a scratch project and runs the CLI end-to-end tests, an MCP smoke test, and a plugin launch smoke against them, checks the plugin packaging, and scans history with gitleaks.

Internal dependencies use `workspace:^`. When a package is packed or published, pnpm replaces that with a caret range on the current version, for example `neozipkit: ^1.6.3`. When a dependency bumps, Changesets bumps its dependents with `updateInternalDependencies: patch`.

## Cutting a release

Releases only come from `main`. Only a repository admin can merge to `main`, and every `Release` run waits for admin approval on the `release` environment before it versions or publishes.

1. Merge `dev` into `main`.
2. Approve the waiting `Release` run. The workflow then opens or updates a "Version packages" pull request. It runs `pnpm version-packages`, which applies the pending changesets (versions and changelogs) and then runs `scripts/check-plugin-pins.mjs --fix`. So when `neozip-mcp` bumps, the plugin manifests, the `neozip-mcp@x.y.z` launcher pins, and both marketplace files bump with it. It also runs `scripts/check-version-constants.mjs --fix`, which updates the version constants in the source of `neozipkit`, `neozip-blockchain`, `neozip-prune`, `neozip-wiki` and `neozip-mcp`. Update the version table in the root `README.md` in the same pull request.
3. Review and merge that pull request, then approve the next `Release` run. The workflow then runs `pnpm release` (build, then `changeset publish`). This publishes every package whose version is not on npm yet, with provenance, and pushes the tags. Changesets publishes those packages in parallel, so `prepublishOnly` rebuilds take a shared lock and the prune/wiki publish builds overwrite `dist` in place instead of deleting it.
4. Check that `npx neozip-mcp@<new version>` starts before submitting the plugin update to the marketplaces. The plugin must never pin an unpublished version. `NEOZIP_PLUGIN_LAUNCH=npx pnpm test:plugin` runs the plugin packaging checks and that published launch.
5. After that npm release includes `mcpName`, publish `packages/neozip-mcp/server.json` to the official MCP Registry. The `Publish MCP Registry` workflow runs on `neozip-mcp@*` tags and waits for the same `release` environment approval. VS Code, GitHub Copilot, Goose, and Zed discover servers from that registry.

The release job refuses to run on a commit that is not in `origin/main`.

## Turning publishing on

The `Release` job is skipped until the repository variable `RELEASE_ENABLED` is `true`. Before setting it:

- Make the repository public. npm rejects provenance from private repositories.
- Add the `NPM_TOKEN` secret. The Release workflow sets both `NPM_TOKEN` (Changesets) and `NODE_AUTH_TOKEN` (`.npmrc`). Trusted publishing (OIDC) can be configured as well, but Changesets uses the token when `NPM_TOKEN` is present.
- Expect the first run to publish `neozip-connect-core@0.1.0`. The package stays at `0.0.0` until the Version packages PR applies its minor changeset. The CLI and MCP depend on `neozip-connect-core@^0.1.0` after that PR, and that version is not on npm yet, so their next releases cannot install without it.

The old `neozip-mcp` workflow also moved the `beta` dist-tag to every release. This workflow does not. Run `npm dist-tag add neozip-mcp@<version> beta` by hand if that tag is still wanted.

## Plugin pins

`pnpm check:plugin-pins` fails when any of these differ from `packages/neozip-mcp/package.json` `version`:

- `version` in `plugins/neozip/plugin.json`, `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`
- the `neozip-mcp@x.y.z` argument in `plugins/neozip/mcp.json` and `.mcp.json`
- `metadata.version` in `.cursor-plugin/marketplace.json` and `.claude-plugin/marketplace.json`
- the `neozip` plugin `version` in `.claude-plugin/marketplace.json`
- `version` and `packages[0].version` in `packages/neozip-mcp/server.json`
- `version` in `gemini-extension.json` and `.antigravity-plugin/plugin.json`
- the `neozip-mcp@x.y.z` argument in `gemini-extension.json` and `mcp_config.json`
- the `neozip-mcp@x.y.z` pin in `llms-install.md` and `plugins/neozip/README.md`, including the encoded VS Code install link

`node scripts/check-plugin-pins.mjs --fix` rewrites only the version strings.

Validate the plugin and the Claude marketplace before submitting:

```bash
claude plugin validate ./plugins/neozip
claude plugin validate .
```

## Secret scanning

CI runs `gitleaks git` over the full history with `.gitleaks.toml`. That config extends the default rules and allowlists `dist/`, the SHA-256 digests in `test-corpus/external/MANIFEST.json`, and a few reviewed false positives: algorithm identifiers, a documented placeholder, and fake test keys. Run it locally with:

```bash
gitleaks git --redact .
```
