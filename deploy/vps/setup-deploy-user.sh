#!/usr/bin/env bash
# Siapkan user SSH khusus deploy dari GitHub Actions (sekali saja, setelah install-vps.sh).
#
#   sudo bash vps/setup-deploy-user.sh --key "ssh-ed25519 AAAA... github-deploy" [--user deploy-asway] [--host IP-atau-domain]
#
# User ini hanya bisa:
#   - mengunggah zip ke <folder-aplikasi>/releases
#   - menjalankan <folder-aplikasi>/bin/update-vps.sh lewat sudo
# Tidak ada password, tidak ada shell root, tidak ada port forwarding.
set -euo pipefail

DEPLOY_USER=deploy-asway
PUBKEY=""
HOST=""
ETC=/etc/asway-meeting

die() { printf '\nGAGAL: %s\n' "$*" >&2; exit 1; }
log() { printf '\n==> %s\n' "$*"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --key) PUBKEY="${2:-}"; shift 2 ;;
    --user) DEPLOY_USER="${2:-}"; shift 2 ;;
    --host) HOST="${2:-}"; shift 2 ;;
    -h | --help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) die "argumen tidak dikenal: $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "jalankan sebagai root (pakai sudo)."
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]{1,30}$ ]] || die "--user tidak valid."
[ "$DEPLOY_USER" != root ] || die "--user tidak boleh root."
[[ "$PUBKEY" =~ ^(ssh-ed25519|ecdsa-sha2-nistp256|ssh-rsa)\ [A-Za-z0-9+/=]+(\ .*)?$ ]] || die "--key harus kunci PUBLIK SSH satu baris (ssh-ed25519 AAAA...). Jangan pernah tempel kunci privat."
[ -f "$ETC/install.conf" ] || die "pasang dulu aplikasinya dengan install-vps.sh."
BASE=$(sed -n 's/^BASE=//p' "$ETC/install.conf")
BASE="${BASE:-/opt/apps/aswayMeeting}"
[ -x "$BASE/bin/update-vps.sh" ] || die "$BASE/bin/update-vps.sh tidak ada."
HOST="${HOST:-$(hostname -I 2>/dev/null | awk '{print $1}')}"

log "User $DEPLOY_USER"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$DEPLOY_USER"
fi
home=$(getent passwd "$DEPLOY_USER" | cut -d: -f6)
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$home/.ssh"
auth="$home/.ssh/authorized_keys"
touch "$auth"
# "restrict": tanpa port forwarding dan terminal; perintah dan scp tetap bisa.
line="restrict $PUBKEY"
grep -qxF "$line" "$auth" || printf '%s\n' "$line" >> "$auth"
chown "$DEPLOY_USER:$DEPLOY_USER" "$auth"
chmod 600 "$auth"
command -v restorecon >/dev/null 2>&1 && restorecon -R "$home/.ssh" || true

log "Folder unggahan $BASE/releases"
install -d -m 755 "$BASE/releases"
chown "$DEPLOY_USER:$DEPLOY_USER" "$BASE/releases"
# Skrip yang boleh dijalankan user deploy sebagai root tidak boleh bisa diubahnya.
chown root:root "$BASE" "$BASE/bin" "$BASE/bin/update-vps.sh"
chmod 755 "$BASE" "$BASE/bin" "$BASE/bin/update-vps.sh"

log "Izin sudo (hanya update-vps.sh)"
rule=/etc/sudoers.d/asway-meeting-deploy
tmp=$(mktemp)
printf '%s ALL=(root) NOPASSWD: %s\n' "$DEPLOY_USER" "$BASE/bin/update-vps.sh" > "$tmp"
visudo -cf "$tmp" >/dev/null || { rm -f "$tmp"; die "aturan sudo tidak valid."; }
install -m 440 -o root -g root "$tmp" "$rule"
rm -f "$tmp"

log "Isi untuk GitHub (Settings -> Secrets and variables -> Actions)"
port=$(sshd -T 2>/dev/null | awk '/^port /{print $2; exit}')
port="${port:-22}"
echo "  VPS_HOST        = $HOST"
echo "  VPS_USER        = $DEPLOY_USER"
[ "$port" = 22 ] || echo "  VPS_PORT        = $port"
echo "  VPS_SSH_KEY     = (kunci PRIVAT pasangan --key; ada di komputer yang membuatnya, bukan di VPS)"
echo "  VPS_KNOWN_HOSTS = salin SEMUA baris di bawah ini:"
target="$HOST"
[ "$port" = 22 ] || target="[$HOST]:$port"
for f in /etc/ssh/ssh_host_ed25519_key.pub /etc/ssh/ssh_host_ecdsa_key.pub /etc/ssh/ssh_host_rsa_key.pub; do
  [ -f "$f" ] && echo "$target $(cut -d' ' -f1,2 "$f")"
done
echo
[ "$BASE" = /opt/apps/aswayMeeting ] || echo "  Variable VPS_APP_DIR = $BASE  (tab Variables)"
