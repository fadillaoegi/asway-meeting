#!/bin/sh
# Aplikasi, LiveKit, dan mesin perekam (Docker) untuk pengembangan. Ctrl+C mematikan semuanya.
if ! docker info >/dev/null 2>&1; then
  echo "Docker belum menyala. Buka Docker Desktop, lalu jalankan lagi."
  exit 1
fi
trap 'docker compose down' EXIT
# Tanpa ini, Ctrl+C mematikan skrip sebelum container sempat dihentikan.
trap : INT TERM
docker compose up -d --wait || exit 1
CLOUD_RECORDING=1 pnpm exec concurrently -k -n app,media -c cyan,gray "pnpm:dev:app" "pnpm:dev:media:cloud"
