#!/bin/sh
# Rebuild the interoperability archives. Requires Info-ZIP `zip` 3.0, and for
# the WinZip AES archive Python 3 with `pyzipper` (0.4.0 was used).
# Encrypted archives use the password `pass123`. Output differs byte-for-byte
# from the committed files (timestamps, random encryption headers), so rerun
# `node scripts/test-corpus.mjs snapshot` from the repo root afterwards.
# The inputs in sample/ come from scripts/generate-sample-corpus.mjs.
set -eu
cd "$(dirname "$0")"
corpus=..

rm -f sample-encrypted.zip encrypted-sm.zip sample-encrypted-stored.zip \
  sample-zip64.zip sample-encrypted-aes.zip sample-bad.zip

# ZipCrypto, deflated and stored
zip -q -j -e -P pass123 sample-encrypted.zip "$corpus"/sample/*
zip -q -j -e -P pass123 -0 encrypted-sm.zip "$corpus"/small/test-sm/*
zip -q -j -e -P pass123 -0 sample-encrypted-stored.zip "$corpus"/sample/references.txt

# Zip64 records forced on small entries
zip -q -j -fz sample-zip64.zip "$corpus"/sample/*

# WinZip AES-256 (method 99, Extra Field 0x9901)
python3 - "$corpus"/sample/references.txt <<'PY'
import sys, pyzipper
with pyzipper.AESZipFile('sample-encrypted-aes.zip', 'w',
                         compression=pyzipper.ZIP_DEFLATED,
                         encryption=pyzipper.WZ_AES) as z:
    z.setpassword(b'pass123')
    z.setencryption(pyzipper.WZ_AES, nbits=256)
    z.write(sys.argv[1], 'references.txt')
PY

# Deliberately damaged: one stored byte changed, so its CRC-32 no longer matches
zip -q -j -0 sample-bad.zip "$corpus"/sample/references.txt "$corpus"/sample/report.md
python3 - <<'PY'
data = bytearray(open('sample-bad.zip', 'rb').read())
at = data.index(b'%T Notes on')
data[at + 3] ^= 0x01
open('sample-bad.zip', 'wb').write(data)
PY

# Not regenerated here (hand-made; keep the committed copies):
#   infozip-*.zip                    archive and per-file comments
