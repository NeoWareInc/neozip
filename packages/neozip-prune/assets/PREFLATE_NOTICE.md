# zthaw-preflate

A fork of [preflate-rs](https://github.com/microsoft/preflate-rs) 0.7.6
(tag `v0.7.6`), by Microsoft Corporation, under the Apache License 2.0
(`LICENSE`). zthaw uses it to rebuild the deflate streams that zlib does not
reproduce.

preflate-rs writes its corrections with the `cabac` crate, which is
LGPL-3.0. This fork replaces it with a coder of its own, so that zthaw and
its binaries need no LGPL code.

## Changes from preflate-rs 0.7.6

- `src/entropy.rs` is new: an adaptive binary arithmetic coder, written for
  this fork after the boolean entropy coder of RFC 6386 (VP8), section 7. It
  has the interface preflate-rs used from `cabac` (`CabacWriter`,
  `CabacReader`, `VP8Writer`, `VP8Reader`, `VP8Context`), but its output is
  not the same as `cabac`'s: corrections written by preflate-rs cannot be
  read by this fork, and the other way round.
- `src/cabac_codec.rs` and `src/stream_processor.rs` import the coder from
  `crate::entropy` instead of `cabac`; `src/lib.rs` declares the module and
  allows the clippy lints of the upstream code.
- The test-only logger setup in `src/lib.rs` is removed (`env_logger` is
  not a dependency).
- `Cargo.toml` is new: the package is `zthaw-preflate`, without `cabac`.
  The library keeps the name `preflate_rs`. Its tests are not run with the
  workspace, because they read sample files that the preflate-rs crate does
  not ship; `cargo test -p zthaw-preflate --lib` runs them.
- The upstream `README.md` and `CLAUDE.md` are not included; the code is
  formatted with the workspace's `rustfmt`.

The comments of the upstream files mention a `NOTICE.txt`: preflate-rs
0.7.6 has none.
