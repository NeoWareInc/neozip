#!/usr/bin/env bash
# Fix npm EACCES cache errors caused by root-owned files in ~/.npm (e.g. from sudo npm install).
set -euo pipefail

USER_CACHE="${HOME}/.npm-user-cache"
mkdir -p "${USER_CACHE}"
chmod 700 "${USER_CACHE}"

NPMRC="${HOME}/.npmrc"
if [[ -f "${NPMRC}" ]] && grep -q '^cache=' "${NPMRC}"; then
  echo "npm cache already set in ${NPMRC}"
else
  echo "cache=\${HOME}/.npm-user-cache" >> "${NPMRC}"
  echo "Added cache=\${HOME}/.npm-user-cache to ${NPMRC}"
fi

ROOT_COUNT="$(find "${HOME}/.npm" -not -user "$(whoami)" 2>/dev/null | wc -l | tr -d ' ')"
if [[ "${ROOT_COUNT}" != "0" ]]; then
  echo ""
  echo "Found ${ROOT_COUNT} root-owned file(s) under ~/.npm."
  echo "Repair with:"
  echo "  sudo chown -R \"$(whoami)\" \"${HOME}/.npm\""
  echo "  npm cache clean --force"
else
  echo "No root-owned files under ~/.npm."
fi

npm cache verify
echo "npm cache: $(npm config get cache)"
