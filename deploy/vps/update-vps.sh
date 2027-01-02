#!/usr/bin/env bash
# Update Asway Meeting di VPS dengan zip rilis baru, atau kembali ke versi sebelumnya.
#
#   sudo bash <folder-aplikasi>/bin/update-vps.sh /path/asway-meeting-<waktu>.zip
#   sudo bash <folder-aplikasi>/bin/update-vps.sh --rollback
#
# Rapat yang sedang berlangsung terputus sebentar dan harus dimulai lagi.
# Versi lama disimpan di <folder-aplikasi>/app.prev, dan database dicadangkan dulu ke
# /var/backups/asway-meeting. Bila versi baru tidak berjalan dalam 2 menit, versi lama otomatis dipasang lagi.
set -euo pipefail

ETC=/etc/asway-meeting
SVC=asway-meeting
APPUSER=asway
PGBIN=/usr/pgsql-18/bin
BACKUPS=/var/backups/asway-meeting
KEEP_BACKUPS=10

die() { printf '\nGAGAL: %s\n' "$*" >&2; exit 1; }
log() { printf '\n==> %s\n' "$*"; }

[ "$(id -u)" -eq 0 ] || die "jalankan sebagai root (pakai sudo)."
[ -f "$ETC/install.conf" ] || die "$ETC/install.conf tidak ada. Pasang dulu dengan install-vps.sh."
conf_val() { sed -n "s/^$1=//p" "$ETC/install.conf" | tail -1; }
PORT=$(conf_val PORT)
DOMAIN=$(conf_val DOMAIN)
BASE=$(conf_val BASE)
PGPORT=$(conf_val PGPORT)
[ -n "$BASE" ] && [ -d "$BASE/app" ] || die "folder aplikasi $BASE/app tidak ada."

running_build() { curl -fsS -m 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | sed -n 's/.*"build":"\([^"]*\)".*/\1/p'; }
fix_owner() {
  chown -hR "$APPUSER:$APPUSER" "$BASE/app"
  if command -v restorecon >/dev/null 2>&1; then restorecon -R "$BASE" || true; fi
}

if [ "${1:-}" = "--rollback" ]; then
  [ -d "$BASE/app.prev" ] || die "tidak ada versi sebelumnya ($BASE/app.prev)."
  log "Kembali ke versi sebelumnya"
  systemctl stop "$SVC"
  mv "$BASE/app" "$BASE/app.swap"
  mv "$BASE/app.prev" "$BASE/app"
  mv "$BASE/app.swap" "$BASE/app.prev"
  fix_owner
  systemctl start "$SVC"
  for _ in $(seq 1 45); do
    v=$(running_build || true)
    [ -n "$v" ] && { echo "Versi berjalan: $v"; exit 0; }
    sleep 2
  done
  die "versi sebelumnya sudah dipasang tapi belum menjawab. Cek: journalctl -u $SVC -n 50"
fi

ZIP="${1:-}"
[ -n "$ZIP" ] && [ -f "$ZIP" ] || die "pakai: update-vps.sh /path/ke/rilis.zip (atau --rollback)."

log "Membuka $ZIP"
TMP="$BASE/incoming/$(date +%Y%m%d%H%M%S)"
install -d -m 700 "$TMP"
trap 'rm -rf "$TMP"' EXIT
unzip -q "$ZIP" -d "$TMP"
# Rilis tidak berisi link; link bisa mengarahkan langkah di bawah (sebagai root) ke file sistem.
if [ -n "$(find "$TMP" -type l -print -quit)" ]; then die "zip berisi symlink; ditolak."; fi
[ -f "$TMP/app/server.js" ] && [ -f "$TMP/vps/$SVC.service" ] || die "zip ini bukan rilis Asway Meeting."
NEW=$(tr -d '\r\n' < "$TMP/VERSION.txt" 2>/dev/null || true)
[ -n "$NEW" ] || die "VERSION.txt tidak ada di zip."
OLD=$(running_build || true)
echo "Versi sekarang: ${OLD:-?}"
echo "Versi baru    : $NEW"

log "Mencadangkan database"
install -d -m 700 "$BACKUPS"
dump="$BACKUPS/$(date +%Y%m%d%H%M%S).dump"
(umask 077 && cd / && runuser -u postgres -- "$PGBIN/pg_dump" -h /run/postgresql -p "$PGPORT" -Fc "$APPUSER" > "$dump") ||
  { rm -f "$dump"; die "database tidak bisa dicadangkan; tidak ada yang diubah."; }
echo "$dump"
find "$BACKUPS" -name '*.dump' -type f | sort -r | tail -n "+$((KEEP_BACKUPS + 1))" | while read -r old; do rm -f "$old"; done

log "Memasang versi baru"
systemctl stop "$SVC"
rm -rf "$BASE/app.prev"
mv "$BASE/app" "$BASE/app.prev"
mv "$TMP/app" "$BASE/app"
cp "$TMP/VERSION.txt" "$BASE/app/VERSION.txt"
# Skrip ini berjalan sebagai root. Bila dijalankan lewat sudo oleh user deploy (GitHub Actions), skrip dari zip
# tidak boleh menggantikannya, karena user itu jadi bisa menjalankan apa pun sebagai root.
# Skrip baru hanya dipasang lewat install-vps.sh oleh root.
if [ -z "${SUDO_USER:-}" ] || [ "${SUDO_USER:-}" = "root" ]; then
  [ -f "$TMP/vps/update-vps.sh" ] && install -m 755 "$TMP/vps/update-vps.sh" "$BASE/bin/update-vps.sh.new"
  [ -f "$TMP/vps/PANDUAN-VPS.md" ] && install -m 644 "$TMP/vps/PANDUAN-VPS.md" "$BASE/PANDUAN-VPS.md"
fi
fix_owner
systemctl start "$SVC"

ok=0
for _ in $(seq 1 60); do
  [ "$(running_build || true)" = "$NEW" ] && { ok=1; break; }
  sleep 2
done

if [ "$ok" -ne 1 ]; then
  journalctl -u "$SVC" -n 30 --no-pager || true
  log "Versi baru tidak berjalan: kembali ke versi lama"
  systemctl stop "$SVC"
  rm -rf "$BASE/app.failed"
  mv "$BASE/app" "$BASE/app.failed"
  mv "$BASE/app.prev" "$BASE/app"
  fix_owner
  systemctl start "$SVC"
  rm -f "$BASE/bin/update-vps.sh.new"
  back=""
  for _ in $(seq 1 45); do
    back=$(running_build || true)
    [ -n "$back" ] && break
    sleep 2
  done
  [ -n "$back" ] || die "update dibatalkan, tapi versi lama juga belum menjawab. Cek: journalctl -u $SVC -n 50"
  die "update dibatalkan. Versi lama ($back) berjalan lagi; versi gagal disimpan di $BASE/app.failed."
fi

# Skrip ini diganti paling akhir, setelah selesai dipakai.
if [ -f "$BASE/bin/update-vps.sh.new" ]; then mv "$BASE/bin/update-vps.sh.new" "$BASE/bin/update-vps.sh"; fi
echo
echo "Update selesai: $NEW berjalan di https://$DOMAIN"
echo "Kalau ada masalah: sudo bash $BASE/bin/update-vps.sh --rollback"
