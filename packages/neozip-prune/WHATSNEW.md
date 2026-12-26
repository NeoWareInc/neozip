# What's New in neozip-prune 1.0.0

13 December 2026

neozip-prune 1.0.0 ships the full prune stack for Office, PDF, ODF, EPUB, and software ZIP packages: uncapped streaming skeletons, multi-preset zlib-exact, bundled preflate WASM, and `matchMode` `0x04` solid packs.

## Solid unpack (`matchMode` 0x04)

When `unpack` is on (the default), Deflate members and PDF Flate streams that round-trip through zlib-exact or preflate are cut from the document and stored inflated in `META-INF/PRUNE/FLATE.NZFP` (NZFP version 2). Extract rebuilds the original compressed bytes bit-for-bit. Pass `unpack: false` / `--no-unpack` for PART_CRC32-only archives (manifest v1).

## PDF and containers

PDF pruning stays on by default (`pdf: true`). Encrypted PDFs are stored whole. ODF, EPUB, JAR/WAR, APK, XPI, and CRX3 containers use the generic ZIP path with broader name classification; CRX3 keeps its `Cr24` prefix in the skeleton.

## Skeletons

Skeletons of any size compress with chunked zstd/deflate frames (`FLAG_SKELETON_CHUNKED`). Restore still streams one frame at a time.

## Preflate WASM

`dist/flate/preflate.wasm` ships in the npm package (Apache-2.0). Rebuild with `pnpm run build:preflate`. Workers share a compiled `WebAssembly.Module` so Electron ASAR packages do not need `asarUnpack`.

See [NEOZIP_PRUNE_FORMAT.md](docs/NEOZIP_PRUNE_FORMAT.md) and [CHANGELOG.md](CHANGELOG.md).

# What's New in neozip-prune 0.6.0

29 November 2026

Pruned archives can now be timestamped and tokenized. The new subpath `neozip-prune/blockchain` calculates the archive Merkle root by rebuilding each entry as a stream, appends the proof sidecars to the end of the archive in place, and wraps neozip-blockchain's stamp, mint, upgrade and verify flows. The archive format is unchanged.

See the README section "Timestamps and tokens".
