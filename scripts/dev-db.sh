#!/bin/sh
# Menyalakan Postgres di Docker dan menunggunya siap. Tetap menyala setelah aplikasi dimatikan.
if ! docker info >/dev/null 2>&1; then
  echo "Docker belum menyala. Buka Docker Desktop, lalu jalankan lagi."
  exit 1
fi
docker compose up -d --wait postgres
