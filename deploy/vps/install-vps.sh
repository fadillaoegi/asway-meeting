#!/usr/bin/env bash
# Pasang Asway Meeting di VPS AlmaLinux / Rocky / RHEL 8-10, di belakang Nginx.
#
#   sudo bash vps/install-vps.sh --domain meeting.contoh.com [--email admin@contoh.com]
#                                [--dir /opt/apps/aswayMeeting] [--port 3220] [--livekit-port 7880]
#                                [--ip IP-publik-VPS]   (default: dicari sendiri oleh LiveKit)
#
# Jalankan dari folder rilis hasil `pnpm release` (yang berisi app/ dan vps/).
# Memasang aplikasi, LiveKit (audio dan video), dan PostgreSQL 18 bila belum ada.
# Aman diulang: situs Nginx lain, database lain, file env, dan data rapat tidak disentuh.
# Lihat PANDUAN-VPS.md.
set -euo pipefail
umask 022

DOMAIN=""
EMAIL=""
PORT=3220
LKPORT=7880
NODE_IP=""
BASE=/opt/apps/aswayMeeting # --dir: folder aplikasi (app, app.prev, bin, releases)

ETC=/etc/asway-meeting
ENV_FILE=$ETC/asway-meeting.env
SVC=asway-meeting
LKSVC=asway-livekit
APPUSER=asway
ACME=/var/www/asway-meeting-acme
NGX_CONF=/etc/nginx/conf.d/asway-meeting.conf
NGX_DIR=/etc/nginx/asway-meeting

# Port media LiveKit, dibuka untuk internet. UDP jalur utama, TCP cadangannya.
LK_TCP=7881
LK_UDP=7882
LK_VERSION=1.14.1
LK_SHA_x86_64=29343c0fec9fd0ef87e68fd339eb7aae4b8c9c22217db7b5695bb0290f91eb54
LK_SHA_aarch64=b1c0e69aee187f43b31bf819abd269458a1d592cea10a6b2e7b839739740d21b

PGSVC=postgresql-18
PGBIN=/usr/pgsql-18/bin
PGDATA=/var/lib/pgsql/18/data
PGSOCKET=/run/postgresql

log() { printf '\n==> %s\n' "$*"; }
warn() { printf 'PERHATIAN: %s\n' "$*" >&2; }
die() { printf '\nGAGAL: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --email) EMAIL="${2:-}"; shift 2 ;;
    --dir) BASE="${2:-}"; shift 2 ;;
    --port) PORT="${2:-}"; shift 2 ;;
    --livekit-port) LKPORT="${2:-}"; shift 2 ;;
    --ip) NODE_IP="${2:-}"; shift 2 ;;
    -h | --help) usage; exit 0 ;;
    *) usage; die "argumen tidak dikenal: $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "jalankan sebagai root (pakai sudo)."
[[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || { usage; die "--domain wajib, contoh: --domain meeting.contoh.com"; }
[[ "$PORT" =~ ^[0-9]{4,5}$ ]] || die "--port harus angka, misalnya 3220."
[[ "$LKPORT" =~ ^[0-9]{4,5}$ ]] || die "--livekit-port harus angka, misalnya 7880."
[ -z "$NODE_IP" ] || [[ "$NODE_IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || die "--ip harus alamat IPv4."
BASE="${BASE%/}"
[[ "$BASE" =~ ^/[A-Za-z0-9._/-]+$ ]] && [[ "$BASE" != *..* ]] || die "--dir harus path absolut tanpa spasi, misalnya /opt/apps/aswayMeeting."
case "$BASE" in / | /etc* | /usr* | /bin* | /sbin* | /boot* | /proc* | /sys* | /dev* | /root | /home | /opt | /opt/apps | /var | /var/lib) die "--dir $BASE tidak boleh dipakai." ;; esac

RELEASE=$(cd "$(dirname "$0")/.." && pwd)
[ -f "$RELEASE/app/server.js" ] && [ -f "$RELEASE/vps/$SVC.service" ] || die "app/server.js tidak ada di $RELEASE. Jalankan skrip ini dari folder rilis yang sudah di-unzip."
APP_VERSION=$(tr -d '\r\n' < "$RELEASE/VERSION.txt" 2>/dev/null || echo "?")
ARCH=$(uname -m)
LK_SHA_VAR="LK_SHA_$ARCH"
[ -n "${!LK_SHA_VAR:-}" ] || die "arsitektur $ARCH tidak didukung."

# Dalam subshell: os-release punya VERSION, NAME, dan ID sendiri.
OS_ID=$(. /etc/os-release 2>/dev/null && echo "${ID:-}")
OS_NAME=$(. /etc/os-release 2>/dev/null && echo "${PRETTY_NAME:-}")
case "$OS_ID" in
  almalinux | rocky | rhel | centos | ol) ;;
  *) die "OS ${OS_NAME:-tidak dikenal}; skrip ini dibuat untuk AlmaLinux/RHEL." ;;
esac
EL=$(rpm -E %rhel)

conf_val() { sed -n "s/^$1=//p" "$ETC/install.conf" 2>/dev/null | tail -1; }
prev_base=$(conf_val BASE || true)
if [ -n "$prev_base" ] && [ "$prev_base" != "$BASE" ] && [ -d "$prev_base/app" ]; then
  die "Asway Meeting sudah terpasang di $prev_base. Ulangi dengan --dir $prev_base, atau hapus pemasangan lama dulu."
fi

log "Asway Meeting $APP_VERSION -> https://$DOMAIN (aplikasi di 127.0.0.1:$PORT)"

# ---------------------------------------------------------------- 1. Paket
log "1/9 Memeriksa paket dan port"
port_busy() { ss -Hln "-$1" "( sport = :$2 )" 2>/dev/null | grep -q .; }
if ! systemctl is-active --quiet "$SVC" && port_busy t "$PORT"; then
  die "port $PORT sudah dipakai program lain. Ulangi dengan --port lain, misalnya --port 3221."
fi
if ! systemctl is-active --quiet "$LKSVC"; then
  ! port_busy t "$LKPORT" || die "port $LKPORT sudah dipakai program lain. Ulangi dengan --livekit-port lain, misalnya 7890."
  ! port_busy t "$LK_TCP" && ! port_busy u "$LK_UDP" || die "port $LK_TCP/tcp atau $LK_UDP/udp sudah dipakai, mungkin oleh LiveKit lain di VPS ini."
fi
if ! command -v nginx >/dev/null 2>&1; then
  if port_busy t 80 || port_busy t 443; then
    die "Nginx tidak terpasang di sistem, tapi port 80/443 sudah dipakai program lain (mungkin container). Tambahkan situs ini ke web server itu secara manual."
  fi
  dnf -y install nginx
  systemctl enable --now nginx
fi
systemctl is-active --quiet nginx || die "Nginx terpasang tapi tidak berjalan (systemctl status nginx)."
for p in openssl unzip tar; do rpm -q "$p" >/dev/null 2>&1 || dnf -y install "$p"; done
command -v curl >/dev/null 2>&1 || dnf -y install curl

# Service berjalan sebagai user biasa dan tidak bisa membuka /root atau /home, jadi Node dari nvm tidak bisa dipakai.
find_node() {
  local n
  for n in /usr/bin/node $(type -ap node); do
    case "$(readlink -f "$n")" in "" | /root/* | /home/*) continue ;; esac
    [ -x "$n" ] && { echo "$n"; return 0; }
  done
  return 1
}
node_ok() { [ -n "$NODE_BIN" ] && [ "$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')" -ge 22 ]; }
NODE_BIN=$(find_node || true)
if ! node_ok; then
  if [ -n "$NODE_BIN" ]; then
    die "Node.js $("$NODE_BIN" -v) di $NODE_BIN terlalu lama (butuh 22+). Node ini mungkin dipakai aplikasi lain, jadi tidak saya ganti otomatis."
  fi
  # EL8/9 menyediakan Node sebagai module; EL10 tidak punya module dan langsung nodejs 22.
  if dnf -q module list nodejs 2>/dev/null | grep -q '^nodejs'; then
    dnf -y module reset nodejs >/dev/null 2>&1 || true
    dnf -y module enable nodejs:22
  fi
  dnf -y install nodejs
  NODE_BIN=$(find_node || true)
  node_ok || die "Node.js 22+ gagal dipasang."
fi
echo "Node $("$NODE_BIN" -v) ($NODE_BIN), $(nginx -v 2>&1)"

if ! command -v certbot >/dev/null 2>&1; then
  rpm -q epel-release >/dev/null 2>&1 || dnf -y install epel-release
  dnf -y install certbot
fi

# Blok server lain untuk domain ini akan berebut dengan punya kita.
other=$(grep -rlE "server_name[^;]*[[:space:]]$DOMAIN([[:space:];]|$)" /etc/nginx/ 2>/dev/null | grep -v "^$NGX_CONF$" | grep -v "\.bak-" || true)
[ -z "$other" ] || die "domain $DOMAIN sudah dipakai di konfigurasi Nginx lain: $other. Hapus atau pindahkan dulu blok itu."

id "$APPUSER" >/dev/null 2>&1 || useradd --system --home-dir "$BASE" --no-create-home --shell /sbin/nologin "$APPUSER"
install -d -m 755 "$BASE" "$BASE/bin" "$BASE/releases"
install -d -m 750 -o root -g "$APPUSER" "$ETC"

# ---------------------------------------------------------------- 2. PostgreSQL 18
log "2/9 PostgreSQL 18"
if [ ! -x "$PGBIN/postgres" ]; then
  rpm -q pgdg-redhat-repo >/dev/null 2>&1 ||
    dnf -y install "https://download.postgresql.org/pub/repos/yum/reporpms/EL-$EL-$ARCH/pgdg-redhat-repo-latest.noarch.rpm"
  # Di EL8/9 module postgresql bawaan menyembunyikan paket resmi ini.
  if [ "$EL" -lt 10 ] && dnf -q module list postgresql 2>/dev/null | grep -q '^postgresql'; then
    ! rpm -q postgresql-server >/dev/null 2>&1 || die "PostgreSQL bawaan OS sudah dipakai di VPS ini. Pasang postgresql18-server secara manual, lalu ulangi."
    dnf -qy module disable postgresql
  fi
  dnf -y install postgresql18-server
fi
if [ ! -f "$PGDATA/PG_VERSION" ]; then
  PGPORT=5432
  while [ -e "$PGSOCKET/.s.PGSQL.$PGPORT" ]; do PGPORT=$((PGPORT + 1)); done
  PGSETUP_INITDB_OPTIONS="--encoding=UTF8 --locale=C.UTF-8" "$PGBIN/postgresql-18-setup" initdb
  # Tanpa port jaringan sama sekali, jadi tidak berebut dengan Postgres lain (misalnya di Docker).
  printf "\n# Asway Meeting (install-vps.sh): hanya lewat soket di %s.\nlisten_addresses = ''\nport = %s\n" "$PGSOCKET" "$PGPORT" >> "$PGDATA/postgresql.conf"
  echo "Dibuat baru, hanya bisa diakses dari VPS ini."
else
  PGPORT=$(sed -n 's/^[[:space:]]*port[[:space:]]*=[[:space:]]*\([0-9]*\).*/\1/p' "$PGDATA/postgresql.conf" | tail -1)
  PGPORT="${PGPORT:-5432}"
  echo "Sudah ada, pengaturannya dipertahankan."
fi
systemctl enable --now "$PGSVC"
as_postgres() { (cd / && runuser -u postgres -- "$@"); }
sql() { as_postgres "$PGBIN/psql" -h "$PGSOCKET" -p "$PGPORT" -tAc "$1"; }
[ "$(sql "select 1 from pg_roles where rolname = '$APPUSER'")" = 1 ] || as_postgres "$PGBIN/createuser" -h "$PGSOCKET" -p "$PGPORT" "$APPUSER"
[ "$(sql "select 1 from pg_database where datname = '$APPUSER'")" = 1 ] || as_postgres "$PGBIN/createdb" -h "$PGSOCKET" -p "$PGPORT" -O "$APPUSER" "$APPUSER"
# Dikenali dari user Linux-nya (peer), jadi tidak ada password database yang perlu disimpan.
(cd / && runuser -u "$APPUSER" -- "$PGBIN/psql" -h "$PGSOCKET" -p "$PGPORT" -d "$APPUSER" -tAc 'select 1' >/dev/null) ||
  die "user $APPUSER tidak bisa masuk ke database lewat soket. Periksa baris 'local' di $PGDATA/pg_hba.conf (harus peer)."
echo "Database $APPUSER siap."

# ---------------------------------------------------------------- 3. Env
log "3/9 File pengaturan $ENV_FILE"
if [ ! -f "$ENV_FILE" ]; then
  install -m 600 "$RELEASE/vps/vps.env.example" "$ENV_FILE"
  echo "Dibuat dari contoh."
else
  echo "Sudah ada, isinya dipertahankan."
fi
chmod 600 "$ENV_FILE"
env_val() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | tr -d "\"' \r"; }
set_env() {
  local tmp
  tmp=$(mktemp "$ETC/.env.XXXXXX")
  KEY="$1" VALUE="$2" awk 'BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VALUE"] }
    index($0, k "=") == 1 { if (!done) print k "=" v; done = 1; next } { print } END { if (!done) print k "=" v }' "$ENV_FILE" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}
[ -n "$(env_val LIVEKIT_API_KEY)" ] || set_env LIVEKIT_API_KEY "asway$(openssl rand -hex 6)"
[ -n "$(env_val LIVEKIT_API_SECRET)" ] || set_env LIVEKIT_API_SECRET "$(openssl rand -hex 32)"
[ -n "$(env_val DATABASE_URL)" ] || set_env DATABASE_URL "postgres://$APPUSER@/$APPUSER?host=$PGSOCKET&port=$PGPORT"
set_env LIVEKIT_URL "wss://$DOMAIN"
set_env LIVEKIT_INTERNAL_URL "http://127.0.0.1:$LKPORT"

# ---------------------------------------------------------------- 4. LiveKit
log "4/9 LiveKit $LK_VERSION"
if ! "$BASE/bin/livekit-server" --version 2>/dev/null | grep -qw "$LK_VERSION"; then
  case "$ARCH" in x86_64) lk_arch=amd64 ;; *) lk_arch=arm64 ;; esac
  tmp=$(mktemp -d)
  curl -fsSL --retry 3 -o "$tmp/livekit.tar.gz" "https://github.com/livekit/livekit/releases/download/v$LK_VERSION/livekit_${LK_VERSION}_linux_$lk_arch.tar.gz"
  echo "${!LK_SHA_VAR}  $tmp/livekit.tar.gz" | sha256sum -c --quiet || die "file LiveKit yang diunduh tidak cocok dengan sidik jarinya."
  tar -xzf "$tmp/livekit.tar.gz" -C "$tmp" livekit-server
  install -m 755 -o root -g root "$tmp/livekit-server" "$BASE/bin/livekit-server"
  rm -rf "$tmp"
fi
if [ -n "$NODE_IP" ]; then ip_setting="node_ip: $NODE_IP"; else ip_setting="use_external_ip: true"; fi
(umask 027 && cat > "$ETC/livekit.yaml" <<YAML
# Dibuat ulang oleh install-vps.sh setiap kali dijalankan.
port: $LKPORT
bind_addresses:
  - 127.0.0.1
rtc:
  tcp_port: $LK_TCP
  udp_port: $LK_UDP
  $ip_setting
keys:
  $(env_val LIVEKIT_API_KEY): $(env_val LIVEKIT_API_SECRET)
logging:
  level: warn
YAML
)
chown "root:$APPUSER" "$ETC/livekit.yaml"
# Anjuran LiveKit, supaya paket video tidak terbuang saat ramai. Hanya menaikkan batas atas.
if [ "$(sysctl -n net.core.rmem_max 2>/dev/null || echo 9999999)" -lt 5000000 ]; then
  install -d -m 755 /etc/sysctl.d
  echo "net.core.rmem_max = 5000000" > /etc/sysctl.d/90-asway-livekit.conf
  sysctl -q -p /etc/sysctl.d/90-asway-livekit.conf || warn "batas buffer UDP tidak bisa dinaikkan; LiveKit tetap berjalan."
fi

# ---------------------------------------------------------------- 5. Aplikasi
log "5/9 Memasang aplikasi ke $BASE/app"
rm -rf "$BASE/app.new"
cp -a "$RELEASE/app" "$BASE/app.new"
if systemctl is-active --quiet "$SVC"; then systemctl stop "$SVC"; fi
if [ -d "$BASE/app" ]; then
  rm -rf "$BASE/app.prev"
  mv "$BASE/app" "$BASE/app.prev"
fi
mv "$BASE/app.new" "$BASE/app"
cp "$RELEASE/VERSION.txt" "$BASE/app/VERSION.txt"
install -m 755 "$RELEASE/vps/update-vps.sh" "$BASE/bin/update-vps.sh"
install -m 644 "$RELEASE/vps/PANDUAN-VPS.md" "$BASE/PANDUAN-VPS.md"
chown -R "$APPUSER:$APPUSER" "$BASE/app"
if command -v restorecon >/dev/null 2>&1; then restorecon -R "$BASE" "$ETC" || true; fi
printf 'DOMAIN=%s\nPORT=%s\nBASE=%s\nPGPORT=%s\n' "$DOMAIN" "$PORT" "$BASE" "$PGPORT" > "$ETC/install.conf"

# ---------------------------------------------------------------- 6. Service
log "6/9 Service $LKSVC dan $SVC"
for unit in "$LKSVC" "$SVC"; do
  sed -e "s#__PORT__#$PORT#g" -e "s#__NODE__#$NODE_BIN#g" -e "s#__BASE__#$BASE#g" "$RELEASE/vps/$unit.service" > "/etc/systemd/system/$unit.service"
done
systemctl daemon-reload
systemctl enable "$LKSVC" "$SVC" >/dev/null 2>&1
systemctl restart "$LKSVC" "$SVC"
wait_for() { for _ in $(seq 1 45); do curl -fsS -m 5 "$1" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
wait_for "http://127.0.0.1:$LKPORT/" || { journalctl -u "$LKSVC" -n 30 --no-pager || true; die "LiveKit tidak menjawab. Lihat log di atas."; }
wait_for "http://127.0.0.1:$PORT/api/health" || { journalctl -u "$SVC" -n 40 --no-pager || true; die "aplikasi tidak menjawab di 127.0.0.1:$PORT. Lihat log di atas."; }
echo "LiveKit dan aplikasi berjalan."

# ---------------------------------------------------------------- 7. SELinux & firewall
log "7/9 SELinux dan firewall"
if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce)" != "Disabled" ]; then
  setsebool -P httpd_can_network_connect 1
  echo "SELinux: Nginx boleh meneruskan ke aplikasi lokal."
fi
if systemctl is-active --quiet firewalld; then
  for rule in --add-service=http --add-service=https "--add-port=$LK_TCP/tcp" "--add-port=$LK_UDP/udp"; do
    firewall-cmd --quiet --permanent "$rule"
  done
  firewall-cmd --quiet --reload
  echo "firewalld: http, https, $LK_TCP/tcp, dan $LK_UDP/udp terbuka."
fi

# ---------------------------------------------------------------- 8. Nginx + HTTPS
log "8/9 Nginx dan sertifikat HTTPS"
install -d -m 755 "$ACME" "$NGX_DIR"
if command -v restorecon >/dev/null 2>&1; then restorecon -R "$ACME" "$NGX_DIR" || true; fi
BACKUP=""
if [ -f "$NGX_CONF" ]; then
  BACKUP="$NGX_CONF.bak-$(date +%Y%m%d%H%M%S)"
  cp -a "$NGX_CONF" "$BACKUP"
fi
apply_nginx() {
  if ! nginx -t 2>&1; then
    if [ -n "$BACKUP" ]; then cp -a "$BACKUP" "$NGX_CONF"; else rm -f "$NGX_CONF"; fi
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    die "konfigurasi Nginx ditolak; dikembalikan seperti semula."
  fi
  systemctl reload nginx
  sleep 2 # reload berjalan di belakang layar: beri waktu worker yang baru
}

cat > "$NGX_DIR/proxy.inc" <<'NGINX'
# Dipakai oleh conf.d/asway-meeting.conf (dibuat install-vps.sh).
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-Host $host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection $asway_connection;
NGINX

http_block() {
  cat <<NGINX
# Asway Meeting: $DOMAIN (dibuat install-vps.sh; dibuat ulang setiap pemasangan)
server {
    listen 80;
    server_name $DOMAIN;
    location ^~ /.well-known/acme-challenge/ {
        root $ACME;
    }
    location / {
        return 301 https://\$host\$request_uri;
    }
}
NGINX
}

CERT=/etc/letsencrypt/live/$DOMAIN/fullchain.pem
if [ ! -f "$CERT" ]; then
  http_block > "$NGX_CONF"
  apply_nginx
  mail_arg=(--register-unsafely-without-email)
  [ -z "$EMAIL" ] || mail_arg=(--email "$EMAIL")
  if ! certbot certonly --webroot -w "$ACME" -d "$DOMAIN" --non-interactive --agree-tos "${mail_arg[@]}" \
    --deploy-hook "systemctl reload nginx"; then
    die "sertifikat HTTPS gagal dibuat. Pastikan DNS $DOMAIN mengarah ke IP VPS ini dan port 80 terbuka dari internet, lalu ulangi."
  fi
fi
systemctl enable --now certbot-renew.timer >/dev/null 2>&1 || true

NGV=$(nginx -v 2>&1 | sed -n 's#.*nginx/\([0-9.]*\).*#\1#p')
if printf '%s\n%s\n' 1.25.1 "$NGV" | sort -V -C; then
  LISTEN=$'listen 443 ssl;\n    http2 on;'
else
  LISTEN='listen 443 ssl http2;'
fi

{
  cat <<'NGINX'
map $http_upgrade $asway_connection {
    default upgrade;
    ''      "";
}

NGINX
  http_block
  cat <<NGINX

server {
    $LISTEN
    server_name $DOMAIN;

    ssl_certificate     /etc/letsencrypt/live/$DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$DOMAIN/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;

    # Link undangan memuat passcode, jadi jangan dicatat dan jangan tampil di mesin pencari.
    access_log off;
    add_header X-Robots-Tag "noindex, nofollow" always;

    # Video latar sampai 30 MB, lampiran chat sampai 25 MB.
    client_max_body_size 35m;

    # Sambungan rapat dan LiveKit tetap terbuka selama rapat.
    location = /ws {
        include $NGX_DIR/proxy.inc;
        proxy_pass http://127.0.0.1:$PORT;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
    location ^~ /rtc {
        include $NGX_DIR/proxy.inc;
        proxy_pass http://127.0.0.1:$LKPORT;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }
    location / {
        include $NGX_DIR/proxy.inc;
        proxy_pass http://127.0.0.1:$PORT;
    }
}
NGINX
} > "$NGX_CONF"
apply_nginx

# ---------------------------------------------------------------- 9. Cek
log "9/9 Pemeriksaan"
bad=0
check() { # nama, path, kode yang diharapkan, argumen curl tambahan
  local name="$1" path="$2" want="$3" got
  shift 3
  got=$(curl -sk --http1.1 -o /dev/null -w '%{http_code}' -m 5 --resolve "$DOMAIN:443:127.0.0.1" "$@" "https://$DOMAIN$path" || true)
  printf '  %-22s -> %s (harus %s)\n' "$name" "$got" "$want"
  [ "$got" = "$want" ] || bad=1
}
upgrade=(-H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: YXN3YXktcGVyaWtzYS0wMQ==")
check "Halaman" / 200
check "Aplikasi dan database" /api/health 200
check "WebSocket rapat" /ws 101 "${upgrade[@]}"
check "LiveKit (tanpa izin)" /rtc/validate 401
[ "$bad" -eq 0 ] || warn "ada yang tidak sesuai; cek: journalctl -u $SVC -n 50 dan journalctl -u $LKSVC -n 50"

echo
echo "============================================================"
echo " Asway Meeting terpasang ($APP_VERSION)"
echo " Alamat    : https://$DOMAIN"
echo " Pengaturan: $ENV_FILE  (setelah diubah: systemctl restart $SVC)"
echo " Update    : sudo bash $BASE/bin/update-vps.sh $BASE/releases/<file-rilis>.zip"
echo " Log       : journalctl -u $SVC -f"
echo
echo " Buka juga port ini di firewall panel hosting (misalnya hPanel):"
echo "   $LK_UDP/udp dan $LK_TCP/tcp. Tanpa itu rapat terbuka, tapi suara dan video tidak masuk."
echo "============================================================"
[ "$bad" -eq 0 ]
